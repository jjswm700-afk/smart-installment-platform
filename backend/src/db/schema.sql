-- PostgreSQL Schema for Smart Installment Platform (منصة التقسيط الذكية)

-- 1. جدول إعدادات النظام
CREATE TABLE IF NOT EXISTS system_settings (
  id INT PRIMARY KEY DEFAULT 1,
  card_length INT NOT NULL DEFAULT 12,
  default_profit_percent DECIMAL(5,2) NOT NULL DEFAULT 10.00,
  supervisor_whatsapp VARCHAR(30) NOT NULL
);

-- 2. جدول المستخدمين وحاملي البطاقات
CREATE TABLE IF NOT EXISTS users (
  user_id VARCHAR(30) PRIMARY KEY,
  card_number VARCHAR(30) UNIQUE NOT NULL,
  full_name VARCHAR(150) NULL,
  phone VARCHAR(30) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. جدول التصنيفات الرئيسية والفرعية
CREATE TABLE IF NOT EXISTS categories (
  id VARCHAR(40) PRIMARY KEY,
  name VARCHAR(120) NOT NULL
);

CREATE TABLE IF NOT EXISTS subcategories (
  id VARCHAR(40) PRIMARY KEY,
  category_id VARCHAR(40) REFERENCES categories(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL
);

-- 3b. جدول المحلات المورّدة المنفصل (يدار من مسؤول المشتريات)
CREATE TABLE IF NOT EXISTS shops (
  id VARCHAR(30) PRIMARY KEY,
  shop_name VARCHAR(200) NOT NULL,
  phone1 VARCHAR(30) NOT NULL,
  phone2 VARCHAR(30) NULL,
  address TEXT NOT NULL,
  location_url TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. جدول المنتجات والكتالوج
CREATE TABLE IF NOT EXISTS products (
  id VARCHAR(40) PRIMARY KEY,
  category_id VARCHAR(40) REFERENCES categories(id),
  subcategory_id VARCHAR(40) REFERENCES subcategories(id),
  shop_id VARCHAR(30) NULL REFERENCES shops(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  purchase_price BIGINT NOT NULL,
  sell_price BIGINT NOT NULL,
  colors JSONB NOT NULL,
  details TEXT,
  image_url TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 5. جدول طلبات الشراء
CREATE TABLE IF NOT EXISTS orders (
  id VARCHAR(40) PRIMARY KEY,
  user_id VARCHAR(30) REFERENCES users(user_id),
  status VARCHAR(30) NOT NULL CHECK (status IN ('جديد', 'قيد الإجراء', 'تم التجهيز')),
  review_datetime VARCHAR(40) NULL,
  final_total BIGINT NOT NULL,
  note TEXT,
  approved_by VARCHAR(80) NULL,
  approved_at TIMESTAMP NULL,
  procurement_status VARCHAR(40) NULL,
  procurement_note TEXT NULL,
  procurement_updated_by VARCHAR(80) NULL,
  procurement_updated_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id VARCHAR(40) REFERENCES orders(id) ON DELETE CASCADE,
  product_id VARCHAR(40) REFERENCES products(id) ON DELETE SET NULL,
  title VARCHAR(255) NOT NULL,
  color VARCHAR(60) NOT NULL,
  qty INT NOT NULL,
  purchase_price BIGINT NOT NULL,
  unit_price BIGINT NOT NULL
);

-- 6. جدول تغذية رأس مال المحفظة الكلية
CREATE TABLE IF NOT EXISTS wallet_funding (
  id VARCHAR(40) PRIMARY KEY,
  amount BIGINT NOT NULL,
  funding_date DATE NOT NULL,
  note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 7. جدول دفعات الأقساط (مع صورة الوصل الإجبارية)
CREATE TABLE IF NOT EXISTS payments (
  id VARCHAR(40) PRIMARY KEY,
  user_id VARCHAR(30) REFERENCES users(user_id),
  amount BIGINT NOT NULL,
  payment_date DATE NOT NULL,
  method VARCHAR(80) NOT NULL,
  receipt_image_url TEXT NOT NULL,
  note TEXT,
  plan_seq BIGINT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 7b. جدول خطط وجدولة الأقساط الشهرية لكل مشتري (10% على 10 أشهر افتراضياً مع قابلية التعديل)
CREATE TABLE IF NOT EXISTS installment_plans (
  user_id VARCHAR(30) PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  plan_seq BIGINT NOT NULL DEFAULT 1,
  months_count INT NOT NULL DEFAULT 10,
  monthly_percent DECIMAL(5,2) NOT NULL DEFAULT 10.00,
  custom_monthly_amount BIGINT NULL,
  scheduled_total BIGINT NOT NULL DEFAULT 0,
  paid_at_schedule_start BIGINT NOT NULL DEFAULT 0,
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  first_due_date DATE NOT NULL DEFAULT CURRENT_DATE,
  note TEXT NULL,
  updated_by VARCHAR(80) NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 8. جدول طلبات المواد غير الموجودة
CREATE TABLE IF NOT EXISTS missing_item_requests (
  id VARCHAR(40) PRIMARY KEY,
  user_id VARCHAR(30) REFERENCES users(user_id),
  item_name VARCHAR(255) NOT NULL,
  qty INT NOT NULL DEFAULT 1,
  specs TEXT NOT NULL,
  status VARCHAR(60) NOT NULL DEFAULT 'بانتظار مسؤول المشتريات',
  provided_product_id VARCHAR(40) NULL,
  provided_price BIGINT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 9. جدول الإشعارات
CREATE TABLE IF NOT EXISTS notifications (
  id VARCHAR(40) PRIMARY KEY,
  user_id VARCHAR(30) REFERENCES users(user_id),
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  sent_via_whatsapp BOOLEAN DEFAULT TRUE,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 10. جدول حسابات الموظفين والإدارة (RBAC)
CREATE TABLE IF NOT EXISTS staff_accounts (
  id VARCHAR(40) PRIMARY KEY,
  username VARCHAR(80) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  role VARCHAR(30) NOT NULL CHECK (role IN ('SUPPLIER', 'ACCOUNTANT', 'PROCUREMENT', 'SUPER_ADMIN')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 11. جدول الألوان المعتمدة في النظام
CREATE TABLE IF NOT EXISTS system_colors (
  name VARCHAR(60) PRIMARY KEY,
  hex_code VARCHAR(20) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 12. جدول سجل التدقيق الشامل لجميع المعاملات والإجراءات
CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(40) PRIMARY KEY,
  actor_id VARCHAR(40) NULL,
  actor_username VARCHAR(80) NULL,
  actor_name VARCHAR(150) NULL,
  actor_role VARCHAR(30) NOT NULL,
  action_type VARCHAR(60) NOT NULL,
  action_label VARCHAR(160) NOT NULL,
  entity_type VARCHAR(40) NOT NULL,
  entity_id VARCHAR(60) NULL,
  target_user_id VARCHAR(40) NULL,
  amount BIGINT NULL,
  details TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE products ADD COLUMN IF NOT EXISTS shop_id VARCHAR(30) NULL REFERENCES shops(id) ON DELETE CASCADE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS plan_seq BIGINT NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS approved_by VARCHAR(80) NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS procurement_status VARCHAR(40) NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS procurement_note TEXT NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS procurement_updated_by VARCHAR(80) NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS procurement_updated_at TIMESTAMP NULL;

-- فهارس الأداء العالي لتعدد المستخدمين
CREATE INDEX IF NOT EXISTS idx_products_cat_sub ON products(category_id, subcategory_id, is_active, is_deleted);
CREATE INDEX IF NOT EXISTS idx_products_shop ON products(shop_id);
CREATE INDEX IF NOT EXISTS idx_orders_user_status ON orders(user_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_procurement_status ON orders(status, procurement_status);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_missing_requests_user ON missing_item_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_username, actor_role, created_at DESC);
