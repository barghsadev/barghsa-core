#!/usr/bin/env bash
set -euo pipefail
umask 077

receipt=${1:-}
bundle_dir=${2:-}
bundle_manifest_sha=${3:-}
retained_scans=${4:-}
retained_sha=${5:-}
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"
if [[ -n $(git status --porcelain) ]]; then
  echo 'Commit deployment changes before building a release' >&2
  exit 1
fi
commit="$(git rev-parse HEAD)"
version=$(python3 deploy/staging/release-queue.py check-release --commit "$commit")
python3 kanban/scripts/board.py ready --release "$version"
# Validate notes and Telegram channel before spending time building images.
python3 deploy/staging/notify-release.py --check --commit "$commit"
host="${BARGHSA_VPS_HOST:-89.42.199.13}"
port="${BARGHSA_VPS_SSH_PORT:-30222}"
tag="vps-$commit"
remote="root@$host"
ssh_args=(-p "$port" -o BatchMode=yes)
scp_args=(-P "$port" -o BatchMode=yes)

release_flag=''
# The production-readiness milestone and its successors require a recoverable staging database.
if [[ ! "$version" =~ ^0\.[0-5]\. ]]; then
  release_flag=' --require-protected-backup'
  ssh "${ssh_args[@]}" "$remote" 'bash -s -- --check-protected-backup' < deploy/staging/release.sh
  # Hold the transfer when the database volume or its monitoring is unhealthy.
  ssh "${ssh_args[@]}" "$remote" 'python3 -I -' < deploy/staging/check-postgres-disk.py
fi
if [[ -n "$bundle_dir" ]]; then
  bundle=$(python3 deploy/staging/release-queue.py verify-image-bundle "$bundle_dir" "$commit" "$bundle_manifest_sha")
  read -r app_id web_id archive_sha <<< "$bundle"
fi

images=()
postgres_volume=barghsa-staging_pgdata
stateful=$(ssh "${ssh_args[@]}" "$remote" \
  "if test -e /etc/barghsa/staging/active-images.env; then grep -E '^BARGHSA_(POSTGRES_IMAGE|POSTGRES_VOLUME|CLAMAV_IMAGE)=' /etc/barghsa/staging/active-images.env; fi")
if [[ -n "$stateful" ]]; then
  postgres_image=$(printf '%s\n' "$stateful" | sed -n 's/^BARGHSA_POSTGRES_IMAGE=//p')
  clamav_image=$(printf '%s\n' "$stateful" | sed -n 's/^BARGHSA_CLAMAV_IMAGE=//p')
  if [[ "$stateful" == *BARGHSA_POSTGRES_VOLUME=* ]]; then
    postgres_volume=$(printf '%s\n' "$stateful" | sed -n 's/^BARGHSA_POSTGRES_VOLUME=//p')
  fi
  [[ "$postgres_image" =~ ^barghsa-postgres:vps-[a-z0-9._-]+$ &&
     "$clamav_image" =~ ^barghsa-clamav:vps-[a-z0-9._-]+$ ]] || {
    echo 'Invalid active stateful image tags on VPS' >&2
    exit 1
  }
  [[ "$postgres_volume" =~ ^barghsa-staging_pgdata([._-][a-z0-9][a-z0-9._-]*)?$ ]] || {
    echo 'Invalid active PostgreSQL volume name on VPS' >&2
    exit 1
  }
  # shellcheck disable=SC2029 # Both tags are restricted to the validated local image names above.
  stateful_ids=$(ssh "${ssh_args[@]}" "$remote" \
    "docker image inspect --format '{{.Id}}' '$postgres_image' '$clamav_image'")
  read -r postgres_id clamav_id extra <<< "${stateful_ids//$'\n'/ }"
  [[ -z "$extra" ]] || {
    echo 'Expected exactly two retained stateful image IDs' >&2
    exit 1
  }
  echo 'Keeping the existing PostgreSQL and ClamAV images and volumes' >&2
else
  if [[ -n "$retained_scans" || -n "$retained_sha" ]]; then
    echo 'First staging install scans its newly built stateful images' >&2
    exit 1
  fi
  if [[ -n "$bundle_dir" ]]; then
    echo 'The application image bundle needs an initialized staging database and scanner' >&2
    exit 1
  fi
  postgres_image="barghsa-postgres:$tag"
  clamav_image="barghsa-clamav:$tag"
  bash deploy/staging/build-postgres-image.sh "$postgres_image"
  docker build --platform linux/amd64 -f deploy/clamav/Dockerfile -t "$clamav_image" .
  images+=("$postgres_image" "$clamav_image")
  postgres_id=$(docker image inspect --format '{{.Id}}' "$postgres_image")
  clamav_id=$(docker image inspect --format '{{.Id}}' "$clamav_image")
fi
[[ "$postgres_id" =~ ^sha256:[0-9a-f]{64}$ && "$clamav_id" =~ ^sha256:[0-9a-f]{64}$ ]] || {
  echo 'Invalid PostgreSQL or ClamAV image ID' >&2
  exit 1
}
if [[ -n "$stateful" ]]; then
  if [[ -z "$retained_scans" || -z "$retained_sha" ]]; then
    echo 'Initialized staging requires --retained-scans. Supply the passing evidence when retrying this job.' >&2
    exit 1
  fi
  python3 deploy/staging/release-queue.py verify-retained-scans "$retained_scans" "$postgres_id" "$clamav_id" "$retained_sha"
  evidence_root=${receipt:+$(dirname -- "$receipt")}
  evidence_root=${evidence_root:-"$HOME/.local/state/barghsa-staging-queue/image-scans"}
  mkdir -p -- "$evidence_root"
  retained_license_dir=$(mktemp -d "$evidence_root/retained-licenses.XXXXXXXX")
  retained_license_report="$retained_license_dir/release-licenses.json"
  echo "Checking licenses for the retained images; evidence: $retained_license_report" >&2
  python3 scripts/check-release-licenses.py "$retained_scans" "$commit" \
    --staging-retained "$postgres_id" "$clamav_id" --report "$retained_license_report"
  retained_license_sha=$(shasum -a 256 < "$retained_license_report")
  retained_license_sha=${retained_license_sha%% *}
fi

if [[ -z "$bundle_dir" ]]; then
  docker build --platform linux/amd64 --build-arg "BARGHSA_RELEASE_SHA=$commit" -f Dockerfile.base --target production -t "barghsa-app:$tag" .
  docker build --platform linux/amd64 --build-arg "BARGHSA_RELEASE_SHA=$commit" -f Dockerfile.web --target production -t "barghsa-web:$tag" .
  app_id=$(docker image inspect --format '{{.Id}}' "barghsa-app:$tag")
  web_id=$(docker image inspect --format '{{.Id}}' "barghsa-web:$tag")
fi
[[ "$app_id" =~ ^sha256:[0-9a-f]{64}$ && "$web_id" =~ ^sha256:[0-9a-f]{64}$ ]] || {
  echo 'Invalid release image IDs' >&2
  exit 1
}
# A rebuild of the same source must never replace a tag used for rollback.
app_image="barghsa-app:$tag-${app_id#sha256:}"
web_image="barghsa-web:$tag-${web_id#sha256:}"

if [[ -n "$bundle_dir" ]]; then
  scan_dir=$bundle_dir
  # The destination checks the complete archive before Docker reads any tag.
  load_archive=$(cat <<'BASH'
set -euo pipefail
umask 077
archive=$(mktemp)
trap 'rm -f -- "$archive"' EXIT
cat > "$archive"
printf '%s  %s\n' "$1" "$archive" | sha256sum --check --status
docker load --input "$archive"
BASH
)
  printf -v load_command 'bash -c %q -- %q' "$load_archive" "$archive_sha"
  echo 'Transferring verified staging image bundle over SSH' >&2
  # shellcheck disable=SC2029 # The fixed script and checked hash are quoted for the remote shell.
  ssh "${ssh_args[@]}" "$remote" "$load_command" < "$bundle_dir/images.tar.gz"
else
  docker image tag "$app_id" "$app_image"
  docker image tag "$web_id" "$web_image"
  images+=("$app_image" "$web_image")

  # Scan the exact new images and retain each attempt, including failures.
  scan_root="${HOME}/.local/state/barghsa-staging-queue/image-scans"
  if [[ -n "$receipt" ]]; then
    scan_root=$(dirname -- "$receipt")
  fi
  mkdir -p -- "$scan_root"
  scan_dir=$(mktemp -d "$scan_root/image-scan.XXXXXXXX")
  echo "Scanning release images; evidence: $scan_dir" >&2
  bash scripts/check-runtime-images.sh "$scan_dir" "${images[@]}"
  license_mode=initialized
  if [[ -z "$stateful" ]]; then
    license_mode=bootstrap
  fi
  python3 scripts/check-release-licenses.py "$scan_dir" "$commit" \
    --staging-local "$license_mode" --report "$scan_dir/release-licenses.json"

  echo 'Transferring release images over SSH' >&2
  docker save "${images[@]}" \
    | gzip -1 | ssh "${ssh_args[@]}" "$remote" 'gzip -d | docker load'
fi

ssh "${ssh_args[@]}" "$remote" 'mkdir -p /opt/barghsa/staging /etc/barghsa/staging /etc/nginx/snippets /etc/letsencrypt/renewal-hooks/deploy'
scp "${scp_args[@]}" deploy/staging/compose.yml deploy/staging/compose.wal-archive.yml deploy/staging/compose.objectstore-webhook.yml deploy/staging/postgres.conf deploy/staging/freshclam.conf deploy/staging/check-s3.py "$remote:/opt/barghsa/staging/"
scp "${scp_args[@]}" deploy/staging/release.sh "$remote:/usr/local/sbin/barghsa-staging-release"
scp "${scp_args[@]}" deploy/staging/init-runtime.sh "$remote:/usr/local/sbin/barghsa-staging-init-runtime"
scp "${scp_args[@]}" deploy/staging/certbot-reload-nginx.sh "$remote:/etc/letsencrypt/renewal-hooks/deploy/barghsa-reload-nginx"
ssh "${ssh_args[@]}" "$remote" 'chmod 750 /usr/local/sbin/barghsa-staging-release /usr/local/sbin/barghsa-staging-init-runtime /etc/letsencrypt/renewal-hooks/deploy/barghsa-reload-nginx'
nginx_stage=$(ssh "${ssh_args[@]}" "$remote" 'mktemp -d /tmp/barghsa-staging-nginx.XXXXXXXX')
[[ $nginx_stage =~ ^/tmp/barghsa-staging-nginx\.[A-Za-z0-9]{8}$ ]]
if ! scp "${scp_args[@]}" deploy/staging/nginx-api-proxy.conf deploy/staging/nginx-s3-proxy.conf \
  deploy/staging/nginx.conf "$remote:$nginx_stage/"; then
  # shellcheck disable=SC2029 # The path is restricted to the temporary directory above.
  ssh "${ssh_args[@]}" "$remote" "rm -rf -- $nginx_stage"
  exit 1
fi
# shellcheck disable=SC2029 # The path is restricted to the temporary directory above.
ssh "${ssh_args[@]}" "$remote" "bash -s -- $nginx_stage" < deploy/staging/install-nginx.sh
ssh "${ssh_args[@]}" "$remote" '/usr/local/sbin/barghsa-staging-init-runtime'

release_tmp="$(mktemp -d)"
trap 'rm -rf "$release_tmp"' EXIT
manifest="$release_tmp/candidate.env"
cat > "$manifest" <<EOF
BARGHSA_STAGING_RELEASE_COMMIT=$commit
BARGHSA_STAGING_RELEASE_VERSION=$version
BARGHSA_APP_IMAGE=$app_image
BARGHSA_APP_IMAGE_ID=$app_id
BARGHSA_WEB_IMAGE=$web_image
BARGHSA_WEB_IMAGE_ID=$web_id
BARGHSA_POSTGRES_IMAGE=$postgres_image
BARGHSA_POSTGRES_IMAGE_ID=$postgres_id
BARGHSA_POSTGRES_VOLUME=$postgres_volume
BARGHSA_CLAMAV_IMAGE=$clamav_image
BARGHSA_CLAMAV_IMAGE_ID=$clamav_id
EOF
candidate="/etc/barghsa/staging/candidate-$tag-${app_id#sha256:}-${web_id#sha256:}.env"
scp "${scp_args[@]}" "$manifest" "$remote:$candidate"
# shellcheck disable=SC2029 # The fixed candidate path is intentionally expanded locally.
ssh "${ssh_args[@]}" "$remote" "chmod 600 $candidate"
release_command="/usr/local/sbin/barghsa-staging-release $candidate$release_flag"
# shellcheck disable=SC2029 # The manifest path and optional flag are constructed locally.
ssh "${ssh_args[@]}" "$remote" "$release_command" | tee "$release_tmp/release.log"
verify=(verify-images --commit "$commit" --version "$version" --app-id "$app_id" --web-id "$web_id"
  --postgres-id "$postgres_id" --clamav-id "$clamav_id" --release-log "$release_tmp/release.log" --scan-dir "$scan_dir")
if [[ -z "$stateful" ]]; then
  verify+=(--includes-stateful)
else
  verify+=(--retained-scans "$retained_scans" --retained-sha "$retained_sha"
    --retained-license-report "$retained_license_report" --retained-license-sha "$retained_license_sha")
fi
runtime_receipt=${receipt:-"$release_tmp/runtime-images.json"}
verify+=(--receipt "$runtime_receipt")
python3 deploy/staging/release-queue.py "${verify[@]}"
if [[ -n "$release_flag" ]]; then
  python3 deploy/staging/release-queue.py verify-live-runtime --commit "$commit" \
    --version "$version" --receipt "$runtime_receipt"
fi
notify=(--commit "$commit")
if [[ -n "$receipt" ]]; then
  notify+=(--receipt "$(dirname -- "$receipt")/telegram.json")
fi
python3 deploy/staging/notify-release.py "${notify[@]}"
