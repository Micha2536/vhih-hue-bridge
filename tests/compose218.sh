#!/usr/bin/env bash
# Run only on an isolated CI runner. Leave the system Docker CLI unchanged.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
export DOCKER_CONFIG="$(mktemp -d)"
mkdir "$DOCKER_CONFIG/cli-plugins"
plugin="$DOCKER_CONFIG/cli-plugins/docker-compose"
case "$(uname -m)" in
  aarch64) hash=6d1784542f74806ef0ed4e798d31c91604453eb06b86448b4c60d7df5d5b7afb ;;
  x86_64) hash=b4e6aff14c30f82ce26e94d37686b5598b3f870ce1e053927c853b4f4b128575 ;;
  *) exit 1;;
esac
curl -fsSL --retry 3 "https://github.com/docker/compose/releases/download/v2.18.1/docker-compose-linux-$(uname -m)" -o "$plugin"
echo "$hash  $plugin" | sha256sum -c -
chmod +x "$plugin"
docker compose version | grep -F '2.18.1'
export VHIH_PARENT=vhihlan VHIH_MAC=02:00:00:00:00:07
docker compose -f compose.dhcp.legacy.yaml config -q
unset VHIH_PARENT VHIH_MAC
bash install.sh --macvlan auto vhihlan
grep -qx COMPOSE_FILE=compose.dhcp.legacy.yaml .env
test "$(docker compose exec -T dhcp cat /sys/class/net/eth0/address)" = "$(cat data/lan.mac)"
sudo ip netns exec vhihpeer curl --noproxy '*' -fsS --max-time 8 http://192.0.2.40:8090/health
docker compose down
