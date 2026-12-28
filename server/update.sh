#!/bin/bash
# Checks the signed release in a folder, then runs the lockdown and the deploy that came with it.
# The first run installs this script as /usr/local/sbin/site-update and keeps the keys that may sign,
# so a later folder can bring neither its own checker nor its own keys.
set -euo pipefail
umask 022

stop() { echo "STOP: $*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || stop "run this with sudo, or as root"
[ $# -ge 1 ] || stop "which folder? For example: sudo site-update /home/me/kit"
kit=$(cd "$1" && pwd)
shift
signers=/etc/site-kit/signers
[ -f "$signers" ] || signers=$kit/signers

echo "== Signature and files"
[ -f "$kit/release/MANIFEST.sha256.sig" ] || stop "this release is not signed"
install -d /srv/www
new=$(mktemp -d /srv/www/.new.XXXXXX)
trap 'rm -rf "$new"' EXIT
cp -RP "$kit/release/." "$new"         # everything from here on checks and uses this copy, not the folder
cd "$new"
ssh-keygen -Y verify -f "$signers" -I site -n site-release -s MANIFEST.sha256.sig < MANIFEST.sha256 ||
  stop "not signed by a key this server knows ($signers)"

rm -rf www/release                     # a copy of the list, for visitors; put back below
[ -z "$(find . ! -type f ! -type d)" ] || stop "the release holds something that is not a plain file"
sha256sum --check --strict --quiet MANIFEST.sha256 || stop "a file differs from the signed list"
listed=$(cut -c67- MANIFEST.sha256 | LC_ALL=C sort)
present=$(find . -type f ! -path './MANIFEST.sha256' ! -path './MANIFEST.sha256.sig' -printf '%P\n' | LC_ALL=C sort)
[ "$listed" = "$present" ] || stop "the release holds files that are not on the signed list"
install -d www/release
cp MANIFEST.sha256 MANIFEST.sha256.sig www/release/
chmod -R u=rwX,go=rX .

install -d /etc/site-kit
[ -f /etc/site-kit/signers ] || install -m 644 "$kit/signers" /etc/site-kit/signers
install -m 755 server/update.sh /usr/local/sbin/site-update

cd /
bash "$new/server/lockdown.sh"
bash "$new/server/deploy.sh" "$new" "$@"
