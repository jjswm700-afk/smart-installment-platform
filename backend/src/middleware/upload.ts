import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { env } from '../config/env.js';

export function ensureUploadDirs(baseDir = env.uploadDir): { productsDir: string; receiptsDir: string } {
  const productsDir = path.join(baseDir, 'products');
  const receiptsDir = path.join(baseDir, 'receipts');
  fs.mkdirSync(productsDir, { recursive: true });
  fs.mkdirSync(receiptsDir, { recursive: true });
  return { productsDir, receiptsDir };
}

const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function makeStorage(subFolder: 'products' | 'receipts', baseDir = env.uploadDir) {
  return multer.diskStorage({
    destination(_req, _file, cb) {
      const target = path.join(baseDir, subFolder);
      fs.mkdirSync(target, { recursive: true });
      cb(null, target);
    },
    filename(_req, file, cb) {
      const extByMime: Record<string, string> = {
        'image/jpeg': '.jpg',
        'image/jpg': '.jpg',
        'image/png': '.png',
        'image/webp': '.webp',
        'image/gif': '.gif',
      };
      const ext = extByMime[file.mimetype] || path.extname(file.originalname || '').toLowerCase() || '.jpg';
      const safeName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
      cb(null, safeName);
    },
  });
}

function imageFileFilter(_req: Express.Request, file: Express.Multer.File, cb: multer.FileFilterCallback) {
  if (!ALLOWED_IMAGE_MIME.has(file.mimetype.toLowerCase())) {
    cb(new Error('يسمح برفع ملفات الصور فقط (JPG, PNG, WebP, GIF)'));
    return;
  }
  cb(null, true);
}

export function createUploaders(baseDir = env.uploadDir) {
  const limits = { fileSize: env.maxUploadMb * 1024 * 1024 };
  return {
    productImage: multer({
      storage: makeStorage('products', baseDir),
      fileFilter: imageFileFilter,
      limits,
    }),
    receiptImage: multer({
      storage: makeStorage('receipts', baseDir),
      fileFilter: imageFileFilter,
      limits,
    }),
    excelFile: multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: 15 * 1024 * 1024 },
    }),
    bundleFile: multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: 100 * 1024 * 1024 },
    }),
  };
}
