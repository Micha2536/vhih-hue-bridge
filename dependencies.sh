# Von install.sh eingebunden. Niemals Pakete automatisch entfernen.
confirm_change() {
  printf '%s\n' "$1"
  local answer
  read -r -p "Fortfahren? [j/N] " answer || return 1
  case "$answer" in j|J|ja|Ja|y|Y|yes) return 0;; *) echo "Abgebrochen."; return 1;; esac
}
as_root() {
  if ! command -v sudo >/dev/null; then
    echo "Für Systempakete wird sudo benötigt. Bitte durch den Administrator einrichten." >&2
    return 1
  fi
  sudo "$@"
}
installed() {
  [[ $(dpkg-query -W -f='${Status}' "$1" 2>/dev/null || true) == 'install ok installed' ]]
}
platform() {
  local ID='' VERSION_CODENAME='' UBUNTU_CODENAME=''
  . /etc/os-release
  distro="$ID"
  [[ $distro != raspbian ]] || distro=debian
  suite=${UBUNTU_CODENAME:-$VERSION_CODENAME}
  case "$distro:$suite" in
    debian:bookworm|debian:trixie|ubuntu:jammy|ubuntu:noble|ubuntu:resolute) ;;
    *) echo "Automatische Installation für $ID $suite nicht eingerichtet. Bitte Docker Engine und Compose v2 installieren."; return 1;;
  esac
  arch=$(dpkg --print-architecture)
  case "$arch" in arm64|amd64) ;; *) echo "Diese Ausgabe benötigt ARM64 oder AMD64."; return 1;; esac
}
apt_add() {
  as_root apt-get install -y --no-remove --no-install-recommends "$@"
}
docker_source() {
  local url="https://download.docker.com/linux/$distro" tmp
  if grep -Fqs "$url" /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; then
    return
  fi
  if [[ -e /etc/apt/sources.list.d/vhih-docker.sources || -e /etc/apt/keyrings/vhih-docker.asc ]]; then
    echo "Bestehende Docker-Quellendateien prüfen. Kein Überschreiben."; return 1
  fi
  tmp=$(mktemp -d)
  curl --proto '=https' -fsSL "$url/gpg" -o "$tmp/docker.asc"
  grep -q '^-----BEGIN PGP PUBLIC KEY BLOCK-----' "$tmp/docker.asc"
  printf '%s\n' 'Types: deb' "URIs: $url" "Suites: $suite" 'Components: stable' "Architectures: $arch" \
    'Signed-By: /etc/apt/keyrings/vhih-docker.asc' > "$tmp/docker.sources"
  as_root install -d -m 0755 /etc/apt/keyrings
  as_root install -m 0644 "$tmp/docker.asc" /etc/apt/keyrings/vhih-docker.asc
  as_root install -m 0644 "$tmp/docker.sources" /etc/apt/sources.list.d/vhih-docker.sources
  rm -f "$tmp/docker.asc" "$tmp/docker.sources"
  rmdir "$tmp"
  as_root apt-get update
}
prepare_docker() {
  local distro suite arch pkg candidate
  local missing=()
  if ! command -v docker >/dev/null; then
    platform
    for pkg in podman-docker containerd runc docker.io docker-compose docker-doc; do
      if installed "$pkg"; then echo "Paket $pkg könnte kollidieren. Bitte bestehende Installation prüfen."; return 1; fi
    done
    confirm_change "Docker fehlt. Für $distro/$suite ($arch) werden die Docker-APT-Quelle, CA-Zertifikate, curl, Docker Engine, CLI, containerd.io, Buildx und Compose eingerichtet. Der Docker-Dienst wird gestartet."
    as_root apt-get update
    apt_add ca-certificates curl
    docker_source
    apt_add docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
    as_root systemctl enable --now docker
  fi
  DOCKER=(docker)
  if ! docker info >/dev/null 2>&1; then
    if ! sudo -n docker info >/dev/null 2>&1; then
      confirm_change "Docker ist für den Benutzer nicht erreichbar. Mit sudo prüfen und bei Bedarf den Docker-Dienst starten?"
      if ! as_root docker info >/dev/null 2>&1; then as_root systemctl start docker; fi
    fi
    DOCKER=(sudo docker)
  fi
  "${DOCKER[@]}" info >/dev/null
  if ! "${DOCKER[@]}" compose version >/dev/null 2>&1; then missing+=(compose); fi
  if ! "${DOCKER[@]}" buildx version >/dev/null 2>&1; then missing+=(buildx); fi
  if (( ${#missing[@]} )); then
    platform
    confirm_change "Fehlende Docker-Erweiterungen installieren: ${missing[*]}"
    as_root apt-get update
    if installed docker.io; then
      for pkg in "${missing[@]}"; do
        if [[ $pkg == buildx ]]; then apt_add docker-buildx
        elif apt-cache show docker-compose-v2 >/dev/null 2>&1; then apt_add docker-compose-v2
        else
          candidate=$(apt-cache policy docker-compose | awk '/Candidate:/{print $2}')
          [[ $candidate == 2.* || $candidate == 5.* ]] || { echo "Kein Compose-v2-Paket für docker.io verfügbar."; return 1; }
          apt_add docker-compose
        fi
      done
    else
      apt_add ca-certificates curl
      docker_source
      for pkg in "${missing[@]}"; do apt_add "docker-$pkg-plugin"; done
    fi
  fi
  "${DOCKER[@]}" compose version
  "${DOCKER[@]}" buildx version
}

# Probe the actual Docker daemon and runtime, including native ARM binaries.
check_toolchain() {
  local help server
  help=$("${DOCKER[@]}" compose up --help) || fail "Compose nicht ausführbar."
  [[ $help == *--wait-timeout* ]] || fail "Compose benötigt up --wait-timeout. Bitte Compose aktualisieren (getestet ab 2.18.1)."
  [[ ${DOCKER_BUILDKIT:-1} != 0 ]] || fail "BuildKit ist deaktiviert. Bitte DOCKER_BUILDKIT=0 entfernen."
  "${DOCKER[@]}" buildx inspect >/dev/null || fail "Buildx findet keinen verwendbaren Builder."
  server=$("${DOCKER[@]}" version --format '{{.Server.Os}}/{{.Server.Arch}}') || fail "Docker-Plattform nicht ermittelbar."
  platform_id=${DOCKER_DEFAULT_PLATFORM:-$server}
  case "$platform_id" in
    linux/arm|linux/arm/v7|linux/armv7l) runtime=arm ;;
    linux/amd64|linux/arm64|linux/arm64/v8) runtime=amd64 ;;
    *) fail "Docker-Plattform $platform_id nicht unterstützt. Benötigt ARMv7, ARM64 oder AMD64.";;
  esac
  echo "Docker-Plattform $platform_id"
}

check_images() {
  local mode=$1 parent=$2 image rc drivers
  local probe=("${DOCKER[@]}" run --rm --network none --cap-drop ALL --ulimit core=0)
  if [[ $mode != compose.yaml ]]; then
    drivers=$("${DOCKER[@]}" info --format '{{json .Plugins.Network}} {{json .SecurityOptions}}')
    [[ $drivers == *macvlan* && $drivers != *rootless* ]] || fail "Macvlan benötigt Docker mit Macvlan-Treiber ohne Rootless-Modus."
    [[ -n $parent && -e /sys/class/net/$parent ]] || fail "LAN-Schnittstelle $parent fehlt."
  fi
  image=$(awk -v target="runtime-$runtime" '$1=="FROM" && $4==target {print $2;exit}' Dockerfile)
  [[ $image == node:* ]] || fail "Node-Basisimage für $platform_id fehlt im Dockerfile."
  echo "Prüfe $image mit Node.js und npm vor dem Build …"
  if "${probe[@]}" "$image" sh -ec 'node -e "require(\"node:crypto\").randomBytes(8);process.hrtime();console.log(process.version,process.arch)" && npm --version'; then
    :
  else
    rc=$?
    echo "$image auf $platform_id nicht ausführbar (Exit $rc)." >&2
    if [[ $rc == 125 ]]; then
      echo "Image-Download, Plattform und Docker-Dienst prüfen." >&2
    else
      echo "Kernel: $(uname -r). Bitte Betriebssystem, Docker und libseccomp2 prüfen." >&2
      if command -v dpkg-query >/dev/null; then dpkg-query -W libseccomp2 >&2 || true; fi
    fi
    fail "Abbruch vor dem Build. Laufende Container bleiben erhalten."
  fi
  if [[ $mode == compose.dhcp* ]]; then
    image=$(awk '$1=="FROM" {print $2;exit}' dhcp/Dockerfile)
    "${probe[@]}" "$image" sh -ec 'command -v udhcpc && command -v ip && test "$(date +%s)" -gt 0' ||
      fail "DHCP-Basisimage $image auf $platform_id nicht lauffähig. Docker, Systemzeit und libseccomp2 prüfen."
  fi
}

# 32-bit time64 syscalls must be known to the host's seccomp library.
# Newer version numbers alone do not guarantee this, so retain the runtime probe.
check_host() {
  local seccomp
  if command -v dpkg >/dev/null && command -v dpkg-query >/dev/null &&
     [[ $(dpkg --print-architecture) == armhf ]]; then
    seccomp=$(dpkg-query -W -f='${Version}' libseccomp2:armhf 2>/dev/null || true)
    if [[ -n $seccomp ]] && dpkg --compare-versions "$seccomp" lt 2.4.2; then
      fail "ARM 32 Bit mit libseccomp2 $seccomp ist zu alt für die Zeitabfragen der Container. Mindestens 2.4.2 mit time64-Unterstützung erforderlich. Bitte ein aktuelles Raspberry Pi OS verwenden, möglichst 64 Bit. Docker und laufende Dienste bleiben unverändert."
    fi
  fi
}
