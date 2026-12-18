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
bash install.sh --host
curl -fsS http://127.0.0.1:8090/health
sha256sum -c "$RUNNER_TEMP/mac-check"
