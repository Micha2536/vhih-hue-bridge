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
  --host|'') (( $# <= 1 )) || fail "Zu viele Argumente";;
  *) fail "Aufruf: bash install.sh [--host | --macvlan [auto | IP [Interface [Gateway]]]]";;
esac
if command -v systemctl >/dev/null && systemctl is-active --quiet hue-service.service; then
  echo "Es läuft schon hue-service.service. Auf einem separaten Testsystem installieren."
  exit 1
fi
prepare_docker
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
    for p in "$port" 7681; do
      occupied=$(ss -H -ltn "sport = :$p")
      [[ -z $occupied ]] || fail "TCP-Port $p ist auf dem Host belegt. Installation abgebrochen."
    done
    occupied=$(ss -H -uan 'sport = :15263')
    [[ -z $occupied ]] || fail "UDP-Port 15263 ist auf dem Host belegt. Installation abgebrochen."
  fi
fi
next=("${DOCKER[@]}" compose --env-file "$candidate" -f "$file")
"${next[@]}" config -q
"${next[@]}" build
if ! cmp -s .env "$candidate"; then
  # Release the previous parent network before changing IPAM or switching modes.
  "${DOCKER[@]}" compose down
  mv "$candidate" .env
fi
"${DOCKER[@]}" compose up -d --wait --wait-timeout 120
if [[ $file == compose.dhcp.yaml ]]; then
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
