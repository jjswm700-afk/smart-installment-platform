import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import type { DbAdapter } from '../db/client.js';

export interface ShopExportRow {
  shop_name: string;
  phone1: string;
  phone2: string | null;
  address: string;
  location_url: string | null;
}

export interface ImportedShopData {
  shopName: string;
  phone1: string;
  phone2: string | null;
  address: string;
  locationUrl: string | null;
}

export interface ExtractedCatalogBundle {
  productRows: unknown[][];
  shopRows: unknown[][];
  imageEntriesByName: Map<string, Buffer>;
  embeddedRowImages: Map<number, { buffer: Buffer; ext: string }>;
}

const IMAGE_EXT_SET = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

export function parseColorsInput(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((c) => String(c).trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed.map((c) => String(c).trim()).filter(Boolean);
      } catch {
        // Fallback to delimiter split
      }
    }
    return trimmed
      .split(/[،,|/]/)
      .map((c) => c.trim())
      .filter(Boolean);
  }
  return [];
}

export function buildRtlWorkbookBuffer(
  sheets: Array<{ name: string; rows: Array<Array<string | number>> }>,
): Buffer {
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };

  for (const sheet of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(sheet.rows);
    ws['!views'] = [{ rightToLeft: true }];
    const colCount = Math.max(1, ...sheet.rows.map((r) => r.length));
    const cols = [];
    for (let c = 0; c < colCount; c++) {
      let maxLen = 12;
      for (const row of sheet.rows) {
        const len = String(row[c] ?? '').length;
        if (len > maxLen) maxLen = len;
      }
      cols.push({ wch: Math.min(48, maxLen + 4) });
    }
    ws['!cols'] = cols;
    const safeName = sheet.name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet1';
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function buildShopsExcelBuffer(shops: ShopExportRow[]): Buffer {
  const rows: Array<Array<string | number>> = [
    ['اسم المحل', 'رقم الهاتف 1', 'رقم الهاتف 2', 'العنوان', 'الموقع'],
    ...shops.map((s) => [
      s.shop_name,
      s.phone1,
      s.phone2 || '',
      s.address,
      s.location_url || '',
    ]),
  ];
  return buildRtlWorkbookBuffer([{ name: 'المحلات', rows }]);
}

export function buildShopsTemplateBuffer(): Buffer {
  const rows: Array<Array<string | number>> = [
    ['اسم المحل', 'رقم الهاتف 1', 'رقم الهاتف 2', 'العنوان', 'الموقع'],
    [
      'معرض النخيل للأجهزة الكهربائية',
      '07701234567',
      '07801234567',
      'بغداد - الكرادة داخل - قرب ساحة كهرمانة',
      'https://maps.google.com/?q=33.3152,44.4361',
    ],
    [
      'مركز الرافدين للإلكترونيات',
      '07712223344',
      '',
      'البصرة - العشار - شارع الوطن',
      '30.5085,47.8260',
    ],
  ];
  return buildRtlWorkbookBuffer([{ name: 'المحلات', rows }]);
}

function resolveProductImageDiskPath(imageUrl: string, uploadDir: string, seedAssetsDir: string): string | null {
  if (!imageUrl) return null;
  const cleanUrl = imageUrl.split('?')[0].trim();
  const prefixes = ['/uploads/products/', '/api/uploads/products/'];
  const matchedPrefix = prefixes.find((p) => cleanUrl.startsWith(p));
  if (!matchedPrefix) return null;

  const fileName = path.basename(cleanUrl);
  if (!fileName || fileName === '.' || fileName === '..') return null;

  const uploadedPath = path.join(uploadDir, 'products', fileName);
  if (fs.existsSync(uploadedPath)) return uploadedPath;

  const seedPath = path.join(seedAssetsDir, 'products', fileName);
  if (fs.existsSync(seedPath)) return seedPath;

  return null;
}

export async function buildCatalogWithImagesZip(
  db: DbAdapter,
  uploadDir: string,
  seedAssetsDir: string,
): Promise<Buffer> {
  const [prodRes, shopsRes] = await Promise.all([
    db.query<{
      id: string;
      category_name: string;
      subcategory_name: string;
      title: string;
      purchase_price: number;
      sell_price: number;
      colors: string[];
      details: string | null;
      image_url: string;
      shop_name: string | null;
      shop_phone1: string | null;
    }>(
      `SELECT p.id, c.name AS category_name, s.name AS subcategory_name,
              p.title, p.purchase_price, p.sell_price, p.colors, p.details, p.image_url,
              sh.shop_name, sh.phone1 AS shop_phone1
       FROM products p
       JOIN categories c ON c.id = p.category_id
       JOIN subcategories s ON s.id = p.subcategory_id
       LEFT JOIN shops sh ON sh.id = p.shop_id
       WHERE COALESCE(p.is_deleted, FALSE) = FALSE
       ORDER BY p.created_at DESC, p.id ASC`,
    ),
    db.query<ShopExportRow>(
      'SELECT shop_name, phone1, phone2, address, location_url FROM shops ORDER BY created_at DESC, id DESC',
    ),
  ]);

  const zip = new JSZip();
  const imagesFolder = zip.folder('images')!;
  const addedImageFiles = new Set<string>();

  const productRows: Array<Array<string | number>> = [
    [
      'التصنيف الأول',
      'التصنيف الثاني',
      'اسم المادة',
      'سعر الشراء',
      'سعر البيع',
      'الألوان المتوفرة',
      'التفاصيل',
      'اسم المحل',
      'ملف الصورة',
      'رابط الصورة',
    ],
  ];

  for (const p of prodRes.rows) {
    const diskPath = resolveProductImageDiskPath(p.image_url, uploadDir, seedAssetsDir);
    let zipImageName = '';
    if (diskPath) {
      const base = path.basename(diskPath);
      zipImageName = base;
      if (!addedImageFiles.has(base)) {
        imagesFolder.file(base, fs.readFileSync(diskPath));
        addedImageFiles.add(base);
      }
    }

    const colorsStr = Array.isArray(p.colors) ? p.colors.join('، ') : '';
    productRows.push([
      p.category_name,
      p.subcategory_name,
      p.title,
      Number(p.purchase_price),
      Number(p.sell_price),
      colorsStr,
      p.details || '',
      p.shop_name || '',
      zipImageName ? `images/${zipImageName}` : '',
      p.image_url,
    ]);
  }

  const shopRows: Array<Array<string | number>> = [
    ['اسم المحل', 'رقم الهاتف 1', 'رقم الهاتف 2', 'العنوان', 'الموقع'],
    ...shopsRes.rows.map((s) => [s.shop_name, s.phone1, s.phone2 || '', s.address, s.location_url || '']),
  ];

  const xlsxBuf = buildRtlWorkbookBuffer([
    { name: 'المواد', rows: productRows },
    { name: 'المحلات', rows: shopRows },
  ]);

  zip.file('catalog.xlsx', xlsxBuf);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

async function extractEmbeddedXlsxRowImages(xlsxBuf: Buffer): Promise<Map<number, { buffer: Buffer; ext: string }>> {
  const rowImages = new Map<number, { buffer: Buffer; ext: string }>();
  try {
    const xlsxZip = await JSZip.loadAsync(xlsxBuf);
    const relsFile = Object.keys(xlsxZip.files).find((k) => /^xl\/drawings\/_rels\/drawing\d+\.xml\.rels$/i.test(k));
    const drawingFile = Object.keys(xlsxZip.files).find((k) => /^xl\/drawings\/drawing\d+\.xml$/i.test(k));
    if (!relsFile || !drawingFile) return rowImages;

    const relsXml = await xlsxZip.files[relsFile].async('text');
    const drawingXml = await xlsxZip.files[drawingFile].async('text');

    const ridToTarget = new Map<string, string>();
    const relMatches = relsXml.matchAll(/<Relationship\b[^>]*>/gi);
    for (const m of relMatches) {
      const tag = m[0];
      const idMatch = /Id="([^"]+)"/i.exec(tag);
      const targetMatch = /Target="([^"]+)"/i.exec(tag);
      if (idMatch && targetMatch) {
        const cleanTarget = targetMatch[1].replace(/^\.\.\//, 'xl/').replace(/^\//, '');
        ridToTarget.set(idMatch[1], cleanTarget);
      }
    }

    const anchorRegex = /<xdr:(?:twoCellAnchor|oneCellAnchor)\b[\s\S]*?<\/xdr:(?:twoCellAnchor|oneCellAnchor)>/gi;
    for (const match of drawingXml.matchAll(anchorRegex)) {
      const block = match[0];
      const rowMatch = /<xdr:from>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>/i.exec(block);
      const embedMatch = /r:embed="([^"]+)"/i.exec(block);
      if (!rowMatch || !embedMatch) continue;
      const zeroBasedRow = Number(rowMatch[1]);
      const mediaPath = ridToTarget.get(embedMatch[1]);
      if (!mediaPath || !xlsxZip.files[mediaPath]) continue;
      const ext = path.extname(mediaPath).toLowerCase() || '.png';
      if (!IMAGE_EXT_SET.has(ext)) continue;
      const buf = await xlsxZip.files[mediaPath].async('nodebuffer');
      rowImages.set(zeroBasedRow, { buffer: buf, ext });
    }
  } catch {
    // Non-drawing xlsx: gracefully skip
  }
  return rowImages;
}

export async function parseCatalogWithImagesUpload(
  fileBuffer: Buffer,
  originalName: string,
): Promise<ExtractedCatalogBundle> {
  const ext = path.extname(originalName || '').toLowerCase();
  const isZipUpload = ext === '.zip' || (fileBuffer.length >= 4 && fileBuffer[0] === 0x50 && fileBuffer[1] === 0x4b && ext !== '.xlsx');

  const imageEntriesByName = new Map<string, Buffer>();
  let xlsxBuffer: Buffer | null = null;

  if (isZipUpload) {
    const zip = await JSZip.loadAsync(fileBuffer);
    const entryNames = Object.keys(zip.files).filter((name) => !zip.files[name].dir);

    for (const name of entryNames) {
      const entryExt = path.extname(name).toLowerCase();
      if (!xlsxBuffer && (entryExt === '.xlsx' || entryExt === '.xls' || entryExt === '.csv')) {
        xlsxBuffer = await zip.files[name].async('nodebuffer');
      } else if (IMAGE_EXT_SET.has(entryExt)) {
        const buf = await zip.files[name].async('nodebuffer');
        const normalizedRel = name.replace(/\\/g, '/').toLowerCase();
        const baseName = path.basename(normalizedRel).toLowerCase();
        imageEntriesByName.set(normalizedRel, buf);
        imageEntriesByName.set(baseName, buf);
      }
    }

    if (!xlsxBuffer) {
      throw Object.assign(new Error('ملف ZIP لا يحتوي على ملف Excel (.xlsx / .xls / .csv) للكتالوج'), { status: 400 });
    }
  } else {
    xlsxBuffer = fileBuffer;
  }

  const wb = XLSX.read(xlsxBuffer, { type: 'buffer' });
  const productSheetName =
    wb.SheetNames.find((n) => n.includes('المواد') || n.toLowerCase().includes('product') || n.includes('الكتالوج')) ||
    wb.SheetNames[0];

  if (!productSheetName) {
    throw Object.assign(new Error('ملف Excel فارغ'), { status: 400 });
  }

  const productRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[productSheetName], { header: 1, defval: '' });
  const shopSheetName = wb.SheetNames.find((n) => n !== productSheetName && (n.includes('المحلات') || n.toLowerCase().includes('shop')));
  const shopRows = shopSheetName
    ? XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[shopSheetName], { header: 1, defval: '' })
    : [];

  const embeddedRowImages =
    xlsxBuffer.length >= 4 && xlsxBuffer[0] === 0x50 && xlsxBuffer[1] === 0x4b
      ? await extractEmbeddedXlsxRowImages(xlsxBuffer)
      : new Map<number, { buffer: Buffer; ext: string }>();

  return {
    productRows,
    shopRows,
    imageEntriesByName,
    embeddedRowImages,
  };
}

export function saveExtractedImageBuffer(uploadDir: string, buf: Buffer, extInput: string): string {
  const safeExt = IMAGE_EXT_SET.has(extInput.toLowerCase()) ? extInput.toLowerCase() : '.jpg';
  const dir = path.join(uploadDir, 'products');
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${safeExt}`;
  fs.writeFileSync(path.join(dir, fileName), buf);
  return `/uploads/products/${fileName}`;
}
