import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createDbAdapter, type DbAdapter } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedDatabase } from '../src/db/seed.js';

function createDummyPngBuffer(): Buffer {
  // Valid 1x1 PNG header+IHDR+IDAT+IEND
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
}

function binaryParser(res: NodeJS.ReadableStream, callback: (err: Error | null, data?: Buffer) => void): void {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
  res.on('error', (err: Error) => callback(err));
}

describe('Smart Installment Platform — Full-Stack API, RBAC, ACID & Business Logic', () => {
  let db: DbAdapter;
  let app: ReturnType<typeof createApp>;
  let tmpUploadDir: string;

  let customer1Token = '';
  let supplierToken = '';
  let accountantToken = '';
  let procurementToken = '';
  let adminToken = '';

  beforeAll(async () => {
    tmpUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sip-test-uploads-'));
    db = await createDbAdapter({ driver: 'pglite', pgliteDataDir: 'memory://' });
    await runMigrations(db);
    await seedDatabase(db, { uploadDir: tmpUploadDir, includeDemoActivity: true });
    app = createApp(db, { uploadDir: tmpUploadDir });

    const [supRes, accRes, procRes, admRes, custRes] = await Promise.all([
      request(app).post('/api/auth/staff-login').send({ username: 'supplier', password: 'Supplier@2026' }),
      request(app).post('/api/auth/staff-login').send({ username: 'accountant', password: 'Accountant@2026' }),
      request(app).post('/api/auth/staff-login').send({ username: 'procurement', password: 'Procurement@2026' }),
      request(app).post('/api/auth/staff-login').send({ username: 'admin', password: 'Admin@2026' }),
      request(app).post('/api/auth/customer-login').send({ cardNumber: '100000001001' }),
    ]);

    supplierToken = supRes.body.token;
    accountantToken = accRes.body.token;
    procurementToken = procRes.body.token;
    adminToken = admRes.body.token;
    customer1Token = custRes.body.token;
  });

  afterAll(async () => {
    await db.close();
    fs.rmSync(tmpUploadDir, { recursive: true, force: true });
  });

  it('enforces RBAC across all 5 portals and protects receipt images by owner/role', async () => {
    expect(customer1Token).toBeTruthy();
    expect(supplierToken).toBeTruthy();
    expect(accountantToken).toBeTruthy();
    expect(procurementToken).toBeTruthy();
    expect(adminToken).toBeTruthy();

    // Customer cannot access staff portals
    const forbidSupplier = await request(app)
      .get('/api/supplier/orders')
      .set('Authorization', `Bearer ${customer1Token}`);
    expect(forbidSupplier.status).toBe(403);

    const forbidAccountant = await request(app)
      .get('/api/accountant/dashboard')
      .set('Authorization', `Bearer ${customer1Token}`);
    expect(forbidAccountant.status).toBe(403);

    const forbidProcurement = await request(app)
      .get('/api/procurement/dashboard')
      .set('Authorization', `Bearer ${customer1Token}`);
    expect(forbidProcurement.status).toBe(403);

    const forbidAdmin = await request(app)
      .get('/api/admin/dashboard')
      .set('Authorization', `Bearer ${customer1Token}`);
    expect(forbidAdmin.status).toBe(403);

    // Unauthenticated user cannot view payment receipts
    const unauthReceipt = await request(app).get('/uploads/receipts/seed-receipt-001.png');
    expect(unauthReceipt.status).toBe(401);

    // USR-1002 cannot view USR-1001's receipt
    const cust2Login = await request(app).post('/api/auth/customer-login').send({ cardNumber: '100000001002' });
    const cust2Forbidden = await request(app)
      .get('/uploads/receipts/seed-receipt-001.png')
      .set('Authorization', `Bearer ${cust2Login.body.token}`);
    expect(cust2Forbidden.status).toBe(403);

    // Owning customer USR-1001 and Accountant CAN view the receipt
    const cust1Allowed = await request(app)
      .get('/uploads/receipts/seed-receipt-001.png')
      .set('Authorization', `Bearer ${customer1Token}`);
    expect(cust1Allowed.status).toBe(200);

    const accAllowed = await request(app)
      .get('/uploads/receipts/seed-receipt-001.png')
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(accAllowed.status).toBe(200);
  });

  it('validates card length on customer login and admin card issuance (no name field)', async () => {
    // Reject invalid card length on login
    const badLogin = await request(app).post('/api/auth/customer-login').send({ cardNumber: '12345' });
    expect(badLogin.status).toBe(400);

    // Admin issues a card with cardNumber mandatory and optional phone ONLY (full_name must be null)
    const issueRes = await request(app)
      .post('/api/admin/cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cardNumber: '990000009901', phone: '07719998877', fullName: 'ShouldBeIgnored' });
    expect(issueRes.status).toBe(201);
    expect(issueRes.body.card.full_name).toBeNull();
    expect(issueRes.body.card.user_id).toMatch(/^USR-\d+$/);

    // New customer logs in and updates their own fullName and phone
    const newCustLogin = await request(app)
      .post('/api/auth/customer-login')
      .send({ cardNumber: '990000009901' });
    expect(newCustLogin.status).toBe(200);
    const newToken = newCustLogin.body.token;

    const profRes = await request(app)
      .put('/api/customer/profile')
      .set('Authorization', `Bearer ${newToken}`)
      .send({ fullName: 'أحمد قاسم البصري', phone: '07719998877' });
    expect(profRes.status).toBe(200);
    expect(profRes.body.user.full_name).toBe('أحمد قاسم البصري');

    // Admin deactivates card -> login rejected
    await request(app)
      .patch(`/api/admin/cards/${issueRes.body.card.user_id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    const blockedLogin = await request(app)
      .post('/api/auth/customer-login')
      .send({ cardNumber: '990000009901' });
    expect(blockedLogin.status).toBe(403);
  });

  it('executes full order -> review -> ACID approval -> accountant KPIs -> mandatory receipt payment flow', async () => {
    // Capture baseline Accountant KPIs
    const accBefore = await request(app)
      .get('/api/accountant/dashboard')
      .set('Authorization', `Bearer ${accountantToken}`);
    const beforeKpis = accBefore.body.kpis;

    // Customer fetches full catalog (no truncation, >= 200 unique imaged items)
    const catalogRes = await request(app)
      .get('/api/customer/catalog')
      .set('Authorization', `Bearer ${customer1Token}`);
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.body.products.length).toBeGreaterThanOrEqual(200);
    const uniqueImageUrls = new Set(catalogRes.body.products.map((p: { image_url: string }) => p.image_url));
    expect(uniqueImageUrls.size).toBe(catalogRes.body.products.length);

    const p1 = catalogRes.body.products[0];
    const p2 = catalogRes.body.products[1] || catalogRes.body.products[0];
    const expectedNoTaxTotal = p1.sell_price * 2 + p2.sell_price;

    // Customer places multi-item order (no taxes added)
    const orderRes = await request(app)
      .post('/api/customer/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        items: [
          { productId: p1.id, color: p1.colors[0], qty: 2 },
          { productId: p2.id, color: p2.colors[0], qty: 1 },
        ],
        note: 'اختبار الطلب المتعدد',
      });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.order.final_total).toBe(expectedNoTaxTotal);
    const orderId = orderRes.body.order.id;

    // Before approval: Accountant totalPurchaseSpent MUST NOT change
    const accWhilePending = await request(app)
      .get('/api/accountant/dashboard')
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(accWhilePending.body.kpis.totalPurchaseSpent).toBe(beforeKpis.totalPurchaseSpent);

    // Supplier moves order to قيد الإجراء with review_datetime
    const reviewRes = await request(app)
      .patch(`/api/supplier/orders/${orderId}/review`)
      .set('Authorization', `Bearer ${supplierToken}`)
      .send({ reviewDatetime: '2026-12-10T14:00' });
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.order.status).toBe('قيد الإجراء');

    // Supplier edits final_total slightly before approval
    const adjustedTotal = expectedNoTaxTotal + 10000;
    const totalEditRes = await request(app)
      .patch(`/api/supplier/orders/${orderId}/total`)
      .set('Authorization', `Bearer ${supplierToken}`)
      .send({ finalTotal: adjustedTotal });
    expect(totalEditRes.status).toBe(200);
    expect(totalEditRes.body.order.final_total).toBe(adjustedTotal);

    // Supplier approves order (تم التجهيز) inside ACID transaction
    const approveRes = await request(app)
      .post(`/api/supplier/orders/${orderId}/approve`)
      .set('Authorization', `Bearer ${supplierToken}`);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.order.status).toBe('تم التجهيز');

    // Double approval must fail cleanly with 409 Conflict
    const doubleApprove = await request(app)
      .post(`/api/supplier/orders/${orderId}/approve`)
      .set('Authorization', `Bearer ${supplierToken}`);
    expect(doubleApprove.status).toBe(409);

    // Fetch authoritative purchase prices from procurement dashboard to assert exact spent formula
    const procDash = await request(app)
      .get('/api/procurement/dashboard')
      .set('Authorization', `Bearer ${procurementToken}`);
    const prodMap = new Map<string, { purchase_price: number }>(
      procDash.body.products.map((pr: { id: string; purchase_price: number }) => [pr.id, pr]),
    );
    const addedPurchaseSpent =
      Number(prodMap.get(p1.id)?.purchase_price ?? 0) * 2 + Number(prodMap.get(p2.id)?.purchase_price ?? 0);

    // Accountant KPIs MUST now reflect purchase cost, receivables, availableCash, and profit
    const accAfterApprove = await request(app)
      .get('/api/accountant/dashboard')
      .set('Authorization', `Bearer ${accountantToken}`);
    const afterKpis = accAfterApprove.body.kpis;
    expect(afterKpis.totalPurchaseSpent).toBe(beforeKpis.totalPurchaseSpent + addedPurchaseSpent);
    expect(afterKpis.totalReceivables).toBe(beforeKpis.totalReceivables + adjustedTotal);
    expect(afterKpis.totalCurrentProfit).toBe(
      beforeKpis.totalCurrentProfit + (adjustedTotal - addedPurchaseSpent),
    );
    expect(afterKpis.availableCash).toBe(
      afterKpis.totalCapital - afterKpis.totalPurchaseSpent + afterKpis.totalCollected,
    );

    // Accountant payment WITHOUT receipt image MUST be rejected (400)
    const missingReceiptRes = await request(app)
      .post('/api/accountant/payments')
      .set('Authorization', `Bearer ${accountantToken}`)
      .field('userId', 'USR-1001')
      .field('amount', '200000')
      .field('paymentDate', '2026-12-02')
      .field('method', 'الدفع بواسطة كي كارد (Qi Card)');
    expect(missingReceiptRes.status).toBe(400);

    // Accountant payment WITH receipt image succeeds & updates KPIs + creates customer notification
    const validPaymentRes = await request(app)
      .post('/api/accountant/payments')
      .set('Authorization', `Bearer ${accountantToken}`)
      .field('userId', 'USR-1001')
      .field('amount', '200000')
      .field('paymentDate', '2026-12-02')
      .field('method', 'الدفع بواسطة كي كارد (Qi Card)')
      .field('note', 'دفعة اختبارية')
      .attach('receipt', createDummyPngBuffer(), { filename: 'receipt.png', contentType: 'image/png' });
    expect(validPaymentRes.status).toBe(201);
    expect(validPaymentRes.body.payment.receipt_image_url).toMatch(/^\/uploads\/receipts\//);

    // Verify customer wallet reflects payment
    const custWallet = await request(app)
      .get('/api/customer/wallet')
      .set('Authorization', `Bearer ${customer1Token}`);
    expect(custWallet.status).toBe(200);
    expect(custWallet.body.totalPaid).toBe(350000 + 200000);
  });

  it('routes missing-item requests directly to procurement (not supplier) and imports Excel templates', async () => {
    // Customer submits missing item request
    const missRes = await request(app)
      .post('/api/customer/missing-requests')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        itemName: 'منقي ماء مركزي للمطبخ',
        qty: 1,
        specs: 'لون أبيض 6 مراحل',
      });
    expect(missRes.status).toBe(201);
    const missId = missRes.body.request.id;

    // Procurement sees and fulfills missing item request
    const procDash = await request(app)
      .get('/api/procurement/dashboard')
      .set('Authorization', `Bearer ${procurementToken}`);
    const found = procDash.body.missingRequests.find((m: { id: string }) => m.id === missId);
    expect(found).toBeTruthy();

    const fulfillRes = await request(app)
      .post(`/api/procurement/missing-requests/${missId}/fulfill`)
      .set('Authorization', `Bearer ${procurementToken}`)
      .field('categoryId', 'CAT-HOME')
      .field('subcategoryId', 'SUB-COOKWARE')
      .field('title', 'منقي ماء مركزي للمطبخ 6 مراحل')
      .field('purchasePrice', '120000')
      .field('sellPrice', '140000')
      .field('colors', JSON.stringify(['أبيض']))
      .field('details', 'لون أبيض 6 مراحل أصلي');
    expect(fulfillRes.status).toBe(201);

    // Procurement downloads & imports Excel catalog
    const tplRes = await request(app)
      .get('/api/procurement/excel-template')
      .set('Authorization', `Bearer ${procurementToken}`);
    expect(tplRes.status).toBe(200);

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['التصنيف الأول', 'التصنيف الثاني', 'اسم المادة', 'سعر الشراء', 'سعر البيع', 'الألوان المتوفرة', 'التفاصيل'],
      ['الأجهزة الكهربائية', 'أجهزة تكييف', 'مبردة هواء اختبارية 90 لتر', 200000, 225000, 'أبيض، رمادي', 'مناسبة للصيف'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'الكتالوج');
    const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const impRes = await request(app)
      .post('/api/procurement/import-excel')
      .set('Authorization', `Bearer ${procurementToken}`)
      .attach('file', xlsxBuf, {
        filename: 'items.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(impRes.status).toBe(201);
    expect(impRes.body.importedCount).toBe(1);

    // Admin imports Excel card numbers
    const cardWb = XLSX.utils.book_new();
    const cardWs = XLSX.utils.aoa_to_sheet([
      ['رقم البطاقة', 'رقم الهاتف اختياري'],
      ['880000008801', '07708889900'],
      ['123', '0770'], // invalid length, should be skipped
    ]);
    XLSX.utils.book_append_sheet(cardWb, cardWs, 'البطاقات');
    const cardBuf = XLSX.write(cardWb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const cardImpRes = await request(app)
      .post('/api/admin/cards/import-excel')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', cardBuf, {
        filename: 'cards.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(cardImpRes.status).toBe(201);
    expect(cardImpRes.body.importedCount).toBe(1);
    expect(cardImpRes.body.skippedCount).toBe(1);

    // Procurement updates default profit margin and applies to all products
    const marginRes = await request(app)
      .put('/api/procurement/profit-margin')
      .set('Authorization', `Bearer ${procurementToken}`)
      .send({ defaultProfitPercent: 15, applyToAll: true });
    expect(marginRes.status).toBe(200);
    expect(marginRes.body.updatedProductsCount).toBeGreaterThanOrEqual(200);

    // Accountant funds capital and verifies KPI update
    const fundRes = await request(app)
      .post('/api/accountant/funding')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ amount: 5000000, fundingDate: '2026-12-02', note: 'تعزيز إضافي' });
    expect(fundRes.status).toBe(201);
    expect(fundRes.body.kpis.totalCapital).toBe(105000000);
  });

  it('allows SUPER_ADMIN to add and edit staff accounts while preventing self-lockout and enforcing RBAC', async () => {
    // Non-admin (supplier) cannot create staff accounts
    const forbidCreate = await request(app)
      .post('/api/admin/staff')
      .set('Authorization', `Bearer ${supplierToken}`)
      .send({
        username: 'unauth_staff',
        fullName: 'محاولة غير مصرحة',
        role: 'SUPPLIER',
        password: 'Password@123',
      });
    expect(forbidCreate.status).toBe(403);

    // SUPER_ADMIN creates a new staff account
    const createRes = await request(app)
      .post('/api/admin/staff')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'new_cashier',
        fullName: 'حيدر كاظم',
        role: 'ACCOUNTANT',
        password: 'Cashier@2026',
        isActive: true,
      });
    expect(createRes.status).toBe(201);
    const createdStaff = createRes.body.staff;
    expect(createdStaff.username).toBe('new_cashier');
    expect(createdStaff.full_name).toBe('حيدر كاظم');
    expect(createdStaff.role).toBe('ACCOUNTANT');
    expect(createdStaff.is_active).toBe(true);
    expect(createdStaff.password_hash).toBeUndefined();

    // Duplicate username (case-insensitive) returns 409
    const dupRes = await request(app)
      .post('/api/admin/staff')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'NEW_CASHIER',
        fullName: 'مكرر',
        role: 'SUPPLIER',
        password: 'Password@123',
      });
    expect(dupRes.status).toBe(409);

    // Newly created staff account can sign in
    const newStaffLogin = await request(app)
      .post('/api/auth/staff-login')
      .send({ username: 'new_cashier', password: 'Cashier@2026' });
    expect(newStaffLogin.status).toBe(200);
    expect(newStaffLogin.body.principal.role).toBe('ACCOUNTANT');

    // SUPER_ADMIN edits the staff member (name, username, role, password)
    const editRes = await request(app)
      .patch(`/api/admin/staff/${createdStaff.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'updated_proc_staff',
        fullName: 'حيدر كاظم المحدث',
        role: 'PROCUREMENT',
        newPassword: 'Updated@2026',
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.staff.username).toBe('updated_proc_staff');
    expect(editRes.body.staff.full_name).toBe('حيدر كاظم المحدث');
    expect(editRes.body.staff.role).toBe('PROCUREMENT');

    // Old password rejected, new username + new password succeeds with updated role
    const oldPassRes = await request(app)
      .post('/api/auth/staff-login')
      .send({ username: 'updated_proc_staff', password: 'Cashier@2026' });
    expect(oldPassRes.status).toBe(401);

    const updatedLoginRes = await request(app)
      .post('/api/auth/staff-login')
      .send({ username: 'updated_proc_staff', password: 'Updated@2026' });
    expect(updatedLoginRes.status).toBe(200);
    expect(updatedLoginRes.body.principal.role).toBe('PROCUREMENT');

    // Admin cannot disable or demote their own account
    const selfDisable = await request(app)
      .patch('/api/admin/staff/STF-ADMIN')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(selfDisable.status).toBe(400);

    const selfDemote = await request(app)
      .patch('/api/admin/staff/STF-ADMIN')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'SUPPLIER' });
    expect(selfDemote.status).toBe(400);

    // Admin can disable another staff account and block their login
    const disableOther = await request(app)
      .patch(`/api/admin/staff/${createdStaff.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(disableOther.status).toBe(200);
    expect(disableOther.body.staff.is_active).toBe(false);

    const disabledLogin = await request(app)
      .post('/api/auth/staff-login')
      .send({ username: 'updated_proc_staff', password: 'Updated@2026' });
    expect(disabledLogin.status).toBe(403);
  });

  it('soft-deletes catalog products, hides them from customers, and preserves historical orders', async () => {
    // Customer cannot delete products
    const forbidDelete = await request(app)
      .delete('/api/procurement/products/PRD-NONEXISTENT')
      .set('Authorization', `Bearer ${customer1Token}`);
    expect(forbidDelete.status).toBe(403);

    // Procurement creates a disposable test product
    const createProd = await request(app)
      .post('/api/procurement/products')
      .set('Authorization', `Bearer ${procurementToken}`)
      .field('categoryId', 'CAT-HOME')
      .field('subcategoryId', 'SUB-COOKWARE')
      .field('title', 'خلاط كهربائي للاختبار والحذف')
      .field('purchasePrice', '50000')
      .field('sellPrice', '60000')
      .field('colors', JSON.stringify(['أبيض']))
      .field('details', 'مادة مخصصة لاختبار الحذف الناعم')
      .field('imageUrl', '/uploads/products/prod-001.jpg');
    expect(createProd.status).toBe(201);
    const createdProductId = createProd.body.product.id as string;

    // Customer places an order using the product before deletion
    const orderBeforeDelete = await request(app)
      .post('/api/customer/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        items: [{ productId: createdProductId, color: 'أبيض', qty: 1 }],
        note: 'طلب قبل حذف المادة',
      });
    expect(orderBeforeDelete.status).toBe(201);
    const orderId = orderBeforeDelete.body.order.id as string;

    // Procurement soft-deletes the product
    const delRes = await request(app)
      .delete(`/api/procurement/products/${createdProductId}`)
      .set('Authorization', `Bearer ${procurementToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.ok).toBe(true);
    expect(delRes.body.deletedProduct.id).toBe(createdProductId);

    // Repeating delete or editing deleted product returns 404
    const delAgain = await request(app)
      .delete(`/api/procurement/products/${createdProductId}`)
      .set('Authorization', `Bearer ${procurementToken}`);
    expect(delAgain.status).toBe(404);

    // Deleted product is hidden from customer catalog and procurement dashboard
    const custCatalog = await request(app)
      .get('/api/customer/catalog')
      .set('Authorization', `Bearer ${customer1Token}`);
    expect(custCatalog.status).toBe(200);
    expect(custCatalog.body.products.some((p: { id: string }) => p.id === createdProductId)).toBe(false);

    const procDash = await request(app)
      .get('/api/procurement/dashboard')
      .set('Authorization', `Bearer ${procurementToken}`);
    expect(procDash.status).toBe(200);
    expect(procDash.body.products.some((p: { id: string }) => p.id === createdProductId)).toBe(false);

    // Ordering the deleted product fails with 400
    const orderAfterDelete = await request(app)
      .post('/api/customer/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ items: [{ productId: createdProductId, color: 'أبيض', qty: 1 }] });
    expect(orderAfterDelete.status).toBe(400);

    // Historical order containing the deleted product remains intact in DB & customer history
    const ordersList = await request(app)
      .get('/api/customer/orders')
      .set('Authorization', `Bearer ${customer1Token}`);
    const savedOrder = ordersList.body.orders.find((o: { id: string }) => o.id === orderId);
    expect(savedOrder).toBeTruthy();
    expect(savedOrder.items[0].product_id).toBe(createdProductId);

    const dbRow = await db.query<{ is_deleted: boolean; is_active: boolean; deleted_at: string | null }>(
      'SELECT is_deleted, is_active, deleted_at FROM products WHERE id = $1',
      [createdProductId],
    );
    expect(dbRow.rows[0].is_deleted).toBe(true);
    expect(dbRow.rows[0].is_active).toBe(false);
    expect(dbRow.rows[0].deleted_at).toBeTruthy();
  });

  it('calculates 10% over 10 months, reschedules combined balance on new cart approval, and allows Accountant edits', async () => {
    // 1. Admin issues a fresh card for isolated installment test
    const cardRes = await request(app)
      .post('/api/admin/cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cardNumber: '990000009909', phone: '07709999909' });
    expect(cardRes.status).toBe(201);
    const freshUserId = cardRes.body.card.user_id as string;

    const freshLogin = await request(app).post('/api/auth/customer-login').send({ cardNumber: '990000009909' });
    expect(freshLogin.status).toBe(200);
    const freshToken = freshLogin.body.token as string;

    const catRes = await request(app).get('/api/customer/catalog').set('Authorization', `Bearer ${freshToken}`);
    const prod = catRes.body.products[0];
    const prodColor = Array.isArray(prod.colors) && prod.colors.length > 0 ? prod.colors[0] : 'أسود';

    // 2. Customer submits Basket #1, Supplier adjusts finalTotal to 1,000,000 and approves
    const ord1Res = await request(app)
      .post('/api/customer/orders')
      .set('Authorization', `Bearer ${freshToken}`)
      .send({ items: [{ productId: prod.id, color: prodColor, qty: 1 }] });
    expect(ord1Res.status).toBe(201);
    const ord1Id = ord1Res.body.order.id as string;

    await request(app)
      .patch(`/api/supplier/orders/${ord1Id}/total`)
      .set('Authorization', `Bearer ${supplierToken}`)
      .send({ finalTotal: 1000000 });

    const approve1 = await request(app)
      .post(`/api/supplier/orders/${ord1Id}/approve`)
      .set('Authorization', `Bearer ${supplierToken}`);
    expect(approve1.status).toBe(200);
    expect(approve1.body.installmentPlan.monthsCount).toBe(10);
    expect(approve1.body.installmentPlan.monthlyPercent).toBe(10);
    expect(approve1.body.installmentPlan.monthlyAmount).toBe(100000);
    expect(approve1.body.installmentPlan.schedule).toHaveLength(10);

    // 3. Accountant pays 300,000 (3 installments covered, 700,000 remaining)
    const pay300 = await request(app)
      .post('/api/accountant/payments')
      .set('Authorization', `Bearer ${accountantToken}`)
      .field('userId', freshUserId)
      .field('amount', '300000')
      .field('paymentDate', '2026-12-03')
      .field('method', 'دفع مباشر (نقداً)')
      .attach('receipt', createDummyPngBuffer(), { filename: 'r1.png', contentType: 'image/png' });
    expect(pay300.status).toBe(201);
    expect(pay300.body.remainingBalance).toBe(700000);
    expect(pay300.body.installmentPlan.schedule[0].status).toBe('مسدد');
    expect(pay300.body.installmentPlan.schedule[2].status).toBe('مسدد');
    expect(pay300.body.installmentPlan.schedule[3].status).toBe('مستحق');

    // 4. Customer buys Basket #2 (500,000) -> approved -> remaining (700k + 500k = 1,200,000) splits across 10 months @ 120,000
    const ord2Res = await request(app)
      .post('/api/customer/orders')
      .set('Authorization', `Bearer ${freshToken}`)
      .send({ items: [{ productId: prod.id, color: prodColor, qty: 1 }] });
    const ord2Id = ord2Res.body.order.id as string;

    await request(app)
      .patch(`/api/supplier/orders/${ord2Id}/total`)
      .set('Authorization', `Bearer ${supplierToken}`)
      .send({ finalTotal: 500000 });

    const approve2 = await request(app)
      .post(`/api/supplier/orders/${ord2Id}/approve`)
      .set('Authorization', `Bearer ${supplierToken}`);
    expect(approve2.status).toBe(200);
    expect(approve2.body.installmentPlan.scheduledTotal).toBe(1200000);
    expect(approve2.body.installmentPlan.remainingBalance).toBe(1200000);
    expect(approve2.body.installmentPlan.monthsCount).toBe(10);
    expect(approve2.body.installmentPlan.monthlyPercent).toBe(10);
    expect(approve2.body.installmentPlan.monthlyAmount).toBe(120000);
    expect(approve2.body.installmentPlan.paidSinceScheduleStart).toBe(0);
    expect(approve2.body.installmentPlan.schedule).toHaveLength(10);
    expect(approve2.body.installmentPlan.schedule.every((r: { amount: number }) => r.amount === 120000)).toBe(true);

    // Customer wallet hides installmentPlan details (Req #5) while Accountant ledger tracks the 120,000 monthly schedule
    const walletRes = await request(app)
      .get('/api/customer/wallet')
      .set('Authorization', `Bearer ${freshToken}`);
    expect(walletRes.status).toBe(200);
    expect(walletRes.body.remainingBalance).toBe(1200000);
    expect(walletRes.body.installmentPlan).toBeUndefined();

    const accPlanCheck = await request(app)
      .get('/api/accountant/dashboard')
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(accPlanCheck.status).toBe(200);
    const ledgerRow = accPlanCheck.body.usersLedger.find((u: { user_id: string }) => u.user_id === freshUserId);
    expect(ledgerRow?.installmentPlan?.monthlyAmount).toBe(120000);

    // Non-accountant cannot modify installment plan or payment
    const forbidPlan = await request(app)
      .put(`/api/accountant/installment-plans/${freshUserId}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ editMode: 'months', monthsCount: 12, firstDueDate: '2027-02-01' });
    expect(forbidPlan.status).toBe(403);

    // 5. Accountant customizes installment plan to 150,000/month (8 months) starting 2027-02-01
    const editPlanRes = await request(app)
      .put(`/api/accountant/installment-plans/${freshUserId}`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        editMode: 'amount',
        customMonthlyAmount: 150000,
        firstDueDate: '2027-02-01',
        rebaselineRemaining: true,
        note: 'تعديل مخصص إلى 150 ألف شهرياً',
      });
    expect(editPlanRes.status).toBe(200);
    expect(editPlanRes.body.installmentPlan.monthlyAmount).toBe(150000);
    expect(editPlanRes.body.installmentPlan.monthsCount).toBe(8);
    expect(editPlanRes.body.installmentPlan.firstDueDate).toBe('2027-02-01');

    // 6. Accountant records a payment of 150,000 and then edits it to 300,000
    const payNew = await request(app)
      .post('/api/accountant/payments')
      .set('Authorization', `Bearer ${accountantToken}`)
      .field('userId', freshUserId)
      .field('amount', '150000')
      .field('paymentDate', '2027-02-01')
      .field('method', 'الدفع بواسطة كي كارد (Qi Card)')
      .attach('receipt', createDummyPngBuffer(), { filename: 'r2.png', contentType: 'image/png' });
    expect(payNew.status).toBe(201);
    const payNewId = payNew.body.payment.id as string;

    const editPayRes = await request(app)
      .patch(`/api/accountant/payments/${payNewId}`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .field('amount', '300000')
      .field('paymentDate', '2027-02-02')
      .field('method', 'دفع مباشر (نقداً)')
      .field('note', 'تم تعديل المبلغ من 150 إلى 300 ألف');
    expect(editPayRes.status).toBe(200);
    expect(editPayRes.body.remainingBalance).toBe(900000);
    expect(editPayRes.body.installmentPlan.schedule[0].status).toBe('مسدد');
    expect(editPayRes.body.installmentPlan.schedule[1].status).toBe('مسدد');
    expect(editPayRes.body.installmentPlan.schedule[2].status).toBe('مستحق');
  });

  it('supports Patch v2.0: supplier basket editing, procurement fulfillment workflow, audit logs, staff performance, and permanent customer deletion', async () => {
    // 1. Issue a disposable test customer card
    const cardRes = await request(app)
      .post('/api/admin/cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ cardNumber: '660000006601', phone: '07706667788' });
    expect(cardRes.status).toBe(201);
    const custId = cardRes.body.card.user_id as string;

    const custLogin = await request(app).post('/api/auth/customer-login').send({ cardNumber: '660000006601' });
    const custToken = custLogin.body.token as string;
    await request(app)
      .put('/api/customer/profile')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ fullName: 'مشتري تدقيق النسخة الثانية', phone: '07706667788' });

    // 2. Supplier fetches catalog options and Customer places 2 baskets
    const optsRes = await request(app)
      .get('/api/supplier/catalog-options')
      .set('Authorization', `Bearer ${supplierToken}`);
    expect(optsRes.status).toBe(200);
    expect(optsRes.body.products.length).toBeGreaterThan(0);
    const prod = optsRes.body.products[0];
    const prodColor = Array.isArray(prod.colors) && prod.colors[0] ? prod.colors[0] : 'أسود';

    const ordARes = await request(app)
      .post('/api/customer/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ items: [{ productId: prod.id, color: prodColor, qty: 1 }] });
    expect(ordARes.status).toBe(201);
    const ordAId = ordARes.body.order.id as string;

    // 3. Supplier edits basket contents (modifies qty + adds custom replacement item) -> recalculates final_total
    const editBasketRes = await request(app)
      .put(`/api/supplier/orders/${ordAId}/items`)
      .set('Authorization', `Bearer ${supplierToken}`)
      .send({
        items: [
          {
            productId: prod.id,
            title: prod.title,
            color: prodColor,
            qty: 2,
            unitPrice: 250000,
            purchasePrice: 200000,
          },
          {
            productId: null,
            title: 'ملحق إضافي مخصص',
            color: 'فضي',
            qty: 1,
            unitPrice: 100000,
            purchasePrice: 80000,
          },
        ],
        note: 'تم استبدال الكمية وإضافة ملحق مخصص',
      });
    expect(editBasketRes.status).toBe(200);
    expect(editBasketRes.body.order.final_total).toBe(600000);
    expect(editBasketRes.body.items).toHaveLength(2);

    // 4. Supplier approves Basket A -> routes to Procurement with 'بانتظار التوفير'
    const approveA = await request(app)
      .post(`/api/supplier/orders/${ordAId}/approve`)
      .set('Authorization', `Bearer ${supplierToken}`);
    expect(approveA.status).toBe(200);
    expect(approveA.body.order.procurement_status).toBe('بانتظار التوفير');

    // Editing basket after final approval must fail with 409
    const editAfterApprove = await request(app)
      .put(`/api/supplier/orders/${ordAId}/items`)
      .set('Authorization', `Bearer ${supplierToken}`)
      .send({
        items: [{ productId: null, title: 'ممنوع', color: 'أسود', qty: 1, unitPrice: 10000 }],
      });
    expect(editAfterApprove.status).toBe(409);

    // Check customer wallet debt includes 600,000 initially
    const walletBeforeReject = await request(app)
      .get('/api/customer/wallet')
      .set('Authorization', `Bearer ${custToken}`);
    expect(walletBeforeReject.body.totalDebt).toBe(600000);

    // 5. Procurement sees Basket A inside approvedOrders and rejects without reason -> 400
    const procDash1 = await request(app)
      .get('/api/procurement/dashboard')
      .set('Authorization', `Bearer ${procurementToken}`);
    expect(procDash1.status).toBe(200);
    expect(procDash1.body.approvedOrders.some((o: { id: string }) => o.id === ordAId)).toBe(true);

    const rejectMissingReason = await request(app)
      .post(`/api/procurement/orders/${ordAId}/procurement-status`)
      .set('Authorization', `Bearer ${procurementToken}`)
      .send({ procurementStatus: 'لم يتم التجهيز', reason: '' });
    expect(rejectMissingReason.status).toBe(400);

    // Procurement sets Basket A to 'لم يتم التجهيز' with mandatory reason -> excludes debt from wallet
    const rejectOk = await request(app)
      .post(`/api/procurement/orders/${ordAId}/procurement-status`)
      .set('Authorization', `Bearer ${procurementToken}`)
      .send({ procurementStatus: 'لم يتم التجهيز', reason: 'نفاد الكمية من المورد الرئيسي' });
    expect(rejectOk.status).toBe(200);
    expect(rejectOk.body.order.procurement_status).toBe('لم يتم التجهيز');

    const walletAfterReject = await request(app)
      .get('/api/customer/wallet')
      .set('Authorization', `Bearer ${custToken}`);
    expect(walletAfterReject.body.totalDebt).toBe(0);
    expect(walletAfterReject.body.remainingBalance).toBe(0);

    // Customer places Basket B -> Supplier approves -> Procurement marks 'تم التجهيز والاستلام'
    const ordBRes = await request(app)
      .post('/api/customer/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ items: [{ productId: prod.id, color: prodColor, qty: 1 }] });
    const ordBId = ordBRes.body.order.id as string;

    await request(app)
      .post(`/api/supplier/orders/${ordBId}/approve`)
      .set('Authorization', `Bearer ${supplierToken}`);

    const fulfillBasket = await request(app)
      .post(`/api/procurement/orders/${ordBId}/procurement-status`)
      .set('Authorization', `Bearer ${procurementToken}`)
      .send({ procurementStatus: 'تم التجهيز والاستلام' });
    expect(fulfillBasket.status).toBe(200);
    expect(fulfillBasket.body.order.procurement_status).toBe('تم التجهيز والاستلام');

    // 6. Verify Audit Logs & Admin Employee Performance Report endpoints
    const [supLogs, procLogs, accLogs, admLogs] = await Promise.all([
      request(app).get('/api/supplier/audit-logs').set('Authorization', `Bearer ${supplierToken}`),
      request(app).get('/api/procurement/audit-logs').set('Authorization', `Bearer ${procurementToken}`),
      request(app).get('/api/accountant/audit-logs').set('Authorization', `Bearer ${accountantToken}`),
      request(app).get('/api/admin/audit-logs').set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(supLogs.status).toBe(200);
    expect(supLogs.body.logs.some((l: { action_type: string }) => l.action_type === 'ORDER_ITEMS_UPDATED')).toBe(true);
    expect(procLogs.status).toBe(200);
    expect(
      procLogs.body.logs.some((l: { action_type: string }) => l.action_type === 'BASKET_PROCUREMENT_REJECTED'),
    ).toBe(true);
    expect(
      procLogs.body.logs.some((l: { action_type: string }) => l.action_type === 'BASKET_PROCUREMENT_RECEIVED'),
    ).toBe(true);
    expect(accLogs.status).toBe(200);
    expect(admLogs.status).toBe(200);

    const adminDash = await request(app).get('/api/admin/dashboard').set('Authorization', `Bearer ${adminToken}`);
    const supStaff = adminDash.body.staffAccounts.find((s: { username: string }) => s.username === 'supplier');
    expect(supStaff).toBeTruthy();

    const perfRes = await request(app)
      .get(`/api/admin/staff-performance?staffId=${encodeURIComponent(supStaff.id)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(perfRes.status).toBe(200);
    expect(perfRes.body.summary.totalActions).toBeGreaterThanOrEqual(2);
    expect(perfRes.body.summary.rating).toBeTruthy();

    // 7. Admin permanently deletes disposable customer & cascaded records
    const delRes = await request(app)
      .delete(`/api/admin/cards/${custId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.ok).toBe(true);

    // Deleted customer can no longer log in
    const deletedLogin = await request(app).post('/api/auth/customer-login').send({ cardNumber: '660000006601' });
    expect([401, 404]).toContain(deletedLogin.status);

    const logsAfterDel = await request(app).get('/api/admin/audit-logs').set('Authorization', `Bearer ${adminToken}`);
    expect(
      logsAfterDel.body.logs.some((l: { action_type: string }) => l.action_type === 'CUSTOMER_DELETED_PERMANENTLY'),
    ).toBe(true);
  });

  it('manages Procurement shops (CRUD, Excel export/import, cascade product deletion with historical order safety), bulk product delete, and ZIP/Excel export+import with images', async () => {
    // 1. RBAC: Customer cannot manage shops
    const custShopForbid = await request(app)
      .get('/api/procurement/shops')
      .set('Authorization', `Bearer ${customer1Token}`);
    expect(custShopForbid.status).toBe(403);

    // 2. Procurement adds and edits a shop
    const createShop1 = await request(app)
      .post('/api/procurement/shops')
      .set('Authorization', `Bearer ${procurementToken}`)
      .send({
        shopName: 'معرض النخيل الرئيسي',
        phone1: '07701230001',
        phone2: '07801230002',
        address: 'بغداد - الكرادة داخل',
        locationUrl: 'https://maps.google.com/?q=33.3152,44.4361',
      });
    expect(createShop1.status).toBe(201);
    const shop1Id = createShop1.body.shop.id as string;

    const editShop1 = await request(app)
      .put(`/api/procurement/shops/${shop1Id}`)
      .set('Authorization', `Bearer ${procurementToken}`)
      .send({
        shopName: 'معرض النخيل المحدّث',
        phone1: '07709998811',
        phone2: '07801230002',
        address: 'بغداد - شارع الصناعة',
        locationUrl: '33.3152,44.4361',
      });
    expect(editShop1.status).toBe(200);
    expect(editShop1.body.shop.shop_name).toBe('معرض النخيل المحدّث');

    // 3. Export & Import shops Excel (exact 5 columns)
    const expShopsRes = await request(app)
      .get('/api/procurement/shops/export-excel')
      .set('Authorization', `Bearer ${procurementToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(expShopsRes.status).toBe(200);
    const expWb = XLSX.read(expShopsRes.body, { type: 'buffer' });
    const expRows = XLSX.utils.sheet_to_json<string[]>(expWb.Sheets[expWb.SheetNames[0]], { header: 1 });
    expect(expRows[0]).toEqual(['اسم المحل', 'رقم الهاتف 1', 'رقم الهاتف 2', 'العنوان', 'الموقع']);
    expect(expRows.some((r) => r[0] === 'معرض النخيل المحدّث')).toBe(true);

    const impShopWb = XLSX.utils.book_new();
    const impShopWs = XLSX.utils.aoa_to_sheet([
      ['اسم المحل', 'رقم الهاتف 1', 'رقم الهاتف 2', 'العنوان', 'الموقع'],
      ['مؤسسة دجلة التجارية', '07713334455', '', 'أربيل - 100 متر', 'https://maps.google.com/?q=36.19,44.01'],
      ['مؤسسة ناقصة', '', '', 'عنوان فقط', ''], // skipped
    ]);
    XLSX.utils.book_append_sheet(impShopWb, impShopWs, 'المحلات');
    const impShopBuf = XLSX.write(impShopWb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const impShopRes = await request(app)
      .post('/api/procurement/shops/import-excel')
      .set('Authorization', `Bearer ${procurementToken}`)
      .attach('file', impShopBuf, {
        filename: 'shops.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(impShopRes.status).toBe(201);
    expect(impShopRes.body.importedCount).toBe(1);
    expect(impShopRes.body.skippedCount).toBe(1);

    // 4. Create product linked to shop1 with uploaded image -> order it -> approve -> cascade delete shop1 cleanly
    const prodLinkedRes = await request(app)
      .post('/api/procurement/products')
      .set('Authorization', `Bearer ${procurementToken}`)
      .field('categoryId', 'CAT-APPLIANCES')
      .field('subcategoryId', 'SUB-AC')
      .field('shopId', shop1Id)
      .field('title', 'مكيف مرتبط بمحل للاختبار المتسلسل')
      .field('purchasePrice', '400000')
      .field('sellPrice', '450000')
      .field('colors', JSON.stringify(['أبيض']))
      .field('details', 'مرتبط بمحل النخيل')
      .attach('image', createDummyPngBuffer(), { filename: 'linked-ac.png', contentType: 'image/png' });
    expect(prodLinkedRes.status).toBe(201);
    const linkedProdId = prodLinkedRes.body.product.id as string;

    const procDashBefore = await request(app)
      .get('/api/procurement/dashboard')
      .set('Authorization', `Bearer ${procurementToken}`);
    const linkedRow = procDashBefore.body.products.find((p: { id: string }) => p.id === linkedProdId);
    expect(linkedRow?.shop_name).toBe('معرض النخيل المحدّث');
    expect(linkedRow?.shop_phone1).toBe('07709998811');

    // Place and approve historical order using linkedProdId
    const histOrd = await request(app)
      .post('/api/customer/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ items: [{ productId: linkedProdId, color: 'أبيض', qty: 1 }] });
    expect(histOrd.status).toBe(201);
    const histOrdId = histOrd.body.order.id as string;
    await request(app).post(`/api/supplier/orders/${histOrdId}/approve`).set('Authorization', `Bearer ${supplierToken}`);

    // Deleting shop1 cascades product deletion without failing on historical order_items FK!
    const delShopRes = await request(app)
      .delete(`/api/procurement/shops/${shop1Id}`)
      .set('Authorization', `Bearer ${procurementToken}`);
    expect(delShopRes.status).toBe(200);
    expect(delShopRes.body.ok).toBe(true);
    expect(delShopRes.body.cascadeDeletedProductsCount).toBe(1);

    // Product gone from catalog, but historical order remains intact!
    const procDashAfterCascade = await request(app)
      .get('/api/procurement/dashboard')
      .set('Authorization', `Bearer ${procurementToken}`);
    expect(procDashAfterCascade.body.products.some((p: { id: string }) => p.id === linkedProdId)).toBe(false);

    const supOrdersAfterCascade = await request(app)
      .get('/api/supplier/orders')
      .set('Authorization', `Bearer ${supplierToken}`);
    expect(supOrdersAfterCascade.body.orders.some((o: { id: string }) => o.id === histOrdId)).toBe(true);

    // 5. Bulk delete multiple products
    const extraProdA = await request(app)
      .post('/api/procurement/products')
      .set('Authorization', `Bearer ${procurementToken}`)
      .field('categoryId', 'CAT-HOME')
      .field('subcategoryId', 'SUB-COOKWARE')
      .field('title', 'مادة حذف متعدد أ')
      .field('purchasePrice', '50000')
      .field('sellPrice', '60000')
      .field('colors', JSON.stringify(['فضي']))
      .attach('image', createDummyPngBuffer(), { filename: 'pA.png', contentType: 'image/png' });
    const extraProdB = await request(app)
      .post('/api/procurement/products')
      .set('Authorization', `Bearer ${procurementToken}`)
      .field('categoryId', 'CAT-HOME')
      .field('subcategoryId', 'SUB-COOKWARE')
      .field('title', 'مادة حذف متعدد ب')
      .field('purchasePrice', '70000')
      .field('sellPrice', '85000')
      .field('colors', JSON.stringify(['أسود']))
      .attach('image', createDummyPngBuffer(), { filename: 'pB.png', contentType: 'image/png' });
    const idA = extraProdA.body.product.id as string;
    const idB = extraProdB.body.product.id as string;

    const bulkDelRes = await request(app)
      .post('/api/procurement/products/bulk-delete')
      .set('Authorization', `Bearer ${procurementToken}`)
      .send({ ids: [idA, idB] });
    expect(bulkDelRes.status).toBe(200);
    expect(bulkDelRes.body.deletedCount).toBe(2);

    // 6. Export all products with images (.zip) & Import catalog bundle with images (.zip)
    const expZipRes = await request(app)
      .get('/api/procurement/export-with-images')
      .set('Authorization', `Bearer ${procurementToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(expZipRes.status).toBe(200);
    const loadedZip = await JSZip.loadAsync(expZipRes.body);
    expect(loadedZip.files['catalog.xlsx']).toBeTruthy();

    const uploadZip = new JSZip();
    const impBundleWb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      impBundleWb,
      XLSX.utils.aoa_to_sheet([
        ['اسم المحل', 'رقم الهاتف 1', 'رقم الهاتف 2', 'العنوان', 'الموقع'],
        ['محل الاستيراد بالصور', '07705556677', '', 'النجف - شارع الروان', 'https://maps.google.com/?q=32.0,44.33'],
      ]),
      'المحلات',
    );
    XLSX.utils.book_append_sheet(
      impBundleWb,
      XLSX.utils.aoa_to_sheet([
        ['التصنيف الأول', 'التصنيف الثاني', 'اسم المادة', 'سعر الشراء', 'سعر البيع', 'الألوان المتوفرة', 'التفاصيل', 'اسم المحل', 'ملف الصورة', 'رابط الصورة'],
        ['الإلكترونيات', 'شاشات سمارت', 'شاشة مستوردة مع صورة ZIP', 300000, 360000, 'أسود', 'مستوردة مع ملف صورة فعلي', 'محل الاستيراد بالصور', 'images/zip-tv.png', ''],
      ]),
      'المواد',
    );
    uploadZip.file('catalog.xlsx', XLSX.write(impBundleWb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
    uploadZip.file('images/zip-tv.png', createDummyPngBuffer());
    const uploadZipBuf = await uploadZip.generateAsync({ type: 'nodebuffer' });

    const impBundleRes = await request(app)
      .post('/api/procurement/import-with-images')
      .set('Authorization', `Bearer ${procurementToken}`)
      .attach('file', uploadZipBuf, { filename: 'catalog-bundle.zip', contentType: 'application/zip' });
    expect(impBundleRes.status).toBe(201);
    expect(impBundleRes.body.importedCount).toBe(1);
    expect(impBundleRes.body.shopsImportedCount).toBe(1);

    // Verify imported product image is live via /uploads/products/* and linked to the imported shop
    const dashAfterBundle = await request(app)
      .get('/api/procurement/dashboard')
      .set('Authorization', `Bearer ${procurementToken}`);
    const zipProduct = dashAfterBundle.body.products.find(
      (p: { title: string }) => p.title === 'شاشة مستوردة مع صورة ZIP',
    );
    expect(zipProduct).toBeTruthy();
    expect(zipProduct.shop_name).toBe('محل الاستيراد بالصور');
    expect(zipProduct.image_url).toMatch(/^\/uploads\/products\/.*\.png$/);

    const imgCheck = await request(app).get(zipProduct.image_url);
    expect(imgCheck.status).toBe(200);
  });

  it('performs one-click bulk product updates (shop, category 1+2, availability, profit margin %, colors) atomically', async () => {
    const initialDash = await request(app)
      .get('/api/procurement/dashboard')
      .set('Authorization', `Bearer ${procurementToken}`);
    const cats = initialDash.body.categories as Array<{ id: string }>;
    const subs = initialDash.body.subcategories as Array<{ id: string; category_id: string }>;
    const catA = cats[0].id;
    const subA = subs.find((s) => s.category_id === catA)!.id;
    const catB = cats[1]?.id ?? catA;
    const subB = subs.find((s) => s.category_id === catB && s.id !== subA)?.id ?? subA;

    const shopRes = await request(app)
      .post('/api/procurement/shops')
      .set('Authorization', `Bearer ${procurementToken}`)
      .send({
        shopName: 'محل التعديل الجماعي',
        phone1: '07708889900',
        address: 'بغداد - الكرادة',
      });
    expect(shopRes.status).toBe(201);
    const targetShopId = shopRes.body.shop.id as string;

    const p1Res = await request(app)
      .post('/api/procurement/products')
      .set('Authorization', `Bearer ${procurementToken}`)
      .field('categoryId', catA)
      .field('subcategoryId', subA)
      .field('title', 'مادة تعديل جماعي 1')
      .field('purchasePrice', '100000')
      .field('sellPrice', '110000')
      .field('colors', JSON.stringify(['أبيض']))
      .attach('image', createDummyPngBuffer(), { filename: 'bulk1.png', contentType: 'image/png' });

    const p2Res = await request(app)
      .post('/api/procurement/products')
      .set('Authorization', `Bearer ${procurementToken}`)
      .field('categoryId', catA)
      .field('subcategoryId', subA)
      .field('title', 'مادة تعديل جماعي 2')
      .field('purchasePrice', '200000')
      .field('sellPrice', '220000')
      .field('colors', JSON.stringify(['أسود']))
      .attach('image', createDummyPngBuffer(), { filename: 'bulk2.png', contentType: 'image/png' });

    expect(p1Res.status).toBe(201);
    expect(p2Res.status).toBe(201);
    const id1 = p1Res.body.product.id as string;
    const id2 = p2Res.body.product.id as string;

    // 1. Rejects empty change set & mismatched category/subcategory
    const noChangeRes = await request(app)
      .post('/api/procurement/products/bulk-update')
      .set('Authorization', `Bearer ${procurementToken}`)
      .send({ ids: [id1, id2], shopAction: 'keep' });
    expect(noChangeRes.status).toBe(400);

    const badSubRes = await request(app)
      .post('/api/procurement/products/bulk-update')
      .set('Authorization', `Bearer ${procurementToken}`)
      .send({
        ids: [id1, id2],
        categoryId: catB,
        subcategoryId: 'SUB-INVALID-MISMATCH',
      });
    expect(badSubRes.status).toBe(400);

    // 2. Apply shop, category 1 + 2, visibility, profit margin 25%, and colors together
    const bulkUpdRes = await request(app)
      .post('/api/procurement/products/bulk-update')
      .set('Authorization', `Bearer ${procurementToken}`)
      .send({
        ids: [id1, id2],
        shopAction: 'assign',
        shopId: targetShopId,
        categoryId: catB,
        subcategoryId: subB,
        isActive: false,
        profitPercent: 25,
        colors: ['فضي', 'ذهبي'],
      });
    expect(bulkUpdRes.status).toBe(200);
    expect(bulkUpdRes.body.updatedCount).toBe(2);

    const dashRes = await request(app).get('/api/procurement/dashboard').set('Authorization', `Bearer ${procurementToken}`);
    const u1 = dashRes.body.products.find((p: { id: string }) => p.id === id1);
    const u2 = dashRes.body.products.find((p: { id: string }) => p.id === id2);
    expect(u1.shop_id).toBe(targetShopId);
    expect(u1.category_id).toBe(catB);
    expect(u1.subcategory_id).toBe(subB);
    expect(u1.is_active).toBe(false);
    expect(u1.sell_price).toBe(125000);
    expect(u2.sell_price).toBe(250000);
    expect(u1.colors).toEqual(['فضي', 'ذهبي']);

    // 3. Revert shop back to central stock & re-enable availability
    const clearShopRes = await request(app)
      .post('/api/procurement/products/bulk-update')
      .set('Authorization', `Bearer ${procurementToken}`)
      .send({
        ids: [id1, id2],
        shopAction: 'clear',
        isActive: true,
      });
    expect(clearShopRes.status).toBe(200);

    const dash2 = await request(app).get('/api/procurement/dashboard').set('Authorization', `Bearer ${procurementToken}`);
    const c1 = dash2.body.products.find((p: { id: string }) => p.id === id1);
    expect(c1.shop_id).toBeNull();
    expect(c1.is_active).toBe(true);
    expect(dash2.body.auditLogs.some((l: { action_type: string }) => l.action_type === 'PRODUCTS_BULK_UPDATED')).toBe(
      true,
    );
  });
});
