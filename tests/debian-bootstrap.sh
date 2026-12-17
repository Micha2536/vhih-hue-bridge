#!/usr/bin/env bash
# Only inside a throwaway Debian container. It has no systemd or Docker socket.
set -euo pipefail
[[ -f /.dockerenv && ! -S /var/run/docker.sock && $EUID == 0 ]]
if command -v docker; then exit 1; fi
source /dependencies.sh
as_root(){
  if [[ "$1" == systemctl ]]; then
    [[ "$*" == "systemctl enable --now docker" ]]
    dockerd --version
    docker --version
    docker compose version
    docker buildx version
    containerd --version
    echo 'APT installation verified'
    exit 0
  fi
  "$@"
}
umask 077
prepare_docker <<< j
exit 1
