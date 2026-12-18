#!/usr/bin/env bash
# Isolated Ethernet pair on ephemeral GitHub-hosted Linux runners only.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
sudo ip netns add vhihpeer
trap 'sudo ip netns del vhihpeer' EXIT
sudo ip link add vhihlan type veth peer name peer0 netns vhihpeer
sudo ip addr add 192.0.2.2/24 dev vhihlan
sudo ip link set vhihlan up
sudo ip -n vhihpeer addr add 192.0.2.1/24 dev peer0
sudo ip -n vhihpeer link set peer0 up
sha256sum data/access.json data/identity.json > "$RUNNER_TEMP/mac-check"
for bad in 192.0.2.0 192.0.2.255 192.0.2.1 192.0.2.2 192.0.2.999 198.51.100.3; do
  if bash install.sh --macvlan "$bad" vhihlan 192.0.2.1; then exit 1; fi
done
bash install.sh --macvlan 192.0.2.3 vhihlan 192.0.2.1
docker compose ps -q bridge | grep -q .
sudo ip netns exec vhihpeer curl --noproxy '*' -fsS --max-time 8 http://192.0.2.3:8090/health
docker compose down
bash install.sh
sudo ip netns exec vhihpeer curl --noproxy '*' -fsS --max-time 8 http://192.0.2.3:8090/health
if ! command -v dnsmasq >/dev/null; then
  sudo apt-get update -qq
  sudo apt-get install -y --no-install-recommends dnsmasq-base
fi
sudo ip -n vhihpeer link set lo up
sudo ip netns exec vhihpeer dnsmasq --conf-file=/dev/null --port=0 --interface=peer0 --bind-interfaces \
  --dhcp-range=192.0.2.40,192.0.2.40,255.255.255.0,2m --dhcp-leasefile=/tmp/vhih-test.leases \
  --pid-file=/run/vhih-dnsmasq.pid --dhcp-authoritative --no-ping
trap 'sudo kill "$(sudo cat /run/vhih-dnsmasq.pid)"; sudo ip netns del vhihpeer' EXIT
trap 'docker compose logs dhcp || true' ERR
bash install.sh --macvlan auto vhihlan | tee "$RUNNER_TEMP/auto.log"
grep -q '192.0.2.40:8090' "$RUNNER_TEMP/auto.log"
check_dhcp() {
  test "$(docker compose exec -T dhcp cat /sys/class/net/eth0/address)" = "$(cat data/lan.mac)"
  sudo ip netns exec vhihpeer curl --noproxy '*' -fsS --max-time 8 http://192.0.2.40:8090/health
}
check_dhcp
cp data/lan.mac "$RUNNER_TEMP/lan.mac"
docker compose down
bash install.sh
check_dhcp
trap - ERR
docker compose down
bash tests/compose218.sh
bash install.sh --macvlan auto vhihlan
check_dhcp
cmp data/lan.mac "$RUNNER_TEMP/lan.mac"
for protocol in TCP UDP; do
  node -e 'const s=process.argv[1]==="TCP"?require("net").createServer().listen(7681):require("dgram").createSocket("udp4").bind(15263); s.on("listening",()=>console.log("ready"))' "$protocol" > "$RUNNER_TEMP/listener" &
  listener=$!
  for i in {1..30}; do grep -q ready "$RUNNER_TEMP/listener" && break; sleep .1; done
  if bash install.sh --host > "$RUNNER_TEMP/conflict" 2>&1; then exit 1; fi
  grep -q "$protocol-Port .*belegt" "$RUNNER_TEMP/conflict"
  check_dhcp
  # Simulate a fresh host-mode install while exactly one homee port is busy.
  docker compose down
  sed -i '/^COMPOSE_FILE=/d; /^VHIH_/d' .env
  VHIH_LAN_INTERFACE=vhihlan bash install.sh
  check_dhcp
  cmp data/lan.mac "$RUNNER_TEMP/lan.mac"
  kill "$listener"
  wait "$listener" || true
done
docker compose down
sed -i '/^COMPOSE_FILE=/d; /^VHIH_/d' .env
VHIH_LAN_INTERFACE=vhihlan bash install.sh --test-ports
check_dhcp
source ./network.sh
test -z "$(homee_conflict)"
bash install.sh --host
curl -fsS http://127.0.0.1:8090/health
sha256sum -c "$RUNNER_TEMP/mac-check"
