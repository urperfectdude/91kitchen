#!/usr/bin/env bash
# Puts 91kitchen behind an Apache that already serves other sites. Their files are not touched.
#   deploy/apache.sh example.com 8091 admin.example.com [chef.example.com]
set -euo pipefail
host=$1 port=$2 admin=$3 chef=${4:-}
aliases="$admin${chef:+ $chef}"
[[ "$host$admin$chef" =~ ^[A-Za-z0-9.-]+$ && "$port" =~ ^[0-9]+$ ]] || { echo "Usage: $0 HOST PORT ADMIN_HOST [CHEF_HOST]"; exit 1; }
# "zz-" loads it last, so it never becomes the default site for other names or for the bare IP address.
conf=/etc/apache2/sites-available/zz-91kitchen.conf

apache2ctl configtest 2>&1 | grep -q 'Syntax OK' || { echo "Apache's current configuration has an error, so nothing was changed:"; apache2ctl configtest; exit 1; }
if [ -f "$conf" ] && grep -qx "	ServerName $host" "$conf" && grep -qx "	ServerAlias $aliases" "$conf" && grep -qF "127.0.0.1:$port/" "$conf"; then
  echo "Apache already serves $host and $aliases"; exit 0 # keeps what certbot added
fi
[ ! -f "$conf" ] || cp "$conf" "$conf.bak"
# Once there's a certificate, plain http goes to https for every name. (Certbot adds this too, but a rewrite of
# this file would lose it.)
redirect=
if [ -d "/etc/letsencrypt/live/$host" ]; then
  redirect="RewriteEngine on"
  for n in $aliases; do redirect+=$'\n'"RewriteCond %{SERVER_NAME} =$n [OR]"; done
  redirect+=$'\n'"RewriteCond %{SERVER_NAME} =$host"$'\n'"RewriteRule ^ https://%{SERVER_NAME}%{REQUEST_URI} [END,NE,R=permanent]"
fi
cat > "$conf" <<CONF
<VirtualHost *:80>
	ServerName $host
	ServerAlias $aliases
	ProxyRequests Off
	ProxyPreserveHost On
	ProxyPass /.well-known/acme-challenge/ !
	ProxyPass / http://127.0.0.1:$port/ retry=0 timeout=60
	ProxyPassReverse / http://127.0.0.1:$port/
$redirect
</VirtualHost>
CONF
# The https site certbot made from this one needs the same names.
ssl=/etc/apache2/sites-available/zz-91kitchen-le-ssl.conf
[ ! -f "$ssl" ] || { cp "$ssl" "$ssl.bak"; sed -i "s#^\tServerAlias .*#\tServerAlias $aliases#" "$ssl"; }
a2enmod -q proxy proxy_http${redirect:+ rewrite}
a2ensite -q zz-91kitchen
if ! apache2ctl configtest 2>/tmp/91kitchen-apache; then
  cat /tmp/91kitchen-apache; a2dissite -q zz-91kitchen
  echo "Apache refused the new site, so it was switched off. Other sites are unaffected."; exit 1
fi
if command -v systemctl >/dev/null && systemctl is-active --quiet apache2; then systemctl reload apache2; else apache2ctl graceful; fi
echo "Apache now serves $host and $aliases"
