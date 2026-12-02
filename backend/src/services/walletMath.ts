export interface WalletKpis {
  totalCapital: number;
  totalPurchaseSpent: number;
  totalCollected: number;
  availableCash: number;
  totalApprovedSales: number;
  totalReceivables: number;
  totalCurrentProfit: number;
}

/**
 * Pure financial KPI calculator matching exact Blueprint formulas:
 * 1. totalCapital = SUM(wallet_funding.amount)
 * 2. totalPurchaseSpent = SUM(order_items.purchase_price * order_items.qty) strictly for orders in status 'تم التجهيز'
 * 3. totalCollected = SUM(payments.amount)
 * 4. availableCash = totalCapital - totalPurchaseSpent + totalCollected
 * 5. totalReceivables = totalApprovedSales - totalCollected
 * 6. totalCurrentProfit = totalApprovedSales - totalPurchaseSpent
 */
export function computeWalletKpis(input: {
  totalCapital: number;
  totalPurchaseSpent: number;
  totalApprovedSales: number;
  totalCollected: number;
}): WalletKpis {
  const totalCapital = Math.round(Number(input.totalCapital) || 0);
  const totalPurchaseSpent = Math.round(Number(input.totalPurchaseSpent) || 0);
  const totalApprovedSales = Math.round(Number(input.totalApprovedSales) || 0);
  const totalCollected = Math.round(Number(input.totalCollected) || 0);

  return {
    totalCapital,
    totalPurchaseSpent,
    totalCollected,
    availableCash: totalCapital - totalPurchaseSpent + totalCollected,
    totalApprovedSales,
    totalReceivables: totalApprovedSales - totalCollected,
    totalCurrentProfit: totalApprovedSales - totalPurchaseSpent,
  };
}

export function formatIqd(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} د.ع`;
}
