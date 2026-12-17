#!/usr/bin/env bash
set -euo pipefail
source ./dependencies.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
(
  PATH=$tmp
  platform(){ distro=debian; suite=bookworm; arch=arm64; }
  installed(){ return 1; }
  docker_source(){ echo source >> "$tmp/actions"; }
  as_root(){
    echo "$*" >> "$tmp/actions"
    if [[ "$*" == *" docker-ce "* ]]; then docker(){ return 0; }; fi
  }
  prepare_docker <<< j
  as_root(){ exit 2; }
  prepare_docker </dev/null
)
grep -q 'docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin' "$tmp/actions"
grep -q 'systemctl enable --now docker' "$tmp/actions"
