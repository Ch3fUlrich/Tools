#!/bin/sh
set -e

PORT="${PORT:-6805}"
if ! printf '%s' "$PORT" | grep -Eq '^[0-9]+$'; then
  echo "Invalid PORT value: '$PORT' (must be numeric)" >&2
  exit 1
fi

echo "Configuring nginx to listen on port ${PORT}..."

cp /usr/share/nginx/default.conf.template /tmp/default.conf.template || true
cp /usr/share/nginx/security-headers.conf /tmp/security-headers.conf || true

# Optional same-origin API proxy. The frontend is built with an empty NEXT_PUBLIC_API_URL, so
# the browser calls /api/... on this server; API_UPSTREAM (e.g. http://backend:3001) makes
# nginx forward those calls. Leave it unset when a reverse proxy in front routes /api/*.
API_UPSTREAM="${API_UPSTREAM:-}"
API_PROXY=""
if [ -n "$API_UPSTREAM" ]; then
  # Strict shape check: the value lands in nginx.conf via sed, so nothing but scheme, host
  # and port may pass.
  if ! printf '%s' "$API_UPSTREAM" | grep -Eq '^https?://[A-Za-z0-9._-]+(:[0-9]+)?$'; then
    echo "Invalid API_UPSTREAM value: '$API_UPSTREAM' (want http(s)://host[:port])" >&2
    exit 1
  fi
  echo "Proxying /api/ to ${API_UPSTREAM}..."
  # One line: ^~ keeps the static-asset regex location from claiming /api/... URLs.
  API_PROXY="location ^~ /api/ { proxy_pass ${API_UPSTREAM}; proxy_http_version 1.1; proxy_set_header Host \$host; proxy_set_header X-Real-IP \$remote_addr; proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto \$scheme; client_max_body_size 25m; proxy_read_timeout 120s; }"
fi

sed -e "s/\${PORT}/${PORT}/g" -e "s|#API_PROXY#|${API_PROXY}|" /tmp/default.conf.template > /etc/nginx/conf.d/default.conf
cp /tmp/security-headers.conf /etc/nginx/conf.d/security-headers.conf

mkdir -p /var/cache/nginx/client_temp /var/log/nginx /var/run

echo "Starting nginx..."
exec nginx -g 'daemon off;'
