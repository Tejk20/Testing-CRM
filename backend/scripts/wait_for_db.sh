#!/bin/sh
# Usage: scripts/wait_for_db.sh host port
until nc -z "$1" "$2"; do
  echo "Waiting for database at $1:$2 ..."
  sleep 1
done
