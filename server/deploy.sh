#!/bin/bash
# Puts a release live that update.sh has checked.
# If anything fails or is interrupted, the website that was live before stays live.
set -euo pipefail
umask 022

say() { echo; echo "== $*"; }
stop() { echo "STOP: $*" >&2; exit 1; }

new=$1
test_run=no
[ "${2:-}" != --test ] || test_run=yes
. "$new/site.conf"                     # SITE, FORWARDS, EMAIL
[[ "$SITE" =~ ^[a-z0-9.-]+$ ]] || stop "odd site name"


say "Certificate"
cert=/etc/letsencrypt/live/$SITE
test_cert=/etc/site-kit/$SITE.test-certificate
if [ $test_run = yes ]; then
  if [ ! -e "$cert" ]; then
    install -d -m 700 "$cert"
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 30 -subj "/CN=$SITE" \
      -addext "subjectAltName=$(printf 'DNS:%s,' $SITE $FORWARDS | sed 's/,$//')" \
      -keyout "$cert/privkey.pem" -out "$cert/fullchain.pem" 2>/dev/null
  fi
  echo "Test run: self-signed, unless there is a real one already."
else
  if [ -e "$cert" ] && [ ! -f "/etc/letsencrypt/renewal/$SITE.conf" ]; then
    rm -rf "$test_cert"                # from a test run: aside, and back if there is no real one
    mv "$cert" "$test_cert"
  fi
  if ! certbot certonly --webroot -w /var/www/acme --cert-name "$SITE" $(printf -- '-d %s ' $SITE $FORWARDS) \
    --email "$EMAIL" --agree-tos --no-eff-email --non-interactive --keep-until-expiring --expand; then
    [ ! -e "$test_cert" ] || [ -e "$cert" ] || mv "$test_cert" "$cert"
    stop "no certificate. Do all of these point to this server? $SITE $FORWARDS"
  fi
  rm -rf "$test_cert"
fi


say "Going live"
base=/srv/www/$SITE
config=/etc/nginx/sites-enabled/$SITE.conf
release=releases/$(date -u +%Y%m%d-%H%M%S)-$(sha256sum "$new/MANIFEST.sha256" | cut -c1-8)
before=$(readlink "$base/current" || true)
old_config=$(mktemp)
[ ! -f "$config" ] || cp "$config" "$old_config"

point_to() { ln -sfn "$1" "$base/.current" && mv -T "$base/.current" "$base/current"; }

go_back() {
  set +e
  if [ -n "$before" ]; then
    point_to "$before"
    install -m 644 "$old_config" "$config"
  else
    rm -f "$config" "$base/current"
  fi
  systemctl reload nginx
  rm -rf "${base:?}/$release" "$old_config"
  echo "The website is as it was before." >&2
}
trap go_back EXIT                      # until the new release has answered

install -d "$base/releases"
mv "$new" "$base/$release"
chmod 755 "$base/$release"
point_to "$release"
install -m 644 "$base/$release/nginx.conf" "$config"
nginx -t || stop "nginx does not accept the settings"
systemctl reload nginx || stop "nginx did not reload"

insecure=
[ $test_run = no ] || insecure=--insecure
works=no
for _ in 1 2 3 4 5; do
  sleep 1
  if curl -fsS $insecure --max-time 10 --resolve "$SITE:443:127.0.0.1" "https://$SITE/release/MANIFEST.sha256" |
    cmp -s - "$base/$release/MANIFEST.sha256"; then works=yes; break; fi
done
[ $works = yes ] || stop "the website does not answer with the new release"

trap - EXIT
rm -f "$old_config"
ls -1d "$base"/releases/* | head -n -3 | xargs -r rm -rf      # the last three stay
echo "Live: https://$SITE"
