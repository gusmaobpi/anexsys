export type CnpjCard = {
  cnpj: string;
  legalName: string;
  tradeName: string | null;
  email: string | null;
  phone: string | null;
  postalCode: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  mainCnae: string | null;
  cnaeDescription: string | null;
  taxRegime: string | null;
  registrationStatus: string | null;
};

export function cnpjDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, 14);
}

export function isValidCnpj(value: string): boolean {
  if (!/^\d{14}$/.test(value) || /^(\d)\1{13}$/.test(value)) return false;
  const digits = value.split('').map(Number);
  const first = checkDigit(digits.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = checkDigit(digits.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return first === digits[12] && second === digits[13];
}

export function mapCnpjPayload(payload: Record<string, unknown>): CnpjCard {
  const legalName = text(payload.razao_social);
  if (!legalName) {
    throw new Error('A ficha do CNPJ não trouxe a razão social.');
  }
  const mei = payload.opcao_pelo_mei === true;
  const simples = payload.opcao_pelo_simples === true;
  const taxRegime = mei ? 'MEI' : simples ? 'Simples Nacional' : payload.opcao_pelo_simples === false ? 'Regime normal' : null;
  return {
    cnpj: cnpjDigits(String(payload.cnpj ?? '')),
    legalName,
    tradeName: text(payload.nome_fantasia),
    email: text(payload.email)?.toLowerCase() ?? null,
    phone: digits(payload.ddd_telefone_1).slice(0, 20) || null,
    postalCode: digits(payload.cep).slice(0, 8) || null,
    street: text(payload.logradouro),
    number: text(payload.numero),
    complement: text(payload.complemento),
    district: text(payload.bairro),
    city: text(payload.municipio),
    state: text(payload.uf)?.toUpperCase().slice(0, 2) ?? null,
    mainCnae: digits(payload.cnae_fiscal).slice(0, 10) || null,
    cnaeDescription: text(payload.cnae_fiscal_descricao),
    taxRegime,
    registrationStatus: text(payload.descricao_situacao_cadastral),
  };
}

function checkDigit(base: number[], weights: number[]): number {
  const sum = base.reduce((total, digit, index) => total + digit * weights[index], 0);
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

function text(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const trimmed = String(value).trim();
  return trimmed || null;
}

function digits(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '');
}
