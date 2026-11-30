#!/usr/bin/env bash
# 把打好的 Android APK 传到自建服务端 VM，供手机通过 https://<host>/app/ 下载（HTTP Basic 密码保护）。
# 用法：scripts/publish-apk.sh [apk 路径]
# 默认 apk：frontend/apps/mobile/android/app/build/outputs/apk/release/app-release.apk
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APK="${1:-$ROOT/frontend/apps/mobile/android/app/build/outputs/apk/release/app-release.apk}"
PROJECT="${CINDY_GCP_PROJECT:-cindy-server-11281634}"
ZONE="${CINDY_GCP_ZONE:-us-west1-b}"
VM="${CINDY_GCP_VM:-cindy-server}"
HOST="${CINDY_SERVER_HOST:-35-247-21-206.sslip.io}"

[ -f "$APK" ] || { echo "找不到 APK：$APK" >&2; exit 1; }

gcloud compute scp --project "$PROJECT" --zone "$ZONE" "$APK" "$VM:/tmp/cindy.apk"
gcloud compute ssh --project "$PROJECT" --zone "$ZONE" "$VM" --command \
  'sudo install -m 644 /tmp/cindy.apk /var/www/cindy-app/cindy.apk && rm /tmp/cindy.apk && ls -l /var/www/cindy-app/cindy.apk'

echo "已发布：https://$HOST/app/ （用户名 cindy，密码见服务器 Caddyfile 对应的那份，本机副本在 ~/.cindy-app-password）"
