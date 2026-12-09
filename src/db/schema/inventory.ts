import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { bool, createdAt, currency, idColumn, money, updatedAt } from './helpers';
import { users } from './core';
import { members } from './members';
import { paymentMethods, payments, refunds } from './finance';

export const units = sqliteTable('units', {
  id: idColumn(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  nameEn: text('name_en').notNull(),
  allowFraction: bool('allow_fraction', false),
  isActive: bool('is_active', true),
}, (t) => [
  uniqueIndex('units_code_uq').on(t.code),
]);

export const productCategories = sqliteTable('product_categories', {
  id: idColumn(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  nameEn: text('name_en'),
  parentId: text('parent_id').references((): AnySQLiteColumn => productCategories.id),
  isActive: bool('is_active', true),
  sortOrder: integer('sort_order').notNull().default(0),
}, (t) => [
  uniqueIndex('product_categories_code_uq').on(t.code),
]);

export const suppliers = sqliteTable('suppliers', {
  id: idColumn(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  contactPerson: text('contact_person'),
  phone: text('phone'),
  phoneAlt: text('phone_alt'),
  email: text('email'),
  address: text('address'),
  taxNo: text('tax_no'),
  paymentTermsDays: integer('payment_terms_days').notNull().default(0),
  notes: text('notes'),
  isActive: bool('is_active', true),
  archivedAt: text('archived_at'),
  createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('suppliers_code_uq').on(t.code),
  index('suppliers_active_idx').on(t.isActive, t.archivedAt),
  check('suppliers_terms_ck', sql`${t.paymentTermsDays} >= 0`),
]);

export const products = sqliteTable('products', {
  id: idColumn(),
  sku: text('sku').notNull(),
  barcode: text('barcode'),
  name: text('name').notNull(),
  nameEn: text('name_en'),
  searchNorm: text('search_norm').notNull().default(''),
  categoryId: text('category_id').references(() => productCategories.id, { onDelete: 'set null' }),
  unitId: text('unit_id').notNull().references(() => units.id, { onDelete: 'restrict' }),
  sellPriceMinor: money('sell_price_minor'),
  costPriceMinor: money('cost_price_minor'),
  taxRateBps: integer('tax_rate_bps').notNull().default(0),
  trackStock: bool('track_stock', true),
  minStockMilli: integer('min_stock_milli').notNull().default(0),
  expiryTracking: bool('expiry_tracking', false),
  imageAttachmentId: text('image_attachment_id'),
  description: text('description'),
  isActive: bool('is_active', true),
  archivedAt: text('archived_at'),
  createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  updatedBy: text('updated_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('products_sku_uq').on(t.sku),
  uniqueIndex('products_barcode_uq').on(t.barcode).where(sql`${t.barcode} is not null and ${t.barcode} <> ''`),
  index('products_name_idx').on(t.name),
  index('products_category_idx').on(t.categoryId),
  index('products_active_idx').on(t.isActive, t.archivedAt),
  check('products_money_ck', sql`${t.sellPriceMinor} >= 0 and ${t.costPriceMinor} >= 0`),
  check('products_tax_ck', sql`${t.taxRateBps} between 0 and 10000`),
  check('products_min_stock_ck', sql`${t.minStockMilli} >= 0`),
]);

export const inventory = sqliteTable('inventory', {
  productId: text('product_id').primaryKey().references(() => products.id, { onDelete: 'restrict' }),
  onHandMilli: integer('on_hand_milli').notNull().default(0),
  reservedMilli: integer('reserved_milli').notNull().default(0),
  avgCostMinor: money('avg_cost_minor'),
  totalValueMinor: money('total_value_minor'),
  lastMovementAt: text('last_movement_at'),
  version: integer('version').notNull().default(1),
  updatedAt: updatedAt(),
}, (t) => [
  index('inventory_low_stock_idx').on(t.onHandMilli),
  check('inventory_reserved_ck', sql`${t.reservedMilli} >= 0`),
  check('inventory_value_ck', sql`${t.avgCostMinor} >= 0 and ${t.totalValueMinor} >= 0`),
  check('inventory_nonnegative_ck', sql`${t.onHandMilli} >= 0`),
]);

export const inventoryMovements = sqliteTable('inventory_movements', {
  id: idColumn(),
  movementNo: text('movement_no').notNull(),
  productId: text('product_id').notNull().references(() => products.id, { onDelete: 'restrict' }),
  movementType: text('movement_type', {
    enum: ['opening', 'purchase', 'purchase_return', 'sale', 'sale_return', 'adjustment_in', 'adjustment_out', 'issue', 'stocktake_gain', 'stocktake_loss', 'transfer_in', 'transfer_out'],
  }).notNull(),
  quantityDeltaMilli: integer('quantity_delta_milli').notNull(),
  balanceAfterMilli: integer('balance_after_milli').notNull(),
  unitCostMinor: money('unit_cost_minor'),
  totalCostDeltaMinor: integer('total_cost_delta_minor').notNull().default(0),
  avgCostAfterMinor: money('avg_cost_after_minor'),
  referenceType: text('reference_type', { enum: ['product', 'purchase', 'sale', 'sales_return', 'stocktake', 'manual'] }).notNull(),
  referenceId: text('reference_id'),
  idempotencyKey: text('idempotency_key'),
  reason: text('reason'),
  batchNo: text('batch_no'),
  expiryDate: text('expiry_date'),
  actorUserId: text('actor_user_id').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('inventory_movements_no_uq').on(t.movementNo),
  index('inventory_movements_product_idx').on(t.productId, t.createdAt),
  index('inventory_movements_ref_idx').on(t.referenceType, t.referenceId),
  index('inventory_movements_type_time_idx').on(t.movementType, t.createdAt),
  check('inventory_movements_qty_ck', sql`${t.quantityDeltaMilli} <> 0 and ${t.balanceAfterMilli} >= 0`),
  check('inventory_movements_dir_ck', sql`
    (${t.movementType} in ('opening','purchase','sale_return','adjustment_in','stocktake_gain','transfer_in') and ${t.quantityDeltaMilli} > 0) or
    (${t.movementType} in ('purchase_return','sale','adjustment_out','issue','stocktake_loss','transfer_out') and ${t.quantityDeltaMilli} < 0)
  `),
  check('inventory_movements_adjust_reason_ck', sql`${t.movementType} not in ('adjustment_in','adjustment_out','issue') or length(trim(coalesce(${t.reason},''))) >= 3`),
]);

export const purchases = sqliteTable('purchases', {
  id: idColumn(),
  purchaseNo: text('purchase_no').notNull(),
  supplierId: text('supplier_id').notNull().references(() => suppliers.id, { onDelete: 'restrict' }),
  invoiceId: text('invoice_id'),
  status: text('status', { enum: ['draft', 'received', 'cancelled'] }).notNull().default('draft'),
  subtotalMinor: money('subtotal_minor'),
  discountMinor: money('discount_minor'),
  taxMinor: money('tax_minor'),
  totalMinor: money('total_minor'),
  paidMinor: money('paid_minor'),
  currencyCode: currency(),
  purchaseDate: text('purchase_date').notNull(),
  expectedDate: text('expected_date'),
  supplierInvoiceNo: text('supplier_invoice_no'),
  notes: text('notes'),
  receivedBy: text('received_by').references((): AnySQLiteColumn => users.id),
  createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('purchases_no_uq').on(t.purchaseNo),
  index('purchases_supplier_idx').on(t.supplierId, t.purchaseDate),
  index('purchases_date_idx').on(t.purchaseDate, t.status),
  check('purchases_money_ck', sql`${t.subtotalMinor} >= 0 and ${t.discountMinor} >= 0 and ${t.taxMinor} >= 0 and ${t.totalMinor} >= 0 and ${t.paidMinor} >= 0 and ${t.paidMinor} <= ${t.totalMinor}`),
]);

export const purchaseItems = sqliteTable('purchase_items', {
  id: idColumn(),
  purchaseId: text('purchase_id').notNull().references(() => purchases.id, { onDelete: 'cascade' }),
  lineNo: integer('line_no').notNull(),
  productId: text('product_id').notNull().references(() => products.id, { onDelete: 'restrict' }),
  quantityMilli: integer('quantity_milli').notNull(),
  unitCostMinor: money('unit_cost_minor'),
  discountMinor: money('discount_minor'),
  taxRateBps: integer('tax_rate_bps').notNull().default(0),
  lineTotalMinor: money('line_total_minor'),
  expiryDate: text('expiry_date'),
}, (t) => [
  uniqueIndex('purchase_items_line_uq').on(t.purchaseId, t.lineNo),
  index('purchase_items_product_idx').on(t.productId),
  check('purchase_items_qty_ck', sql`${t.quantityMilli} > 0`),
  check('purchase_items_money_ck', sql`${t.unitCostMinor} >= 0 and ${t.discountMinor} >= 0 and ${t.lineTotalMinor} >= 0`),
]);

export const stocktakes = sqliteTable('stocktakes', {
  id: idColumn(),
  stocktakeNo: text('stocktake_no').notNull(),
  status: text('status', { enum: ['draft', 'counting', 'approved', 'posted', 'cancelled'] }).notNull().default('draft'),
  scope: text('scope', { enum: ['all', 'category', 'selected'] }).notNull().default('all'),
  categoryId: text('category_id').references(() => productCategories.id, { onDelete: 'set null' }),
  startedAt: text('started_at').notNull(),
  postedAt: text('posted_at'),
  notes: text('notes'),
  createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  approvedBy: text('approved_by').references((): AnySQLiteColumn => users.id),
  postedBy: text('posted_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('stocktakes_no_uq').on(t.stocktakeNo),
  index('stocktakes_status_idx').on(t.status, t.startedAt),
]);

export const stocktakeItems = sqliteTable('stocktake_items', {
  id: idColumn(),
  stocktakeId: text('stocktake_id').notNull().references(() => stocktakes.id, { onDelete: 'cascade' }),
  productId: text('product_id').notNull().references(() => products.id, { onDelete: 'restrict' }),
  systemQuantityMilli: integer('system_quantity_milli').notNull(),
  countedQuantityMilli: integer('counted_quantity_milli'),
  varianceMilli: integer('variance_milli'),
  unitCostMinor: money('unit_cost_minor'),
  varianceValueMinor: integer('variance_value_minor'),
  movementId: text('movement_id'),
  notes: text('notes'),
}, (t) => [
  uniqueIndex('stocktake_items_product_uq').on(t.stocktakeId, t.productId),
  check('stocktake_items_counted_ck', sql`${t.countedQuantityMilli} is null or ${t.countedQuantityMilli} >= 0`),
]);

export const sales = sqliteTable('sales', {
  id: idColumn(),
  saleNo: text('sale_no').notNull(),
  invoiceId: text('invoice_id'),
  memberId: text('member_id').references(() => members.id, { onDelete: 'restrict' }),
  cashierUserId: text('cashier_user_id').notNull().references(() => users.id),
  salesRepUserId: text('sales_rep_user_id').references(() => users.id),
  status: text('status', { enum: ['completed', 'partially_returned', 'returned', 'void'] }).notNull().default('completed'),
  subtotalMinor: money('subtotal_minor'),
  discountMinor: money('discount_minor'),
  discountReason: text('discount_reason'),
  taxMinor: money('tax_minor'),
  totalMinor: money('total_minor'),
  paidMinor: money('paid_minor'),
  changeMinor: money('change_minor'),
  costMinor: money('cost_minor'),
  currencyCode: currency(),
  idempotencyKey: text('idempotency_key'),
  soldAt: text('sold_at').notNull(),
  businessDate: text('business_date').notNull(),
  voidedAt: text('voided_at'),
  voidedBy: text('voided_by').references((): AnySQLiteColumn => users.id),
  voidReason: text('void_reason'),
  notes: text('notes'),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('sales_no_uq').on(t.saleNo),
  uniqueIndex('sales_invoice_uq').on(t.invoiceId).where(sql`${t.invoiceId} is not null`),
  uniqueIndex('sales_idempotency_uq').on(t.idempotencyKey).where(sql`${t.idempotencyKey} is not null`),
  index('sales_date_idx').on(t.businessDate, t.status),
  index('sales_member_idx').on(t.memberId, t.soldAt),
  index('sales_sold_at_idx').on(t.soldAt),
  check('sales_money_ck', sql`${t.subtotalMinor} >= 0 and ${t.discountMinor} >= 0 and ${t.taxMinor} >= 0 and ${t.totalMinor} >= 0 and ${t.paidMinor} >= 0 and ${t.changeMinor} >= 0 and ${t.costMinor} >= 0`),
]);

export const saleItems = sqliteTable('sale_items', {
  id: idColumn(),
  saleId: text('sale_id').notNull().references(() => sales.id, { onDelete: 'restrict' }),
  lineNo: integer('line_no').notNull(),
  productId: text('product_id').notNull().references(() => products.id, { onDelete: 'restrict' }),
  productNameSnapshot: text('product_name_snapshot').notNull(),
  quantityMilli: integer('quantity_milli').notNull(),
  returnedMilli: integer('returned_milli').notNull().default(0),
  unitPriceMinor: money('unit_price_minor'),
  discountMinor: money('discount_minor'),
  taxRateBps: integer('tax_rate_bps').notNull().default(0),
  taxMinor: money('tax_minor'),
  lineTotalMinor: money('line_total_minor'),
  unitCostMinor: money('unit_cost_minor'),
  lineCostMinor: money('line_cost_minor'),
}, (t) => [
  uniqueIndex('sale_items_line_uq').on(t.saleId, t.lineNo),
  index('sale_items_product_idx').on(t.productId, t.saleId),
  check('sale_items_qty_ck', sql`${t.quantityMilli} > 0 and ${t.returnedMilli} >= 0 and ${t.returnedMilli} <= ${t.quantityMilli}`),
  check('sale_items_money_ck', sql`${t.unitPriceMinor} >= 0 and ${t.discountMinor} >= 0 and ${t.taxMinor} >= 0 and ${t.lineTotalMinor} >= 0 and ${t.unitCostMinor} >= 0 and ${t.lineCostMinor} >= 0`),
]);

export const salePayments = sqliteTable('sale_payments', {
  id: idColumn(),
  saleId: text('sale_id').notNull().references(() => sales.id, { onDelete: 'restrict' }),
  paymentId: text('payment_id').notNull().references(() => payments.id, { onDelete: 'restrict' }),
  paymentMethodId: text('payment_method_id').notNull().references(() => paymentMethods.id, { onDelete: 'restrict' }),
  cashboxId: text('cashbox_id').notNull(),
  amountMinor: money('amount_minor'),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('sale_payments_payment_uq').on(t.paymentId),
  index('sale_payments_sale_idx').on(t.saleId),
  check('sale_payments_amount_ck', sql`${t.amountMinor} > 0`),
]);

export const salesReturns = sqliteTable('sales_returns', {
  id: idColumn(),
  returnNo: text('return_no').notNull(),
  saleId: text('sale_id').notNull().references(() => sales.id, { onDelete: 'restrict' }),
  memberId: text('member_id').references(() => members.id, { onDelete: 'restrict' }),
  reason: text('reason').notNull(),
  subtotalMinor: money('subtotal_minor'),
  taxMinor: money('tax_minor'),
  totalMinor: money('total_minor'),
  costMinor: money('cost_minor'),
  refundId: text('refund_id').references(() => refunds.id),
  restock: bool('restock', true),
  idempotencyKey: text('idempotency_key'),
  createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('sales_returns_no_uq').on(t.returnNo),
  uniqueIndex('sales_returns_idem_uq').on(t.idempotencyKey).where(sql`${t.idempotencyKey} is not null`),
  index('sales_returns_sale_idx').on(t.saleId),
  check('sales_returns_money_ck', sql`${t.subtotalMinor} >= 0 and ${t.taxMinor} >= 0 and ${t.totalMinor} > 0 and ${t.costMinor} >= 0`),
  check('sales_returns_reason_ck', sql`length(trim(${t.reason})) >= 3`),
]);

export const salesReturnItems = sqliteTable('sales_return_items', {
  id: idColumn(),
  returnId: text('return_id').notNull().references(() => salesReturns.id, { onDelete: 'cascade' }),
  saleItemId: text('sale_item_id').notNull().references(() => saleItems.id, { onDelete: 'restrict' }),
  productId: text('product_id').notNull().references(() => products.id, { onDelete: 'restrict' }),
  quantityMilli: integer('quantity_milli').notNull(),
  unitPriceMinor: money('unit_price_minor'),
  taxMinor: money('tax_minor'),
  lineTotalMinor: money('line_total_minor'),
  unitCostMinor: money('unit_cost_minor'),
}, (t) => [
  uniqueIndex('sales_return_items_line_uq').on(t.returnId, t.saleItemId),
  check('sales_return_items_qty_ck', sql`${t.quantityMilli} > 0`),
]);
