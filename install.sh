#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
if [[ $(uname -s) != Linux ]]; then echo "Für Linux mit Docker Engine und Compose v2 vorgesehen."; exit 1; fi
if [[ $(id -u) == 0 ]]; then echo "Bitte als normaler Benutzer mit Docker-Zugriff starten."; exit 1; fi
. ./dependencies.sh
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
port=$(sed -n 's/^PANEL_PORT=//p' .env)
export PANEL_PORT="$port"
mkdir -p data
chmod 700 data
if [[ -z $("${DOCKER[@]}" compose ps -q bridge) ]] && command -v ss >/dev/null; then
  for p in "$port" 7681; do
    if [[ -n $(ss -H -ltn "sport = :$p") ]]; then echo "TCP-Port $p ist belegt."; exit 1; fi
  done
  if [[ -n $(ss -H -lun 'sport = :15263') ]]; then echo "UDP-Port 15263 ist belegt."; exit 1; fi
fi
"${DOCKER[@]}" compose config -q
"${DOCKER[@]}" compose up -d --build --wait --wait-timeout 120
address=$(hostname -I 2>/dev/null | awk '{print $1}' || true)
echo "Panel: http://${address:-localhost}:$port/"
echo "Anmeldedaten für Panel (admin) und homee (homee) anzeigen:"
echo "  cat \"$PWD/data/access.json\""
echo "Im Panel die Hue-IP speichern, Link-Taste drücken, koppeln und den Dienst starten."
