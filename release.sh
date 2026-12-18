#!/usr/bin/env bash
# Erstellt eine einzelne Installationsdatei aus dem eingecheckten Stand.
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git archive --format=tar.gz HEAD Dockerfile .dockerignore .gitignore compose.yaml compose.base.yaml compose.macvlan.yaml compose.dhcp.yaml compose.dhcp.legacy.yaml dhcp/Dockerfile dhcp/lease.sh dhcp/.dockerignore network.sh package.json package-lock.json src web install.sh dependencies.sh NOTICE LICENSE README.md > "$tmp/code.tgz"
hash=$(shasum -a 256 "$tmp/code.tgz" | awk '{print $1}')
cat > "$tmp/setup" <<'HEADER'
#!/usr/bin/env bash
set -euo pipefail
umask 077
target="$HOME/vhih-hue-bridge"
if [[ -e "$target" ]]; then echo "Abbruch: $target existiert schon. Bestehende Installation bleibt erhalten."; exit 1; fi
if [[ $(id -u) == 0 ]]; then echo "Bitte als normaler Benutzer mit Docker-Zugriff starten."; exit 1; fi
if [[ $(uname -s) != Linux ]]; then echo "Linux erforderlich."; exit 1; fi
if ! command -v tar >/dev/null || ! command -v gzip >/dev/null; then
  read -r -p "tar und gzip mit sudo apt-get installieren? [j/N] " answer
  case "$answer" in j|J|ja|y|Y) sudo apt-get update && sudo apt-get install -y --no-remove tar gzip;; *) exit 1;; esac
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sed '1,/^__ARCHIVE__$/d' "$0" | base64 -d > "$tmp/code.tgz"
HEADER
printf 'echo "%s  $tmp/code.tgz" | sha256sum -c -\n' "$hash" >> "$tmp/setup"
cat >> "$tmp/setup" <<'HEADER'
mkdir "$target"
tar -xzf "$tmp/code.tgz" -C "$target"
bash "$target/install.sh" "$@"
exit 0
__ARCHIVE__
HEADER
base64 < "$tmp/code.tgz" >> "$tmp/setup"
install -m 755 "$tmp/setup" vhih-install.sh
