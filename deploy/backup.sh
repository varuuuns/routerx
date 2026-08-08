#!/usr/bin/env bash
# Nightly backup of routerx's stateful Docker volumes to Backblaze B2.
#
# One-time setup on the VM before this script will work:
#   1. Install rclone: curl https://rclone.org/install.sh | sudo bash
#   2. rclone config -> New remote named "b2remote" -> type "b2" -> paste your
#      B2 keyID/applicationKey (do this interactively on the VM; never put
#      real credentials in this file or in git).
#   3. Create the destination bucket once: rclone mkdir b2remote:routerx-backups
#   4. Optional: export BETTERSTACK_HEARTBEAT_URL in the environment (e.g. via
#      an EnvironmentFile= in the systemd timer, or /etc/environment) to get
#      alerted if this job stops running.
#
# Run via cron, e.g.: 0 3 * * * /opt/routerx/deploy/backup.sh >> /var/log/routerx-backup.log 2>&1

set -euo pipefail

# Docker prefixes volume names with the compose project (directory) name.
# Verify with `docker volume ls` and adjust PROJECT if it doesn't match.
PROJECT="routerx"
VOLUMES=(
    "${PROJECT}_cassandra_data"
    "${PROJECT}_clickhouse_data"
    "${PROJECT}_zookeeper_data"
    "${PROJECT}_zookeeper_datalog"
)

BACKUP_DIR="/opt/routerx/backups"
DATE="$(date +%Y-%m-%d_%H-%M)"
B2_REMOTE="b2remote:routerx-backups"

mkdir -p "$BACKUP_DIR"

for VOL in "${VOLUMES[@]}"; do
    echo "Backing up volume: $VOL"
    docker run --rm \
        -v "${VOL}:/data:ro" \
        -v "${BACKUP_DIR}:/backup" \
        alpine \
        tar czf "/backup/${VOL}_${DATE}.tar.gz" -C /data .
done

echo "Uploading to $B2_REMOTE"
rclone copy "$BACKUP_DIR" "$B2_REMOTE" --min-age 1h

# Keep 2 days of local copies; B2 retains everything uploaded (set a bucket
# lifecycle rule in the B2 console if you want it to expire old backups too).
find "$BACKUP_DIR" -name "*.tar.gz" -mtime +2 -delete

if [ -n "${BETTERSTACK_HEARTBEAT_URL:-}" ]; then
    curl -fsS -m 10 --retry 3 "$BETTERSTACK_HEARTBEAT_URL" >/dev/null || true
fi

echo "Backup complete: $DATE"
