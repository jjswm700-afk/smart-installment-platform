import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import bcrypt from 'bcryptjs';
import type { DbAdapter } from './client.js';
import { env } from '../config/env.js';

interface CatalogSeedFile {
  categories: Array<{ id: string; name: string }>;
  subcategories: Array<{ id: string; category_id: string; name: string }>;
  products: Array<{
    id: string;
    category_id: string;
    subcategory_id: string;
    title: string;
    purchase_price: number;
    sell_price: number;
    colors: string[];
    details: string;
    image_url: string;
  }>;
}

const DEFAULT_COLORS: Array<[string, string]> = [
  ['أبيض', '#f8fafc'],
  ['أسود', '#0f172a'],
  ['فضي', '#cbd5e1'],
  ['رمادي', '#64748b'],
  ['بيج', '#e7dec8'],
  ['بني', '#78350f'],
  ['ذهبي', '#f59e0b'],
  ['أزرق', '#1d4ed8'],
  ['أحمر', '#dc2626'],
  ['أخضر', '#059669'],
  ['أصفر', '#eab308'],
];

// Minimal valid 120x120 solid PNG generator for seed sample receipt image (no native dependencies needed)
function createSampleReceiptPng(): Buffer {
  const width = 320;
  const height = 200;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      const isBorder = x < 8 || x >= width - 8 || y < 8 || y >= height - 8;
      const isHeader = y >= 12 && y <= 48 && x >= 12 && x < width - 12;
      const isLine = (y === 80 || y === 115 || y === 150) && x >= 24 && x < width - 24;
      if (isBorder || isHeader) {
        // Navy #102a43
        raw[px] = 16;
        raw[px + 1] = 42;
        raw[px + 2] = 67;
        raw[px + 3] = 255;
      } else if (isLine) {
        // Gold #f59e0b
        raw[px] = 245;
        raw[px + 1] = 158;
        raw[px + 2] = 11;
        raw[px + 3] = 255;
      } else {
        // Clean paper white
        raw[px] = 250;
        raw[px + 1] = 250;
        raw[px + 2] = 249;
        raw[px + 3] = 255;
      }
    }
  }

  function crc32(buf: Buffer): number {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) {
        c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
      }
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function chunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function copySeedAssets(uploadDir: string, seedAssetsDir: string): void {
  const srcProducts = path.join(seedAssetsDir, 'products');
  const dstProducts = path.join(uploadDir, 'products');
  const dstReceipts = path.join(uploadDir, 'receipts');
  fs.mkdirSync(dstProducts, { recursive: true });
  fs.mkdirSync(dstReceipts, { recursive: true });

  if (fs.existsSync(srcProducts)) {
    for (const file of fs.readdirSync(srcProducts)) {
      const dst = path.join(dstProducts, file);
      if (!fs.existsSync(dst)) {
        fs.copyFileSync(path.join(srcProducts, file), dst);
      }
    }
  }

  const seedReceiptPath = path.join(dstReceipts, 'seed-receipt-001.png');
  if (!fs.existsSync(seedReceiptPath)) {
    fs.writeFileSync(seedReceiptPath, createSampleReceiptPng());
  }
}

export async function seedDatabase(
  db: DbAdapter,
  options?: { uploadDir?: string; seedAssetsDir?: string; includeDemoActivity?: boolean },
): Promise<void> {
  const uploadDir = options?.uploadDir ?? env.uploadDir;
  const seedAssetsDir = options?.seedAssetsDir ?? env.seedAssetsDir;
  const includeDemoActivity = options?.includeDemoActivity ?? true;

  copySeedAssets(uploadDir, seedAssetsDir);

  const srcCatalogPath = path.join(env.backendRoot, 'src', 'data', 'catalog200.json');
  const distCatalogPath = path.join(env.backendRoot, 'dist', 'data', 'catalog200.json');
  const catalogPath = fs.existsSync(srcCatalogPath) ? srcCatalogPath : distCatalogPath;
  const catalogData: CatalogSeedFile = fs.existsSync(catalogPath)
    ? JSON.parse(fs.readFileSync(catalogPath, 'utf-8'))
    : { categories: [], subcategories: [], products: [] };

  await db.withTransaction(async (tx) => {
    // 1. System Settings
    await tx.query(
      `INSERT INTO system_settings (id, card_length, default_profit_percent, supervisor_whatsapp)
       VALUES (1, 12, 10.00, '+9647701234567')
       ON CONFLICT (id) DO NOTHING`,
    );

    // 2. System Colors
    for (const [name, hex] of DEFAULT_COLORS) {
      await tx.query(
        `INSERT INTO system_colors (name, hex_code) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING`,
        [name, hex],
      );
    }

    // 3. Staff Accounts (all 4 staff portals)
    const staffCountRes = await tx.query<{ cnt: number }>('SELECT COUNT(*)::int AS cnt FROM staff_accounts');
    if (Number(staffCountRes.rows[0]?.cnt ?? 0) === 0) {
      const staffSeeds = [
        ['STF-SUPPLIER', 'supplier', 'Supplier@2026', 'علي الربيعي (المجهز الإداري)', 'SUPPLIER'],
        ['STF-ACCOUNTANT', 'accountant', 'Accountant@2026', 'سارة الجبوري (المحاسب والمحفظة)', 'ACCOUNTANT'],
        ['STF-PROCUREMENT', 'procurement', 'Procurement@2026', 'مصطفى العبيدي (مسؤول المشتريات)', 'PROCUREMENT'],
        ['STF-ADMIN', 'admin', 'Admin@2026', 'كرار الشمري (مشرف النظام العام)', 'SUPER_ADMIN'],
      ] as const;

      for (const [id, username, rawPass, fullName, role] of staffSeeds) {
        const hash = await bcrypt.hash(rawPass, 10);
        await tx.query(
          `INSERT INTO staff_accounts (id, username, password_hash, full_name, role, is_active)
           VALUES ($1, $2, $3, $4, $5, TRUE)
           ON CONFLICT (username) DO NOTHING`,
          [id, username, hash, fullName, role],
        );
      }
    }

    // 4. Categories, Subcategories, and 200+ Catalog Products
    const prodCountRes = await tx.query<{ cnt: number }>('SELECT COUNT(*)::int AS cnt FROM products');
    if (Number(prodCountRes.rows[0]?.cnt ?? 0) === 0 && catalogData.products.length > 0) {
      for (const cat of catalogData.categories) {
        await tx.query('INSERT INTO categories (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING', [
          cat.id,
          cat.name,
        ]);
      }
      for (const sub of catalogData.subcategories) {
        await tx.query(
          'INSERT INTO subcategories (id, category_id, name) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING',
          [sub.id, sub.category_id, sub.name],
        );
      }
      for (const p of catalogData.products) {
        await tx.query(
          `INSERT INTO products (id, category_id, subcategory_id, title, purchase_price, sell_price, colors, details, image_url, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, TRUE)
           ON CONFLICT (id) DO NOTHING`,
          [
            p.id,
            p.category_id,
            p.subcategory_id,
            p.title,
            p.purchase_price,
            p.sell_price,
            JSON.stringify(p.colors),
            p.details,
            p.image_url,
          ],
        );
      }
    }

    // 5. Initial Demo Cardholders & Sample Transactions
    const usersCountRes = await tx.query<{ cnt: number }>('SELECT COUNT(*)::int AS cnt FROM users');
    if (includeDemoActivity && Number(usersCountRes.rows[0]?.cnt ?? 0) === 0) {
      await tx.query(
        `INSERT INTO users (user_id, card_number, full_name, phone, is_active) VALUES
         ('USR-1001', '100000001001', 'حسين كريم الموسوي', '07701112233', TRUE),
         ('USR-1002', '100000001002', 'زينب علاء الدليمي', '07804445566', TRUE),
         ('USR-1003', '100000001003', NULL, NULL, TRUE)`,
      );

      await tx.query(
        `INSERT INTO wallet_funding (id, amount, funding_date, note)
         VALUES ('FND-SEED-001', 100000000, '2026-11-01', 'رأس المال الافتتاحي لمحفظة الأقساط')`,
      );

      const firstProd = catalogData.products[0];
      const secondProd = catalogData.products[20] || catalogData.products[1];
      if (firstProd && secondProd) {
        const approvedTotal = firstProd.sell_price + secondProd.sell_price;
        await tx.query(
          `INSERT INTO orders (id, user_id, status, review_datetime, final_total, note) VALUES
           ('ORD-SEED-001', 'USR-1001', 'تم التجهيز', '2026-11-10T10:00', $1, 'تسليم في فرع الكرادة'),
           ('ORD-SEED-002', 'USR-1002', 'قيد الإجراء', '2026-12-05T11:30', $2, 'مراجعة تدقيق البطاقة'),
           ('ORD-SEED-003', 'USR-1001', 'جديد', NULL, $3, 'طلب جديد بانتظار المجهز')`,
          [approvedTotal, secondProd.sell_price, firstProd.sell_price],
        );

        await tx.query(
          `INSERT INTO order_items (order_id, product_id, title, color, qty, purchase_price, unit_price) VALUES
           ('ORD-SEED-001', $1, $2, $3, 1, $4, $5),
           ('ORD-SEED-001', $6, $7, $8, 1, $9, $10),
           ('ORD-SEED-002', $6, $7, $8, 1, $9, $10),
           ('ORD-SEED-003', $1, $2, $3, 1, $4, $5)`,
          [
            firstProd.id,
            firstProd.title,
            firstProd.colors[0] || 'أبيض',
            firstProd.purchase_price,
            firstProd.sell_price,
            secondProd.id,
            secondProd.title,
            secondProd.colors[0] || 'فضي',
            secondProd.purchase_price,
            secondProd.sell_price,
          ],
        );

        await tx.query(
          `INSERT INTO payments (id, user_id, amount, payment_date, method, receipt_image_url, note)
           VALUES ('PAY-SEED-001', 'USR-1001', 350000, '2026-11-20', 'دفع مباشر (نقداً)', '/uploads/receipts/seed-receipt-001.png', 'الدفعة الأولى من القسط')`,
        );

        await tx.query(
          `INSERT INTO missing_item_requests (id, user_id, item_name, qty, specs, status)
           VALUES ('REQ-SEED-001', 'USR-1002', 'منظومة تنقية مياه RO 7 مراحل تايوانية', 1, 'خزان ستانلس 12 لتر مع حنفية كروم ومضخة صامتة', 'بانتظار مسؤول المشتريات')`,
        );

        await tx.query(
          `INSERT INTO notifications (id, user_id, title, message, sent_via_whatsapp, is_read) VALUES
           ('NTF-SEED-001', 'USR-1001', 'تم اعتماد وتجهيز الطلب ORD-SEED-001', 'تم اعتماد طلبك وترحيله إلى محفظة الأقساط بنجاح.', TRUE, FALSE),
           ('NTF-SEED-002', 'USR-1002', 'تحديد موعد مراجعة للطلب ORD-SEED-002', 'موعد المراجعة المحدد: 2026-12-05 الساعة 11:30.', TRUE, FALSE)`,
        );
      }
    }
  });
}
