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

# Probe failures must stop the installation before compose build/down.
(
  source ./network.sh
  DOCKER=(mock_docker)
  mock_docker(){
    case "$1" in
      compose) echo "${help_flags:---wait-timeout}";;
      buildx) return 0;;
      version) echo "linux/arm";;
      run) [[ $* == *node:22-bookworm-slim* ]] || exit 99; return 133;;
      *) exit 98;;
    esac
  }
  unset DOCKER_DEFAULT_PLATFORM
  check_toolchain
  [[ $runtime == arm ]]
  if (check_images compose.yaml '') 2>"$tmp/error"; then exit 1; fi
  grep -q 'Exit 133' "$tmp/error"
  help_flags=old
  if (check_toolchain) 2>"$tmp/error"; then exit 1; fi
  grep -q 'wait-timeout' "$tmp/error"
)

# Reproduce Raspbian Buster even when CI itself runs on a 64-bit machine.
(
  source ./network.sh
  dpkg(){
    if [[ $1 == --print-architecture ]]; then echo "$test_arch"; return; fi
    [[ $1 == --compare-versions && $3 == lt && $4 == 2.4.2 && $2 == 2.3.3-4 ]]
  }
  dpkg-query(){ echo "$test_version"; }
  test_arch=armhf
  test_version=2.3.3-4
  if (check_host) 2>"$tmp/error"; then exit 1; fi
  grep -q 'libseccomp2 2.3.3-4' "$tmp/error"
  test_version=2.5.4
  check_host
  test_arch=arm64
  test_version=2.3.3-4
  check_host
)
