#!/usr/bin/env bash
set -euo pipefail

echo "============================================================"
echo "  منصة التقسيط الذكية - سكريبت النشر التلقائي على السيرفر"
echo "============================================================"

# 1. Install Docker & Docker Compose plugin if missing (Ubuntu / Debian)
if ! command -v docker >/dev/null 2>&1; then
  echo "[1/5] جاري تثبيت Docker..."
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker || true
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "[1/5] جاري تثبيت Docker Compose Plugin..."
  apt-get update -y && apt-get install -y docker-compose-plugin
fi

# 2. Prepare .env with strong random secrets if not present
if [ ! -f .env ]; then
  echo "[2/5] إنشاء ملف .env بإعدادات حماية عشوائية قوية..."
  cp .env.example .env
  PG_PASS=$(openssl rand -hex 18)
  JWT_KEY=$(openssl rand -hex 32)
  SERVER_IP=$(curl -fsSL https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')

  sed -i "s|ChangeMe_Strong_Pg_Pass_2026!|${PG_PASS}|g" .env
  sed -i "s|ChangeMe_Super_Secret_Random_JWT_Key_64_Chars_Minimum_2026|${JWT_KEY}|g" .env
  sed -i "s|http://localhost:3080|http://${SERVER_IP}:3080|g" .env
else
  echo "[2/5] استخدام ملف .env الموجود مسبقاً..."
fi

# 3. Open firewall port if UFW is active
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  echo "[3/5] فتح المنفذ 3080 في جدار الحماية..."
  ufw allow 3080/tcp || true
fi

# 4. Build and start isolated containers
echo "[4/5] بناء وتشغيل الحاويات الثلاث (PostgreSQL + API + Web)..."
docker compose up -d --build

# 5. Wait for API healthcheck
echo "[5/5] التحقق من جاهزية الخادم وقاعدة البيانات..."
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:3080/api/health >/dev/null 2>&1; then
    echo "============================================================"
    echo "  تم النشر بنجاح! المنصة تعمل الآن على:"
    grep '^CORS_ORIGIN=' .env | cut -d'=' -f2
    echo "============================================================"
    exit 0
  fi
  sleep 2
done

echo "تحذير: الخادم لا يزال قيد الإقلاع. تحقق عبر: docker compose logs -f"
