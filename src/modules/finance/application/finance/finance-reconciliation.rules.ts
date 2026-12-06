export const ITAU_BANK_CODE = "341";

export const STATEMENT_ENTRY_KINDS = [
  "tarifa",
  "rendimento",
  "imposto",
  "transferencia",
  "recebimento_operadora",
  "outro",
] as const;

export type StatementEntryKind = (typeof STATEMENT_ENTRY_KINDS)[number];

export type StatementDirection = "in" | "out";

export type ParsedStatementLine = {
  lineNo: number;
  bankCode: string;
  agency: string;
  agencyDigit: string;
  account: string;
  accountDigit: string;
  postedOn: string;
  direction: StatementDirection;
  cents: number;
  historyCode: string;
  history: string;
  documentNo: string;
};

export type HistoryRule = {
  historyCode: string;
  direction: StatementDirection | "both";
  action: "match" | "generate";
  auto: boolean;
  toleranceDays: number;
};

export type MatchCandidate = {
  id: string;
  cents: number;
  direction: StatementDirection;
  postedOn: string;
};

export type MatchDecision = {
  lineNo: number;
  status: "matched" | "suggested" | "generated" | "ambiguous" | "pending";
  candidateId: string | null;
};

export function parseItauFebraban(content: string): ParsedStatementLine[] {
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);
  const header = lines.find((line) => line.length >= 8 && line[7] === "0");
  if (header && header.slice(0, 3) !== ITAU_BANK_CODE) {
    throw new Error("O leitor inicial aceita o extrato Febraban do Itaú, banco 341.");
  }
  const parsed: ParsedStatementLine[] = [];
  lines.forEach((raw, index) => {
    if (raw.length < 240 || raw[7] !== "3" || raw[13] !== "E") return;
    const line = raw.slice(0, 240);
    if (line.slice(0, 3) !== ITAU_BANK_CODE) return;
    const postedOn = febrabanDate(line.slice(142, 150));
    const cents = Number(line.slice(150, 168));
    const marker = line[168];
    if (!postedOn || !Number.isFinite(cents) || cents <= 0 || (marker !== "C" && marker !== "D")) return;
    parsed.push({
      lineNo: index + 1,
      bankCode: ITAU_BANK_CODE,
      agency: line.slice(52, 57).trim(),
      agencyDigit: line.slice(57, 58).trim(),
      account: line.slice(58, 70).trim(),
      accountDigit: line.slice(70, 71).trim(),
      postedOn,
      direction: marker === "C" ? "in" : "out",
      cents,
      historyCode: padHistory(line.slice(172, 176).trim()),
      history: line.slice(176, 201).trim(),
      documentNo: line.slice(201, 240).trim(),
    });
  });
  if (parsed.length === 0) throw new Error("O arquivo não tem lançamentos do segmento E do Itaú.");
  return parsed;
}

export function sameBankAccount(fileAgency: string, fileAccount: string, agency: string, account: string, fileAgencyDigit = "", fileAccountDigit = ""): boolean {
  const fileNumber = digits(fileAccount);
  const accountNumber = digits(account);
  const withDigit = digits(`${fileAccount}${fileAccountDigit}`);
  if (!fileNumber || (fileNumber !== accountNumber && withDigit !== accountNumber)) return false;
  const fileBranch = digits(fileAgency);
  const bankBranch = digits(agency);
  const branchWithDigit = digits(`${fileAgency}${fileAgencyDigit}`);
  return !fileBranch || !bankBranch || fileBranch === bankBranch || branchWithDigit === bankBranch;
}

export function decideStatementMatches(input: {
  lines: ParsedStatementLine[];
  movements: MatchCandidate[];
  rules: HistoryRule[];
}): MatchDecision[] {
  const used = new Set<string>();
  return input.lines.map((line) => {
    const rule = ruleFor(input.rules, line);
    if (rule?.action === "generate") return { lineNo: line.lineNo, status: "generated", candidateId: null };
    const tolerance = rule?.toleranceDays ?? 0;
    const candidates = input.movements.filter((movement) =>
      !used.has(movement.id)
      && movement.cents === line.cents
      && movement.direction === line.direction
      && daysApart(movement.postedOn, line.postedOn) <= tolerance,
    );
    if (candidates.length === 1) {
      used.add(candidates[0].id);
      return { lineNo: line.lineNo, status: rule?.auto === false ? "suggested" : "matched", candidateId: candidates[0].id };
    }
    return { lineNo: line.lineNo, status: candidates.length > 1 ? "ambiguous" : "pending", candidateId: null };
  });
}

export type CardSale = { id: string; cents: number; postedOn: string; nsu: string; authorization: string; provider: string };
export type CardStatementLine = { lineNo: number; cents: number; postedOn: string; nsu: string; authorization: string; provider: string; brand: string };

export function parseCardStatement(content: string): CardStatementLine[] {
  const rows = content.replace(/^\uFEFF/, "").split(/\r?\n/).map((row) => row.trim()).filter(Boolean);
  const separator = rows[0]?.includes(";") ? ";" : ",";
  const first = rows[0]?.toLowerCase() ?? "";
  const start = first.includes("nsu") || first.includes("valor") ? 1 : 0;
  const parsed: CardStatementLine[] = [];
  rows.slice(start).forEach((row, index) => {
    const cells = row.split(separator).map((cell) => cell.trim().replace(/^"|"$/g, ""));
    if (cells.length < 4) return;
    const postedOn = flexibleDate(cells[0]);
    const cents = moneyToCents(cells[3]);
    if (!postedOn || cents === null) return;
    parsed.push({
      lineNo: index + 1,
      postedOn,
      nsu: cells[1].replace(/\D/g, ""),
      authorization: cells[2].replace(/\s/g, ""),
      cents,
      provider: (cells[5] ?? "").trim().toLowerCase(),
      brand: (cells[4] ?? "").trim().slice(0, 30),
    });
  });
  if (parsed.length === 0) throw new Error("Informe a data, o NSU, a autorização e o valor de cada venda.");
  return parsed;
}

export function decideCardMatches(lines: CardStatementLine[], sales: CardSale[], toleranceDays: number): MatchDecision[] {
  const used = new Set<string>();
  return lines.map((line) => {
    const candidates = sales.filter((sale) => {
      if (used.has(sale.id) || sale.cents !== line.cents) return false;
      if (daysApart(sale.postedOn, line.postedOn) > toleranceDays) return false;
      if (line.provider && sale.provider && line.provider !== sale.provider) return false;
      const nsu = line.nsu && sale.nsu && line.nsu === sale.nsu;
      const authorization = line.authorization && sale.authorization && line.authorization.toUpperCase() === sale.authorization.toUpperCase();
      return Boolean(nsu || authorization);
    });
    if (candidates.length === 1) {
      used.add(candidates[0].id);
      return { lineNo: line.lineNo, status: "matched", candidateId: candidates[0].id };
    }
    return { lineNo: line.lineNo, status: candidates.length > 1 ? "ambiguous" : "pending", candidateId: null };
  });
}

function ruleFor(rules: HistoryRule[], line: ParsedStatementLine): HistoryRule | null {
  return rules.find((rule) => rule.historyCode === line.historyCode && rule.direction === line.direction)
    ?? rules.find((rule) => rule.historyCode === line.historyCode && rule.direction === "both")
    ?? null;
}

function febrabanDate(value: string): string | null {
  if (!/^\d{8}$/.test(value)) return null;
  const day = value.slice(0, 2);
  const month = value.slice(2, 4);
  const year = value.slice(4, 8);
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1) return null;
  return `${year}-${month}-${day}`;
}

function flexibleDate(value: string): string | null {
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return febrabanDate(`${iso[3]}${iso[2]}${iso[1]}`);
  const local = value.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (local) return febrabanDate(`${local[1]}${local[2]}${local[3]}`);
  return null;
}

function moneyToCents(value: string): number | null {
  const normalized = value.replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

function padHistory(value: string): string {
  return /^\d+$/.test(value) ? value.padStart(4, "0") : value;
}

function digits(value: string): string {
  return value.replace(/\D/g, "").replace(/^0+/, "");
}

function daysApart(left: string, right: string): number {
  const first = Date.parse(`${left.slice(0, 10)}T00:00:00Z`);
  const second = Date.parse(`${right.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(first) || !Number.isFinite(second)) return 999;
  return Math.abs(Math.round((first - second) / 86_400_000));
}
