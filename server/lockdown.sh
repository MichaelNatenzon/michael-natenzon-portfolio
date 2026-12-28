#!/bin/bash
# Secures a Debian server. Safe to run again: what is already in place stays as it is.
# The SSH and firewall changes undo themselves unless you confirm a second login within 10 minutes.
set -euo pipefail
umask 022

say() { echo; echo "== $*"; }
stop() { echo "STOP: $*" >&2; exit 1; }

here=$(cd "$(dirname "$0")" && pwd)
state=/var/lib/site-kit
. "$here/server.conf"

[ "$(id -u)" = 0 ] || stop "run this with sudo, or as root"
grep -q '^ID=debian$' /etc/os-release || stop "this is written for Debian"
keys=$(grep -vE '^[[:space:]]*(#|$)' "$here/login_keys" || true)
[ -n "$keys" ] || stop "server/login_keys holds no key; you would lock yourself out"
while read -r key; do
  ssh-keygen -lf - <<<"$key" >/dev/null || stop "not a public key in server/login_keys: $key"
done <<<"$keys"

fill() { sed -e "s/@SSH_PORT@/$SSH_PORT/g" -e "s/@ADMIN_USER@/$ADMIN_USER/g" "$here/$1"; }


say "Security updates, and the few packages needed"
export DEBIAN_FRONTEND=noninteractive
apt="apt-get -qy -o DPkg::Lock::Timeout=300 -o Dpkg::Options::=--force-confold"
$apt update
$apt full-upgrade
$apt --no-install-recommends install \
  nginx certbot nftables unattended-upgrades openssh-server sudo curl openssl procps
cat > /etc/apt/apt.conf.d/52site-kit <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
CONF


say "The account $ADMIN_USER"
id "$ADMIN_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$ADMIN_USER"
usermod -aG sudo "$ADMIN_USER"
home=$(getent passwd "$ADMIN_USER" | cut -d: -f6)
install -d -m 700 -o "$ADMIN_USER" -g "$ADMIN_USER" "$home/.ssh"
install -m 600 -o "$ADMIN_USER" -g "$ADMIN_USER" /dev/stdin "$home/.ssh/authorized_keys" <<<"$keys"
if [ "$(passwd -S "$ADMIN_USER" | cut -d' ' -f2)" != P ]; then
  echo "Choose a password for $ADMIN_USER. It is for sudo only; SSH never accepts it."
  passwd "$ADMIN_USER"
fi


say "Kernel settings"
cat > /etc/sysctl.d/60-site-kit.conf <<'CONF'
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
kernel.unprivileged_bpf_disabled = 1
net.core.bpf_jit_harden = 2
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv6.conf.all.accept_redirects = 0
CONF
sysctl -q --system >/dev/null


say "Web server"
install -d /var/www/acme /etc/nginx/sites-enabled /etc/systemd/system/nginx.service.d
rm -f /etc/nginx/sites-enabled/default
install -m 644 "$here/nginx.conf" /etc/nginx/nginx.conf
install -m 644 "$here/nginx-sandbox.conf" /etc/systemd/system/nginx.service.d/sandbox.conf
install -d /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload nginx\n' | install -m 755 /dev/stdin /etc/letsencrypt/renewal-hooks/deploy/reload-nginx
systemctl daemon-reload
nginx -t
systemctl enable -q nginx certbot.timer
systemctl start certbot.timer
systemctl restart nginx


say "SSH and firewall"
sshd_file=/etc/ssh/sshd_config.d/00-site-kit.conf
if [ -f "$state/confirmed" ] && cmp -s <(fill sshd.conf) "$sshd_file" && cmp -s <(fill nftables.conf) /etc/nftables.conf; then
  echo "Already in place."
  exit 0
fi

# A run that was cut off left changes nobody confirmed: back to the start first.
[ ! -f "$state/pending" ] || sh "$state/undo.sh"

# What to go back to, and three ways back: this script when it stops early, a timer, and the next boot.
rm -rf "$state/before"
install -d -m 700 "$state" "$state/before"
rm -f "$state/confirmed"
[ ! -f "$sshd_file" ] || cp "$sshd_file" "$state/before/sshd.conf"
[ ! -f /etc/nftables.conf ] || cp /etc/nftables.conf "$state/before/nftables.conf"
if command -v ufw >/dev/null && LC_ALL=C ufw status | grep -x 'Status: active' >/dev/null; then
  touch "$state/before/ufw-on"         # ufw's rules cannot be saved with nft; the undo starts ufw again instead
else
  { echo "flush ruleset"; nft list ruleset; } > "$state/before/ruleset"
  nft -c -f "$state/before/ruleset" || stop "the firewall on this server cannot be saved, so it could not be undone. Remove it first."
fi
! systemctl -q is-enabled nftables || touch "$state/before/firewall-enabled"
! systemctl -q is-active ssh.socket || touch "$state/before/socket-on"
[ "$(systemctl is-enabled ssh.socket 2>/dev/null || true)" != masked ] || touch "$state/before/socket-masked"
cat > "$state/undo.sh" <<UNDO
#!/bin/sh
[ -f $state/pending ] || exit 0
cd $state/before
if [ -f sshd.conf ]; then cp sshd.conf $sshd_file; else rm -f $sshd_file; fi
if [ -f nftables.conf ]; then cp nftables.conf /etc/nftables.conf; else rm -f /etc/nftables.conf; fi
[ -f firewall-enabled ] || systemctl disable nftables
firewall=back
if [ -f ufw-on ]; then nft flush ruleset; ufw --force enable; else nft -f ruleset; fi || firewall=lost
[ \$firewall = back ] || nft flush ruleset        # better no firewall than one that locks you out
[ -f socket-masked ] || systemctl unmask ssh.socket
if [ -f socket-on ]; then systemctl stop ssh.service; systemctl enable --now ssh.socket; else systemctl restart ssh.service; fi
rm -f $state/pending
if [ \$firewall = back ]; then
  echo "SSH and the firewall are back to how they were."
else
  echo "SSH is back to how it was, but the old firewall did not come back: NO FIREWALL IS RUNNING."
fi
UNDO
cat > /etc/systemd/system/site-kit-undo.service <<UNIT
[Unit]
Description=Undo SSH and firewall changes that nobody confirmed
ConditionPathExists=$state/pending
After=ssh.service ssh.socket nftables.service
[Service]
Type=oneshot
ExecStart=/bin/sh $state/undo.sh
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/site-kit-undo.timer <<'UNIT'
[Unit]
Description=Undo SSH and firewall changes after 10 minutes
[Timer]
OnActiveSec=10min
AccuracySec=1s
UNIT
systemctl daemon-reload
systemctl enable -q site-kit-undo.service
systemctl stop site-kit-undo.timer
touch "$state/pending"
trap 'sh "$state/undo.sh"' EXIT
systemctl start site-kit-undo.timer

install -d /etc/ssh/sshd_config.d /run/sshd
fill sshd.conf > "$sshd_file"
settings=$(sshd -T -C "user=$ADMIN_USER,host=localhost,addr=127.0.0.1") || stop "sshd does not accept the settings"
for wanted in "port $SSH_PORT" "passwordauthentication no" "kbdinteractiveauthentication no" "permitrootlogin no"; do
  grep -qx "$wanted" <<<"$settings" || stop "another SSH setting overrides '$wanted'"
done
[ "$(grep -c '^port ' <<<"$settings")" = 1 ] || stop "/etc/ssh/sshd_config sets another Port; remove that line"

fill nftables.conf > /etc/nftables.conf
nft -c -f /etc/nftables.conf || stop "the firewall does not accept the rules"
systemctl enable -q nftables
[ ! -f "$state/before/ufw-on" ] || ufw disable        # two firewalls would block each other, also after a reboot
nft -f /etc/nftables.conf
# Debian's ssh.socket ignores the port in sshd's settings and can take SSH back to port 22.
systemctl disable -q --now ssh.socket 2>/dev/null || true
systemctl mask -q ssh.socket
systemctl enable -q ssh.service
systemctl restart ssh.service

address=$(hostname -I | cut -d' ' -f1)
cat <<TEXT

  Keep this window open. In a SECOND window, log in:

      ssh -p $SSH_PORT -i ~/.ssh/server_login $ADMIN_USER@$address

  server_login is the file with your login key; change the name if yours is called something else.
  Touch the key when it blinks. If it fails, just try again: this question waits.
  When it works, type yes here. Without a yes within 10 minutes,
  SSH and the firewall go back to how they were.
TEXT
answer=
read -r -t 570 -p "  Did the second login work? " answer </dev/tty || true
[ "$answer" = yes ] || stop "no yes"
trap - EXIT
rm -f "$state/pending"
touch "$state/confirmed"
systemctl stop site-kit-undo.timer
systemctl disable -q site-kit-undo.service
echo "  Locked down."
