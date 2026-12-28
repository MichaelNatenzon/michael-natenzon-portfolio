#!/bin/sh
# Turns a clean Debian server into this website:  sudo sh run.sh
# Later updates:  sudo site-update <this folder>   (runs nothing from the folder before its signature is checked)
# With --test it uses a self-signed certificate, for a trial without the real domains.
set -eu
cd "$(dirname "$0")"
if [ -x /usr/local/sbin/site-update ]; then
  exec /usr/local/sbin/site-update "$PWD" "$@"
fi
exec bash server/update.sh "$PWD" "$@"
