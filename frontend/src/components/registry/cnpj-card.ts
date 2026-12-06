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

export function keepOrFill(current: string, next: string | null | undefined) {
  if (current.trim()) return current;
  return (next ?? "").trim();
}
