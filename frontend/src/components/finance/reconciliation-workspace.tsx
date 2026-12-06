"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/providers/session-provider";
import { WorkspaceFlash, describeWorkspaceError } from "@/components/ui/workspace-flash";

type BankAccount = { id: string; name: string; bankName: string | null; agency: string | null; accountNumber: string | null; companyName: string };
type Rule = { id: string; historyCode: string; direction: string; action: string; entryKind: string; auto: boolean; toleranceDays: number };
type BankLine = { id: string; postedOn: string; direction: "in" | "out"; amount: string; cents: number; historyCode: string; history: string; status: string; note: string | null; titleNo: string | null };
type Movement = { id: string; titleNo: string; cents: string; direction: "in" | "out"; postedOn: string };
type BankBoard = { lines: BankLine[]; movements: Movement[]; statementCents: number; ledgerCents: number; differenceCents: number; read?: number; skipped?: number };
type CardLine = { id: string; postedOn: string; nsu: string; authorization: string; brand: string; provider: string; amount: string; cents: number; status: string; note: string | null; paymentId: string | null };
type CardSale = { id: string; cents: string; postedOn: string; nsu: string; authorization: string; provider: string; reference: string | null };
type CardBoard = { toleranceDays: number; lines: CardLine[]; sales: CardSale[]; read?: number; skipped?: number };
type Account = { id: string; code: string; name: string };
type Group = { id: string; name: string };
type Company = { id: string; chartModelId: string | null };

const KINDS = [
  ["tarifa", "Tarifa bancária"],
  ["rendimento", "Rendimento"],
  ["imposto", "Imposto"],
  ["transferencia", "Transferência"],
  ["recebimento_operadora", "Recebimento da operadora"],
  ["outro", "Outro"],
] as const;
const STATUS: Record<string, string> = { pending: "Pendente", suggested: "Aguardando confirmação", matched: "Conciliado", generated: "Gerado", ambiguous: "Valor repetido" };

function money(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function dateLabel(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  return day && month && year ? `${day}/${month}/${year}` : value;
}

async function readText(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file, "iso-8859-1");
  });
}

export function BankReconciliationScreen() {
  const { apiJson, hasAnyPermission, session } = useSession();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [bankAccountId, setBankAccountId] = useState("");
  const [branchId, setBranchId] = useState(session?.activeBranchId ?? "");
  const [rules, setRules] = useState<Rule[]>([]);
  const [board, setBoard] = useState<BankBoard>({ lines: [], movements: [], statementCents: 0, ledgerCents: 0, differenceCents: 0 });
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [chartAccounts, setChartAccounts] = useState<Account[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const canMaster = hasAnyPermission("finance.master");
  const canImport = hasAnyPermission("finance.statement.import");
  const canReconcile = hasAnyPermission("finance.reconcile");
  const branches = session?.branches ?? [];

  const load = useCallback(async () => {
    setAccounts(await apiJson<BankAccount[]>("/finance/reconciliation/banks"));
    setRules(await apiJson<Rule[]>("/finance/reconciliation/rules"));
    if (bankAccountId) setBoard(await apiJson<BankBoard>(`/finance/reconciliation/bank?bankAccountId=${bankAccountId}`));
  }, [apiJson, bankAccountId]);

  useEffect(() => { void load().catch((reason) => setError(describeWorkspaceError(reason, "A conciliação não abriu."))); }, [load]);
  useEffect(() => {
    if (!canMaster) return;
    void apiJson<Company[]>("/finance/companies").then(async (companies) => {
      const chartModelId = companies.find((company) => company.chartModelId)?.chartModelId;
      if (!chartModelId) return;
      setChartAccounts(await apiJson<Account[]>(`/finance/accounts?chartModelId=${chartModelId}`));
      setGroups(await apiJson<Group[]>(`/finance/groups?chartModelId=${chartModelId}`));
    }).catch(() => undefined);
  }, [apiJson, canMaster]);

  async function saveRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      setRules(await apiJson<Rule[]>("/finance/reconciliation/rules", {
        method: "POST",
        body: JSON.stringify({
          historyCode: String(form.get("historyCode") ?? ""),
          direction: String(form.get("direction") ?? "both"),
          action: String(form.get("action") ?? "match"),
          entryKind: String(form.get("entryKind") ?? "outro"),
          auto: form.get("auto") === "on",
          toleranceDays: Number(form.get("toleranceDays") ?? 0),
          financeGroupId: String(form.get("financeGroupId") ?? "") || undefined,
          ledgerAccountId: String(form.get("ledgerAccountId") ?? "") || undefined,
        }),
      }));
      setError(null);
      setMessage("Regra gravada para o extrato do Itaú.");
      formElement.reset();
    } catch (reason) {
      setError(describeWorkspaceError(reason, "A regra não foi gravada."));
    }
  }

  async function importFile(file: File) {
    if (!bankAccountId || !branchId) {
      setError("Escolha a conta corrente e a filial.");
      return;
    }
    try {
      const content = await readText(file);
      const result = await apiJson<BankBoard>("/finance/reconciliation/bank/import", {
        method: "POST",
        body: JSON.stringify({ bankAccountId, branchId, content, fileName: file.name }),
      });
      setBoard(result);
      setError(null);
      setMessage(`${result.read ?? 0} lançamentos lidos. ${result.skipped ?? 0} já estavam no extrato.`);
    } catch (reason) {
      setError(describeWorkspaceError(reason, "O extrato não foi lido."));
    }
  }

  async function confirm(line: BankLine) {
    try {
      const settlementId = choice[line.id];
      const path = settlementId ? `/finance/reconciliation/bank/lines/${line.id}/match` : `/finance/reconciliation/bank/lines/${line.id}/confirm`;
      const body = settlementId ? JSON.stringify({ settlementId }) : undefined;
      setBoard(await apiJson<BankBoard>(path, { method: "POST", body }));
      setError(null);
      setMessage("Conciliação confirmada no centavo.");
    } catch (reason) {
      setError(describeWorkspaceError(reason, "A conciliação não foi confirmada."));
    }
  }

  const sameValue = (line: BankLine) => board.movements.filter((movement) => Number(movement.cents) === line.cents && movement.direction === line.direction);

  return (
    <>
      {message ? <WorkspaceFlash message={message} /> : null}
      {error ? <WorkspaceFlash message={error} /> : null}
      <section className="mini-card">
        <p className="os-rule-banner">O leitor inicial entende o extrato Febraban do Itaú, banco 341. Informe aqui o código do histórico e o lançamento da tesouraria. A conciliação fecha quando o valor bate no centavo. Quem importa o extrato não confirma a conciliação, e quem liquidou o título também não.</p>
        {canMaster ? (
          <form className="form-grid" onSubmit={saveRule}>
            <label className="field"><span>Código do histórico</span><input name="historyCode" required maxLength={4} /></label>
            <label className="field"><span>Direção</span>
              <select name="direction" defaultValue="both"><option value="both">Entrada e saída</option><option value="in">Entrada</option><option value="out">Saída</option></select>
            </label>
            <label className="field"><span>Ação</span>
              <select name="action" defaultValue="match"><option value="match">Conciliar com pagar e receber</option><option value="generate">Gerar lançamento</option></select>
            </label>
            <label className="field"><span>Tipo na tesouraria</span>
              <select name="entryKind">{KINDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
            </label>
            <label className="field"><span>Tolerância em dias</span><input name="toleranceDays" type="number" min={0} max={5} defaultValue={0} /></label>
            <label className="field"><span>Confirmação</span>
              <select name="auto" defaultValue="on"><option value="on">Automática no centavo único</option><option value="off">Sempre pedir confirmação</option></select>
            </label>
            <label className="field"><span>Grupo</span>
              <select name="financeGroupId"><option value="">Opcional</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select>
            </label>
            <label className="field"><span>Conta contábil</span>
              <select name="ledgerAccountId"><option value="">Opcional</option>{chartAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} {account.name}</option>)}</select>
            </label>
            <button className="button" type="submit">Gravar regra</button>
          </form>
        ) : null}
        {rules.length > 0 ? (
          <table className="data-table">
            <thead><tr><th>Código</th><th>Direção</th><th>Ação</th><th>Lançamento</th><th>Dias</th><th>Confirmação</th></tr></thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.id}>
                  <td>{rule.historyCode}</td>
                  <td>{rule.direction === "in" ? "Entrada" : rule.direction === "out" ? "Saída" : "Entrada e saída"}</td>
                  <td>{rule.action === "generate" ? "Gerar" : "Conciliar"}</td>
                  <td>{KINDS.find(([value]) => value === rule.entryKind)?.[1] ?? rule.entryKind}</td>
                  <td>{rule.toleranceDays}</td>
                  <td>{rule.auto ? "Automática" : "Manual"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p>Nenhum código do Itaú foi informado ainda.</p>}
      </section>
      <section className="mini-card">
        <div className="form-grid">
          <label className="field"><span>Conta corrente</span>
            <select value={bankAccountId} onChange={(event) => setBankAccountId(event.target.value)}>
              <option value="">Escolha</option>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.companyName} · {account.name} {account.agency ?? ""} {account.accountNumber ?? ""}</option>)}
            </select>
          </label>
          <label className="field"><span>Filial</span>
            <select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
              <option value="">Escolha</option>
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.label}</option>)}
            </select>
          </label>
          {canImport ? <label className="field"><span>Extrato Febraban</span><input type="file" accept=".txt,.ret,.rem" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); }} /></label> : null}
        </div>
        <p>Extrato {money(board.statementCents)} · Tesouraria {money(board.ledgerCents)} · Diferença {money(board.differenceCents)}</p>
        <table className="data-table">
          <thead><tr><th>Data</th><th>Histórico</th><th>Direção</th><th>Valor</th><th>Situação</th><th></th></tr></thead>
          <tbody>
            {board.lines.map((line) => (
              <tr key={line.id}>
                <td>{dateLabel(line.postedOn)}</td>
                <td>{line.historyCode} {line.history}</td>
                <td>{line.direction === "in" ? "Entrada" : "Saída"}</td>
                <td>{money(line.cents)}</td>
                <td>{STATUS[line.status] ?? line.status}{line.titleNo ? ` · ${line.titleNo}` : ""}{line.note ? ` · ${line.note}` : ""}</td>
                <td>
                  {canReconcile && line.status !== "matched" && line.status !== "generated" ? (
                    <>
                      {sameValue(line).length > 0 ? (
                        <select value={choice[line.id] ?? ""} onChange={(event) => setChoice({ ...choice, [line.id]: event.target.value })}>
                          <option value="">Sugestão</option>
                          {sameValue(line).map((movement) => <option key={movement.id} value={movement.id}>{movement.titleNo} · {dateLabel(movement.postedOn)}</option>)}
                        </select>
                      ) : null}
                      <button className="button-secondary" type="button" onClick={() => void confirm(line)}>Conciliar</button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

export function CardReconciliationScreen() {
  const { apiJson, hasAnyPermission, session } = useSession();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [branchId, setBranchId] = useState(session?.activeBranchId ?? "");
  const [board, setBoard] = useState<CardBoard>({ toleranceDays: 1, lines: [], sales: [] });
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [days, setDays] = useState("1");
  const canMaster = hasAnyPermission("finance.master");
  const canImport = hasAnyPermission("finance.statement.import");
  const canReconcile = hasAnyPermission("finance.reconcile");
  const branches = session?.branches ?? [];

  const load = useCallback(async () => {
    if (!branchId) return;
    const next = await apiJson<CardBoard>(`/finance/reconciliation/card?branchId=${branchId}`);
    setBoard(next);
    setDays(String(next.toleranceDays));
  }, [apiJson, branchId]);
  useEffect(() => { void load().catch((reason) => setError(describeWorkspaceError(reason, "A conciliação do cartão não abriu."))); }, [load]);

  async function saveDays(event: FormEvent) {
    event.preventDefault();
    try {
      const saved = await apiJson<{ toleranceDays: number }>("/finance/reconciliation/card/settings", { method: "PUT", body: JSON.stringify({ toleranceDays: Number(days) }) });
      setBoard({ ...board, toleranceDays: saved.toleranceDays });
      setError(null);
      setMessage("Tolerância da operadora gravada.");
    } catch (reason) {
      setError(describeWorkspaceError(reason, "A tolerância não foi gravada."));
    }
  }

  async function importFile(file: File) {
    if (!branchId) {
      setError("Escolha a filial.");
      return;
    }
    try {
      const content = await readText(file);
      const result = await apiJson<CardBoard>("/finance/reconciliation/card/import", { method: "POST", body: JSON.stringify({ branchId, content }) });
      setBoard(result);
      setError(null);
      setMessage(`${result.read ?? 0} vendas lidas. ${result.skipped ?? 0} já estavam no arquivo.`);
    } catch (reason) {
      setError(describeWorkspaceError(reason, "O arquivo da operadora não foi lido."));
    }
  }

  async function confirm(line: CardLine) {
    const paymentId = choice[line.id] || line.paymentId;
    if (!paymentId) {
      setError("Escolha a venda do AnexSys com o mesmo valor.");
      return;
    }
    try {
      setBoard(await apiJson<CardBoard>(`/finance/reconciliation/card/lines/${line.id}/match`, { method: "POST", body: JSON.stringify({ paymentId }) }));
      setError(null);
      setMessage("Venda de cartão conciliada no centavo.");
    } catch (reason) {
      setError(describeWorkspaceError(reason, "A venda não foi conciliada."));
    }
  }

  return (
    <>
      {message ? <WorkspaceFlash message={message} /> : null}
      {error ? <WorkspaceFlash message={error} /> : null}
      <section className="mini-card">
        <p className="os-rule-banner">A conciliação usa as vendas de cartão de crédito já registradas no AnexSys. O arquivo da operadora traz data, NSU, autorização, valor, bandeira e operadora. O valor fecha no centavo pelo NSU ou pela autorização. Quem registrou a venda não confirma o arquivo.</p>
        <p>Colunas do arquivo: data;nsu;autorizacao;valor;bandeira;operadora. A Cielo, a Stone e o PagBank usam este mesmo arquivo até chegar o layout de cada uma.</p>
        {canMaster ? (
          <form className="form-grid" onSubmit={saveDays}>
            <label className="field"><span>Tolerância em dias</span><input type="number" min={0} max={5} value={days} onChange={(event) => setDays(event.target.value)} /></label>
            <button className="button" type="submit">Gravar tolerância</button>
          </form>
        ) : null}
      </section>
      <section className="mini-card">
        <div className="form-grid">
          <label className="field"><span>Filial</span>
            <select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
              <option value="">Escolha</option>
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.label}</option>)}
            </select>
          </label>
          {canImport ? <label className="field"><span>Arquivo da operadora</span><input type="file" accept=".csv,.txt" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); }} /></label> : null}
        </div>
        <table className="data-table">
          <thead><tr><th>Data</th><th>NSU</th><th>Autorização</th><th>Bandeira</th><th>Valor</th><th>Situação</th><th></th></tr></thead>
          <tbody>
            {board.lines.map((line) => (
              <tr key={line.id}>
                <td>{dateLabel(line.postedOn)}</td>
                <td>{line.nsu}</td>
                <td>{line.authorization}</td>
                <td>{line.brand} {line.provider}</td>
                <td>{money(line.cents)}</td>
                <td>{STATUS[line.status] ?? line.status}{line.note ? ` · ${line.note}` : ""}</td>
                <td>
                  {canReconcile && line.status !== "matched" ? (
                    <>
                      <select value={choice[line.id] ?? ""} onChange={(event) => setChoice({ ...choice, [line.id]: event.target.value })}>
                        <option value="">Venda do AnexSys</option>
                        {board.sales.filter((sale) => Number(sale.cents) === line.cents).map((sale) => (
                          <option key={sale.id} value={sale.id}>{sale.nsu || sale.authorization} · {sale.reference ?? dateLabel(sale.postedOn)}</option>
                        ))}
                      </select>
                      <button className="button-secondary" type="button" onClick={() => void confirm(line)}>Conciliar</button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
