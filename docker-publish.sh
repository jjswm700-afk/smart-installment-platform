#!/usr/bin/env bash
set -euo pipefail

# نشر صور Docker إلى حسابك في Docker Hub:
# مثال الاستخدام:
#   DOCKER_USER=your_dockerhub_username ./docker-publish.sh

DOCKER_USER="${DOCKER_USER:-}"
TAG="${TAG:-latest}"

if [ -z "$DOCKER_USER" ]; then
  echo "يرجى تحديد اسم المستخدم في Docker Hub، مثال:"
  echo "DOCKER_USER=myuser ./docker-publish.sh"
  exit 1
fi

echo "[1/3] بناء صورة الخادم الخلفي API..."
docker build -t "${DOCKER_USER}/smart-installment-api:${TAG}" ./backend

echo "[2/3] بناء صورة الواجهة الأمامية Web..."
docker build -t "${DOCKER_USER}/smart-installment-web:${TAG}" -f ./frontend/Dockerfile .

echo "[3/3] رفع الصور إلى Docker Hub..."
docker push "${DOCKER_USER}/smart-installment-api:${TAG}"
docker push "${DOCKER_USER}/smart-installment-web:${TAG}"

echo "تم الرفع بنجاح إلى Docker Hub!"
