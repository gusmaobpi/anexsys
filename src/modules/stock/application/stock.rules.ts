export function dailyConsumption(monthly: number): number {
  if (!Number.isFinite(monthly) || monthly <= 0) return 0;
  return monthly / 30;
}

export function reorderPoint(monthly: number, leadTimeDays: number, minimum: number): number {
  const lead = Number.isFinite(leadTimeDays) && leadTimeDays > 0 ? leadTimeDays : 0;
  const floor = Number.isFinite(minimum) && minimum > 0 ? minimum : 0;
  return dailyConsumption(monthly) * lead + floor;
}

export function purchaseSuggestion(point: number, onHand: number, onOrder: number): number {
  const raw = point - onHand - onOrder;
  if (!(raw > 0)) return 0;
  return Math.ceil(raw - 1e-9);
}

export function movementAverage(monthTotals: number[]): number | null {
  const months = monthTotals.filter((value) => Number.isFinite(value) && value > 0);
  if (months.length === 0) return null;
  return months.reduce((sum, value) => sum + value, 0) / months.length;
}

export function formatQuantity(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value * 10000) / 10000;
  return String(rounded);
}

export function purchaseMessage(input: {
  branchName: string;
  supplierName: string;
  lines: Array<{ name: string; quantity: number; unit: string }>;
  quoteUrl?: string | null;
}): string {
  const lines = input.lines
    .map((line) => `- ${line.name}: ${formatQuantity(line.quantity)} ${line.unit}`.trim())
    .join("\n");
  const link = input.quoteUrl ? `\n\nPreencha o preço em ${input.quoteUrl}` : "";
  return `Pedido de compra\nFilial: ${input.branchName}\nFornecedor: ${input.supplierName}\n\n${lines}${link}`;
}

export function whatsappPurchaseUrl(phone: string, message: string): string | null {
  let digits = phone.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 13) return null;
  if (!digits.startsWith("55") && (digits.length === 10 || digits.length === 11)) digits = `55${digits}`;
  if (digits.length < 12 || digits.length > 13) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
