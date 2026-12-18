#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
if [[ $(uname -s) != Linux ]]; then echo "Für Linux mit Docker Engine und Compose v2 vorgesehen."; exit 1; fi
if [[ $(id -u) == 0 ]]; then echo "Bitte als normaler Benutzer mit Docker-Zugriff starten."; exit 1; fi
. ./dependencies.sh
. ./network.sh
case "${1:-}" in
  --macvlan) (( $# <= 4 )) || fail "Aufruf: bash install.sh --macvlan [auto | IP [Interface [Gateway]]]";;
  --test-ports|--host|'') (( $# <= 1 )) || fail "Zu viele Argumente";;
  *) fail "Aufruf: bash install.sh [--test-ports | --host | --macvlan [auto | IP [Interface [Gateway]]]]";;
esac
check_host
prepare_docker
check_toolchain
if [[ ! -e .env ]]; then
  port=${PANEL_PORT:-8080}
  [[ $port =~ ^[1-9][0-9]{3,4}$ ]] && ((port>=1024 && port<65536 && port!=7681)) || { echo "Ungültiger Panel-Port"; exit 1; }
  printf 'APP_UID=%s\nAPP_GID=%s\nPANEL_PORT=%s\n' "$(id -u)" "$(id -g)" "$port" > .env
fi
mkdir -p data
chmod 700 data
unset VHIH_MAC COMPOSE_FILE VHIH_IP VHIH_PARENT VHIH_SUBNET VHIH_GATEWAY
port=$(setting PANEL_PORT .env)
candidate=$(mktemp .env.XXXXXX)
trap 'rm -f "$candidate"' EXIT
if [[ ${1:-} == --test-ports ]]; then
  running=$("${DOCKER[@]}" compose ps -q bridge)
  [[ -z $running && -z $(setting COMPOSE_FILE .env) ]] || fail "Porttest nur für eine neue Installation ohne laufende Bridge und ohne gespeichertes Macvlan."
  if ! command -v python3 >/dev/null; then
    confirm_change "Für den lokalen Porttest wird Python 3 installiert."
    as_root apt-get update
    apt_add python3
  fi
fi
if (( $# )); then
  sed -E '/^(COMPOSE_FILE|VHIH_(MAC|IP|PARENT|SUBNET|GATEWAY))=/d' .env > "$candidate"
  if [[ $1 == --macvlan ]]; then
    macvlan_settings "${2:-auto}" "${3:-}" "${4:-}" >> "$candidate"
  fi
else
  cp .env "$candidate"
fi
address=$(setting VHIH_IP "$candidate")
file=$(setting COMPOSE_FILE "$candidate")
file=${file:-compose.yaml}

export PANEL_PORT="$port"
if [[ $file == compose.yaml ]]; then
  # Only the current host-mode service can legitimately hold our ports.
  if [[ -n $(setting COMPOSE_FILE .env) || -z $("${DOCKER[@]}" compose ps -q bridge) ]]; then
    if ! command -v ss >/dev/null; then
      confirm_change "Für die Portprüfung wird iproute2 installiert."
      as_root apt-get update
      apt_add iproute2
    fi
    if [[ ${1:-} == --test-ports ]]; then
      conflict=$(test_homee_conflict)
      [[ $conflict == "TCP-Port 7681 und UDP-Port 15263" ]] || fail "Test fehlgeschlagen: ss erkennt die beiden lokalen Testports nicht."
      echo "Porttest erfolgreich. Beide Testports wurden erkannt und wieder freigegeben."
    else
      conflict=$(homee_conflict)
    fi
    if [[ -n $conflict ]]; then
      [[ ${1:-} != --host ]] || fail "$conflict auf dem Host belegt. Host-Modus nicht möglich."
      echo "$conflict auf dem Host belegt. Eigene LAN-IP per DHCP wird eingerichtet."
      macvlan_settings auto "${VHIH_LAN_INTERFACE:-}" '' >> "$candidate"
      file=$(setting COMPOSE_FILE "$candidate")
    else
      occupied=$(ss -H -ltn "sport = :$port")
      [[ -z $occupied ]] || fail "Panel-Port $port belegt. Bitte PANEL_PORT in .env ändern."
    fi
  fi
fi
if command -v systemctl >/dev/null && systemctl is-active --quiet hue-service.service; then
  echo "Hinweis: hue-service.service läuft ebenfalls. Bei gleicher Kennung die gewünschte Bridge über ihre IP ansprechen."
fi
if [[ $file == compose.dhcp.yaml ]]; then
  engine=$("${DOCKER[@]}" version --format '{{.Server.Version}}')
  if [[ ! $engine =~ ^([0-9]+)\. ]] || (( BASH_REMATCH[1] < 28 )) ||
     ! "${DOCKER[@]}" compose --env-file "$candidate" -f "$file" config -q 2>/dev/null; then
    echo "Macvlan-DHCP im Kompatibilitätsmodus für ältere Docker-Versionen."
    file=compose.dhcp.legacy.yaml
    sed -i "s/^COMPOSE_FILE=.*/COMPOSE_FILE=$file/" "$candidate"
  fi
fi
next=("${DOCKER[@]}" compose --env-file "$candidate" -f "$file")
"${next[@]}" config -q
check_images "$file" "$(setting VHIH_PARENT "$candidate")"
"${next[@]}" build
if ! cmp -s .env "$candidate"; then
  # Release the previous parent network before changing IPAM or switching modes.
  if [[ $(setting COMPOSE_FILE .env) == compose.dhcp.yaml && $file == compose.dhcp.legacy.yaml ]]; then
    # Same services and network names. Old Compose cannot parse the previous file.
    "${next[@]}" down
  else
    "${DOCKER[@]}" compose down
  fi
  mv "$candidate" .env
fi
"${DOCKER[@]}" compose up -d --wait --wait-timeout 120
if [[ $file == compose.dhcp.yaml || $file == compose.dhcp.legacy.yaml ]]; then
  address=$("${DOCKER[@]}" compose exec -T dhcp ip -4 addr show dev eth0 | awk '/inet / {split($2,a,"/");print a[1];exit}')
  [[ -n $address ]] || fail "Keine DHCP-Adresse erhalten. Bitte docker compose logs dhcp prüfen."
  echo "Bitte jetzt im Router $address für die MAC $(setting VHIH_MAC .env) reservieren (vhih-hue)."
elif [[ -z $address ]]; then
  address=$(hostname -I 2>/dev/null | awk '{print $1}' || true)
fi
echo "Panel: http://${address:-localhost}:$port/"
echo "Anmeldedaten für Panel (admin) und homee (homee) anzeigen:"
echo "  cat \"$PWD/data/access.json\""
echo "Im Panel die Hue-IP speichern, Link-Taste drücken, koppeln und den Dienst starten."
