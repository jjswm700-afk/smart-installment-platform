export type UserRole = 'CUSTOMER' | 'SUPPLIER' | 'ACCOUNTANT' | 'PROCUREMENT' | 'SUPER_ADMIN';

export interface Principal {
  role: UserRole;
  userId?: string;
  cardNumber?: string;
  staffId?: string;
  username?: string;
  fullName: string | null;
  phone?: string | null;
}

export interface Category {
  id: string;
  name: string;
}

export interface Subcategory {
  id: string;
  category_id: string;
  name: string;
}

export interface Shop {
  id: string;
  shop_name: string;
  phone1: string;
  phone2: string | null;
  address: string;
  location_url: string | null;
  products_count?: number;
  created_at?: string;
}

export interface Product {
  id: string;
  category_id: string;
  subcategory_id: string;
  shop_id?: string | null;
  shop_name?: string | null;
  shop_phone1?: string | null;
  shop_phone2?: string | null;
  shop_address?: string | null;
  shop_location_url?: string | null;
  category_name: string;
  subcategory_name: string;
  title: string;
  purchase_price?: number;
  sell_price: number;
  colors: string[];
  details: string | null;
  image_url: string;
  is_active?: boolean;
}

export interface CartItem {
  product: Product;
  color: string;
  qty: number;
}

export interface OrderItem {
  id: number;
  order_id: string;
  product_id: string | null;
  title: string;
  color: string;
  qty: number;
  purchase_price?: number;
  unit_price: number;
}

export interface Order {
  id: string;
  user_id: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  card_number?: string;
  status: 'جديد' | 'قيد الإجراء' | 'تم التجهيز';
  approved_by?: string | null;
  approved_at?: string | null;
  procurement_status?: 'بانتظار التوفير' | 'تم التجهيز والاستلام' | 'لم يتم التجهيز' | string | null;
  procurement_note?: string | null;
  procurement_updated_by?: string | null;
  procurement_updated_at?: string | null;
  review_datetime: string | null;
  final_total: number;
  note: string | null;
  created_at: string;
  items: OrderItem[];
}

export interface PaymentRecord {
  id: string;
  user_id: string;
  customer_name?: string | null;
  card_number?: string;
  phone?: string | null;
  amount: number;
  payment_date: string;
  method: string;
  receipt_image_url: string;
  note: string | null;
  created_at: string;
}

export interface MissingItemRequest {
  id: string;
  user_id: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  card_number?: string;
  item_name: string;
  qty: number;
  specs: string;
  status: string;
  provided_product_id: string | null;
  provided_price: number | null;
  provided_product_title?: string | null;
  provided_product_image?: string | null;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  user_id?: string;
  customer_name?: string | null;
  phone?: string | null;
  title: string;
  message: string;
  sent_via_whatsapp: boolean;
  is_read?: boolean;
  created_at: string;
}

export interface WalletKpis {
  totalCapital: number;
  totalPurchaseSpent: number;
  totalCollected: number;
  availableCash: number;
  totalApprovedSales: number;
  totalReceivables: number;
  totalCurrentProfit: number;
}

export type InstallmentStatus = 'مسدد' | 'مدفوع جزئياً' | 'متأخر' | 'مستحق';

export interface InstallmentRow {
  index: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  remainingAmount: number;
  status: InstallmentStatus;
}

export interface InstallmentPlanSummary {
  planSeq: number;
  monthsCount: number;
  monthlyPercent: number;
  monthlyAmount: number;
  nextDueAmount: number;
  nextDueDate: string | null;
  scheduledTotal: number;
  paidAtScheduleStart: number;
  paidSinceScheduleStart: number;
  remainingBalance: number;
  startDate: string;
  firstDueDate: string;
  isCustomOverride: boolean;
  note: string | null;
  schedule: InstallmentRow[];
}

export interface UserLedgerRow {
  user_id: string;
  card_number: string;
  full_name: string | null;
  phone: string | null;
  is_active: boolean;
  total_debt: number;
  total_paid: number;
  remaining_balance: number;
  approved_orders_count?: number;
  payments_count?: number;
  created_at?: string;
  installmentPlan?: InstallmentPlanSummary;
}

export interface SystemColor {
  name: string;
  hex_code: string | null;
}

export interface SystemSettings {
  cardLength: number;
  defaultProfitPercent: number;
  supervisorWhatsapp: string;
}

export interface AuditLogItem {
  id: string;
  actor_id: string | null;
  actor_username: string | null;
  actor_name: string | null;
  actor_role: string;
  action_type: string;
  action_label: string;
  entity_type: string;
  entity_id: string | null;
  target_user_id: string | null;
  amount: number | null;
  details: string | null;
  created_at: string;
}

export interface StaffAccountRow {
  id: string;
  username: string;
  full_name: string | null;
  role: Exclude<UserRole, 'CUSTOMER'>;
  is_active: boolean;
  created_at: string;
}

export interface StaffPerformanceReport {
  staff: StaffAccountRow;
  period: {
    from: string | null;
    to: string | null;
  };
  summary: {
    totalActions: number;
    totalHandledAmount: number;
    rating: string;
    breakdown: Array<{
      actionLabel: string;
      count: number;
      totalAmount: number;
    }>;
  };
  logs: AuditLogItem[];
}
