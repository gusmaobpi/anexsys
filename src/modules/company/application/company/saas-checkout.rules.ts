export const SAAS_RESOURCES = [
  "Ordem de serviço, medidas e cadastro de clientes",
  "Produção, sacola, sala e leitura do QR",
  "Qualidade e expedição",
  "Financeiro, com contas a pagar e a receber, contratos, tesouraria e conciliação",
  "Estoque, compras e cotação",
  "Pagamento da ordem em Pix, cartão e maquininha",
  "Cadastro fiscal, com certificado e escolha do ambiente",
] as const;

export const SAAS_SELLER = "BPI Governança";
export const SAAS_MONTHS = 12;
export const SAAS_TRIAL_DAYS = 30;
export const SAAS_LOGIN_HOST = "meu.anexsys.com.br";

export function addCalendarDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function normalizeEstablishmentCode(value: string): string {
  const code = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase();
  if (!/^[A-Z][A-Z0-9]{2,19}$/.test(code)) {
    throw new Error("O código do estabelecimento tem de 3 a 20 letras e números, e começa com letra.");
  }
  return code;
}

export function installmentPlan(annualCents: number, count: number) {
  if (!Number.isInteger(annualCents) || annualCents <= 0) {
    throw new Error("O valor anual do AnexSys ainda não foi publicado.");
  }
  if (!Number.isInteger(count) || count < 1 || count > SAAS_MONTHS) {
    throw new Error("O parcelamento vai de 1 a 12 vezes, sem juros.");
  }
  const installmentCents = Math.floor(annualCents / count);
  const remainder = annualCents - installmentCents * count;
  return {
    count,
    installmentCents,
    lastInstallmentCents: installmentCents + remainder,
    annualCents,
  };
}

export function accumulatedPercent(monthlyPercents: number[]): number {
  const factor = monthlyPercents.reduce((total, month) => total * (1 + (Number.isFinite(month) ? month : 0) / 100), 1);
  return Math.round((factor - 1) * 10000) / 100;
}

export function renewalCents(annualCents: number, ipcaPercent: number, igpmPercent: number): number {
  const rates = [ipcaPercent, igpmPercent].filter((rate) => Number.isFinite(rate));
  const chosen = rates.length > 0 ? Math.min(...rates) : 0;
  return Math.round(annualCents * (1 + chosen / 100));
}

export function validCpf(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 11 || /^(\d)\1+$/.test(digits)) return false;
  const numbers = digits.split("").map(Number);
  const first = checkDigit(numbers, 10);
  const second = checkDigit(numbers, 11);
  return first === numbers[9] && second === numbers[10];
}

export function validCnpj(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 14 || /^(\d)\1+$/.test(digits)) return false;
  const numbers = digits.split("").map(Number);
  const first = cnpjDigit(numbers, 12);
  const second = cnpjDigit(numbers, 13);
  return first === numbers[12] && second === numbers[13];
}

export function temporaryPassword(draw: () => number = Math.random): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 10 }, () => alphabet[Math.floor(draw() * alphabet.length) % alphabet.length]).join("");
}

function checkDigit(numbers: number[], weightStart: number): number {
  const sum = numbers.slice(0, weightStart - 1).reduce((total, digit, index) => total + digit * (weightStart - index), 0);
  const rest = (sum * 10) % 11;
  return rest === 10 ? 0 : rest;
}

function cnpjDigit(numbers: number[], length: number): number {
  const weights = length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((total, weight, index) => total + numbers[index] * weight, 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}
