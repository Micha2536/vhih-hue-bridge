# Loaded by install.sh. Never execute .env as a shell script.
setting() { sed -n "s/^$1=//p" "$2"; }
fail() { echo "$*" >&2; exit 1; }

valid_lan() {
  awk -v addr="$1" -v gateway="$2" -v subnet="$3" '
    function number(ip,  n,a,i,x) {
      n=split(ip,a,"[.]")
      if(n!=4) exit 1
      for(i=1;i<=4;i++) {
        if(a[i]!~/^(0|[1-9][0-9]?[0-9]?)$/ || a[i]>255) exit 1
        x=256*x+a[i]
      }
      return x
    }
    BEGIN {
      if(split(subnet,b,"/")!=2 || b[2]!~/^([1-9]|[12][0-9]|30)$/) exit 1
      net=number(b[1]); size=2^(32-b[2]); last=net+size-1
      ip=number(addr); gw=number(gateway)
      if(net%size || ip<=net || ip>=last || gw<=net || gw>=last || ip==gw) exit 1
    }'
}

macvlan_settings() {
  local addr=$1 parent=$2 gateway=$3 subnet='' route network
  if ! command -v ip >/dev/null; then
    {
      confirm_change "Für die LAN-Erkennung wird iproute2 installiert."
      as_root apt-get update
      apt_add iproute2
    } >&2
  fi
  if [[ -z $parent ]]; then
    parent=$(ip -4 route show default | awk '/^default via / {print $5;exit}')
  fi
  [[ $parent =~ ^[a-zA-Z0-9_.-]+$ && $parent != lo && -e /sys/class/net/$parent ]] || fail "LAN-Schnittstelle fehlt. Mit --macvlan IP eth0 angeben."
  [[ ! -d /sys/class/net/$parent/wireless && ! -e /sys/class/net/$parent/phy80211 ]] || fail "Für Macvlan bitte Ethernet statt WLAN verwenden."
  if [[ $addr == auto ]]; then
    [[ -z $gateway ]] || fail "Das Gateway wird über DHCP vergeben."
    local mac
    if [[ ! -e data/lan.mac ]]; then
      printf '02%s\n' "$(od -An -N5 -tx1 /dev/urandom | awk '{for(i=1;i<=NF;i++) printf ":%s",$i}')" > data/lan.mac
    fi
    mac=$(cat data/lan.mac)
    [[ $mac =~ ^02(:[0-9a-f]{2}){5}$ ]] || fail "Ungültige Adresse in data/lan.mac"
    printf 'COMPOSE_FILE=compose.dhcp.yaml\nVHIH_PARENT=%s\nVHIH_MAC=%s\n' "$parent" "$mac"
    echo "Macvlan mit DHCP auf $parent ($mac)" >&2
    return
  fi
  if [[ -z $gateway ]]; then
    gateway=$(ip -4 route show default dev "$parent" | awk '/^default via / {print $3;exit}')
  fi
  [[ $addr =~ ^[0-9.]+$ && $gateway =~ ^[0-9.]+$ ]] || fail "IPv4-Adresse oder Gateway fehlt bzw. ist ungültig."
  while read -r network route; do
    if valid_lan "$addr" "$gateway" "$network"; then subnet=$network; break; fi
  done < <(ip -4 route show dev "$parent" scope link)
  [[ -n $subnet ]] || fail "Container-IP und Gateway müssen verschiedene Hostadressen im LAN von $parent sein."
  if ip -o -4 addr show | awk -v addr="$addr" 'split($4,a,"/") && a[1]==addr {found=1} END{exit !found}'; then
    fail "Diese Adresse ist bereits auf dem Host eingerichtet."
  fi
  if ip -4 neigh show to "$addr" dev "$parent" | grep -q 'lladdr'; then
    fail "Die IP ist im Nachbar-Cache belegt. Bitte die Adresse prüfen."
  fi
  echo "Macvlan auf $parent mit $addr, Netz $subnet und Gateway $gateway." >&2
  echo "Die IP muss frei und außerhalb des DHCP-Pools sein. Der Nachbar-Cache erkennt nicht alle belegten Adressen." >&2
  printf 'COMPOSE_FILE=compose.macvlan.yaml\nVHIH_IP=%s\nVHIH_PARENT=%s\nVHIH_SUBNET=%s\nVHIH_GATEWAY=%s\n' "$addr" "$parent" "$subnet" "$gateway"
}

homee_conflict() {
  local tcp udp conflict=''
  tcp=$(ss -H -ltn 'sport = :7681') || return 1
  udp=$(ss -H -uan 'sport = :15263') || return 1
  if [[ -n $tcp ]]; then conflict="TCP-Port 7681"; fi
  if [[ -n $udp ]]; then conflict="${conflict:+$conflict und }UDP-Port 15263"; fi
  printf '%s' "$conflict"
}

test_homee_conflict() {
  # Keep both sockets open only for the regular ss check, even on failure.
  python3 - <<'PY'
import socket, subprocess, sys
with socket.socket() as tcp, socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp:
    try:
        tcp.bind(('127.0.0.1', 7681))
        tcp.listen(1)
        udp.bind(('127.0.0.1', 15263))
    except OSError as exc:
        sys.exit(f"Testports bereits belegt oder nicht verfügbar ({exc}). Bitte ohne --test-ports starten.")
    subprocess.run(['bash','-c','source ./network.sh; homee_conflict'],check=True)
PY
}
