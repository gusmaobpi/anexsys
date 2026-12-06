export type RetentionRates = {
  irrf: number;
  csrf: number;
  iss: number;
  inss: number;
};

export function money(value: number): string {
  if (!Number.isFinite(value)) return "0.00";
  return (Math.round(value * 100) / 100).toFixed(2);
}

export function retentionAmount(gross: number, rates: RetentionRates): number {
  if (!(gross > 0)) return 0;
  const percent = [rates.irrf, rates.csrf, rates.iss, rates.inss].reduce(
    (sum, rate) => sum + (Number.isFinite(rate) && rate > 0 ? rate : 0),
    0,
  );
  if (!(percent > 0)) return 0;
  return Math.round(gross * percent) / 100;
}

export function addMonths(isoDate: string, months: number): string {
  const [year, month, day] = isoDate.slice(0, 10).split("-").map(Number);
  const base = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), Math.min(day, lastDay)));
  return clamped.toISOString().slice(0, 10);
}

export function installmentDates(start: string, end: string | null, today: string): string[] {
  const origin = start.slice(0, 10);
  const horizon = end ?? addMonths(today > origin ? today : origin, 11);
  const dates: string[] = [];
  for (let index = 0; index < 120; index += 1) {
    const cursor = addMonths(origin, index);
    if (cursor > horizon) break;
    if (end && cursor > end) break;
    dates.push(cursor);
  }
  return dates;
}
