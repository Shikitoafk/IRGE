#!/bin/sh
set -eu
umask 077

: "${IRGE_PILOT_ORIGIN:?Set the approved private pilot origin}"
: "${CREDENTIALS_DIRECTORY:?Install the service credential before launch}"
case "$IRGE_PILOT_ORIGIN" in
  https://*) ;;
  *) echo 'Remote worker requires HTTPS' >&2; exit 2 ;;
esac
IRGE_PILOT_WORKER_TOKEN=$(cat "$CREDENTIALS_DIRECTORY/worker-token")
export IRGE_PILOT_WORKER_TOKEN
exec /usr/local/bin/node /opt/irge/source/integration/hosted-pilot/worker.cjs
