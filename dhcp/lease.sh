#!/bin/sh
# BusyBox udhcpc calls this script on acquisition, renewal and lease loss.
set -eu
case "$1" in
  deconfig)
    ip link set eth0 up
    ip -4 addr flush dev eth0
    ;;
  bound|renew)
    cidr="$ip/${mask:-24}"
    current=$(ip -4 addr show dev eth0 | awk '/inet / {print $2;exit}')
    if [ "$current" != "$cidr" ]; then
      ip -4 addr flush dev eth0
      ip addr add "$cidr" dev eth0
    fi
    if [ -n "${router:-}" ]; then
      ip route replace default via "${router%% *}" dev eth0
    else
      ip route del default 2>/dev/null || true
    fi
    ;;
esac
