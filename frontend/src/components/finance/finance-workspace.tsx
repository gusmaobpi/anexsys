"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { getWorkspaceBasePath } from "@/components/app-shell/workspace-manager-store";
import { useWorkspacePane } from "@/components/app-shell/workspace-pane";
import { useWorkspaceRegistration } from "@/components/app-shell/workspace-manager";
import { useSession } from "@/components/providers/session-provider";
import { BankReconciliationScreen, CardReconciliationScreen } from "@/components/finance/reconciliation-workspace";
import { WorkspaceFlash, describeWorkspaceError } from "@/components/ui/workspace-flash";

type ApiJson = <T>(path: string, init?: RequestInit) => Promise<T>;
type Branch = { id: string; label: string; companyId?: string | null };
type Title = {
  id: string; titleNo: string; partyName: string | null; issueDate: string; dueDate: string;
  amount: string; retentionAmount: string; balance: string; fiscalDocumentNo: string | null;
  status: string; memo: string | null; journalStatus: string; groupName: string | null;
};
type Bank = { id: string; name: string };
type Supplier = { id: string; name: string };
type Company = { id: string; legalName: string; chartModelId: string | null };
type Chart = { id: string; code: string; name: string };
type Account = { id: string; code: string; name: string; nature: string; costCenterRule: string; analytical: boolean; referentialCode: string | null };
type Group = { id: string; kind: string; name: string; cashflowName: string; resultCode: string; irrfRate: string; csrfRate: string; issRate: string; inssRate: string };
type ExpenseType = { id: string; name: string; valueKind: string };
type Contract = { id: string; contractNo: string; supplierName: string; expenseName: string; valueKind: string; amount: string | null; startsOn: string; endsOn: string | null; indexKind: string; indexPercent: string; renewal: string; status: string; renewalDue: boolean };

const TITLES: Record<string, string> = {
  "/finance/payables": "Contas a pagar",
  "/finance/receivables": "Contas a receber",
  "/finance/contracts": "Contratos",
  "/finance/treasury": "Tesouraria",
  "/finance/bank-reconciliation": "Conciliação de Conta corrente",
  "/finance/card-reconciliation": "Conciliação de Cartão de crédito",
  "/finance/groups": "Grupos de receitas e despesas",
  "/finance/expense-types": "Tipos de despesa",
  "/finance/chart": "Plano de contas",
  "/finance/banks": "Contas correntes",
  "/finance/partners": "Vínculo contábil",
  "/fiscal/efd": "EFD Contribuições",
  "/fiscal/ecd": "ECD",
  "/fiscal/ecf": "ECF",
};
const STATUS: Record<string, string> = { open: "Aberto", to_complete: "A complementar", partial: "Parcial", settled: "Liquidado", cancelled: "Cancelado" };
const NATURE: Record<string, string> = { asset: "Ativo", liability: "Passivo", equity: "Patrimônio líquido", revenue: "Receita", expense: "Despesa" };

function money(value: string | number) {
  return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function FinanceWorkspace() {
  const pane = useWorkspacePane();
  const path = getWorkspaceBasePath(pane?.pathname ?? "/finance/payables");
  const { apiJson, hasAnyPermission, session } = useSession();
  const branches = (session?.branches ?? []) as Branch[];
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useWorkspaceRegistration({ label: TITLES[path] ?? "Financeiro", subtitle: "Financeiro" });
  const shared = { apiJson, branches, branchId: session?.activeBranchId ?? "", canMaster: hasAnyPermission("finance.master"), canSettle: hasAnyPermission("finance.settle"), canReconcile: hasAnyPermission("finance.reconcile"), canLaunch: hasAnyPermission("finance.ap.write"), onError: setError, onMessage: setMessage };
  const screen = path === "/finance/receivables" ? <TitlesScreen {...shared} direction="receivable" />
    : path === "/finance/contracts" ? <ContractsScreen {...shared} />
    : path === "/finance/treasury" ? <TreasuryScreen {...shared} />
    : path === "/finance/bank-reconciliation" ? <BankReconciliationScreen />
    : path === "/finance/card-reconciliation" ? <CardReconciliationScreen />
    : path === "/finance/groups" ? <GroupsScreen {...shared} />
    : path === "/finance/expense-types" ? <ExpenseTypesScreen {...shared} />
    : path === "/finance/chart" ? <ChartScreen {...shared} />
    : path === "/finance/banks" ? <BanksScreen {...shared} />
    : path === "/finance/partners" ? <PartnersScreen {...shared} />
    : path === "/fiscal/efd" || path === "/fiscal/ecd" || path === "/fiscal/ecf" ? <ObligationScreen {...shared} kind={path.split("/").pop() ?? "efd"} />
    : <TitlesScreen {...shared} direction="payable" />;
  return (
    <>
      {message ? <WorkspaceFlash message={message} /> : null}
      {error ? <WorkspaceFlash message={error} /> : null}
      {screen}
    </>
  );
}

type Shared = {
  apiJson: ApiJson;
  branches: Branch[];
  branchId: string;
  canMaster: boolean;
  canSettle: boolean;
  canReconcile: boolean;
  canLaunch: boolean;
  onError: (value: string | null) => void;
  onMessage: (value: string | null) => void;
};

function BranchField({ branches, branchId, onBranch }: { branches: Branch[]; branchId: string; onBranch: (id: string) => void }) {
  return (
    <label className="field">
      <span>Filial</span>
      <select value={branchId} onChange={(event) => onBranch(event.target.value)}>
        <option value="">Escolha</option>
        {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.label}</option>)}
      </select>
    </label>
  );
}

function TitlesScreen({ apiJson, branches, branchId: initialBranch, direction, canSettle, canLaunch, onError, onMessage }: Shared & { direction: "receivable" | "payable" }) {
  const [branchId, setBranchId] = useState(initialBranch);
  const [rows, setRows] = useState<Title[]>([]);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [bankId, setBankId] = useState("");
  const [amount, setAmount] = useState<Record<string, string>>({});
  const companyId = branches.find((branch) => branch.id === branchId)?.companyId ?? "";
  const load = useCallback(async () => {
    if (!branchId) return;
    const path = direction === "receivable" ? "receivables" : "payables";
    setRows(await apiJson<Title[]>(`/finance/${path}?branchId=${branchId}`));
    if (companyId) setBanks(await apiJson<Bank[]>(`/finance/banks?companyId=${companyId}`).catch(() => []));
  }, [apiJson, branchId, companyId, direction]);
  useEffect(() => { void load().catch((reason) => onError(describeWorkspaceError(reason, "Os títulos não abriram."))); }, [load, onError]);
  async function settle(id: string, balance: string) {
    try {
      await apiJson(`/finance/titles/${id}/settle`, { method: "POST", body: JSON.stringify({ bankAccountId: bankId, amount: Number(amount[id] || balance) }) });
      onError(null);
      onMessage("Título liquidado na conta corrente.");
      await load();
    } catch (reason) {
      onError(describeWorkspaceError(reason, "A liquidação não concluiu."));
    }
  }
  async function complete(id: string) {
    try {
      await apiJson(`/finance/titles/${id}/complete`, { method: "POST", body: JSON.stringify({ amount: Number(amount[id] || 0) }) });
      onError(null);
      onMessage("Valor da conta gravado no título.");
      await load();
    } catch (reason) {
      onError(describeWorkspaceError(reason, "O valor não foi gravado."));
    }
  }
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">{direction === "receivable" ? "Contas a receber" : "Contas a pagar"}</h2>
      <BranchField branches={branches} branchId={branchId} onBranch={setBranchId} />
      <p className="os-rule-banner">{direction === "receivable" ? "O número do título é o número da OS. Documento Fiscal recebe a NFS-e." : "O pedido aprovado e o contrato entram aqui. Documento Fiscal recebe a nota de entrada."}</p>
      {canSettle ? (
        <label className="field">
          <span>Conta corrente da liquidação</span>
          <select value={bankId} onChange={(event) => setBankId(event.target.value)}>
            <option value="">Escolha</option>
            {banks.map((bank) => <option key={bank.id} value={bank.id}>{bank.name}</option>)}
          </select>
        </label>
      ) : null}
      <div className="data-table-wrapper">
        <table className="data-table">
          <thead><tr><th>Título</th><th>{direction === "receivable" ? "Cliente" : "Fornecedor"}</th><th>Vencimento</th><th>Valor</th><th>Saldo</th><th>Documento fiscal</th><th>Situação</th><th></th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.titleNo}</td>
                <td>{row.partyName || "—"}</td>
                <td>{String(row.dueDate).slice(0, 10)}</td>
                <td>{money(row.amount)}</td>
                <td>{money(row.balance)}</td>
                <td>{row.fiscalDocumentNo || "—"}</td>
                <td>{STATUS[row.status] ?? row.status}</td>
                <td>
                  {row.status === "to_complete" && canLaunch ? (
                    <div className="button-row">
                      <input value={amount[row.id] ?? ""} onChange={(event) => setAmount((current) => ({ ...current, [row.id]: event.target.value }))} placeholder="Valor da conta" />
                      <button className="button-secondary" type="button" onClick={() => void complete(row.id)}>Completar</button>
                    </div>
                  ) : null}
                  {canSettle && (row.status === "open" || row.status === "partial") ? (
                    <div className="button-row">
                      <input value={amount[row.id] ?? ""} onChange={(event) => setAmount((current) => ({ ...current, [row.id]: event.target.value }))} placeholder={money(row.balance)} />
                      <button className="button-secondary" type="button" onClick={() => void settle(row.id, row.balance)}>Liquidar</button>
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 ? <p className="os-rule-banner">Nenhum título nesta filial. Ligue o financeiro em Módulos para a OS e o pedido passarem a gerar título.</p> : null}
    </section>
  );
}

function ContractsScreen({ apiJson, branches, branchId: initialBranch, canLaunch, onError, onMessage }: Shared) {
  const [branchId, setBranchId] = useState(initialBranch);
  const [rows, setRows] = useState<Contract[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [types, setTypes] = useState<ExpenseType[]>([]);
  const [form, setForm] = useState({ supplierId: "", expenseTypeId: "", amount: "", startsOn: "", endsOn: "", indexKind: "ipca", indexPercent: "0", renewal: "notice" });
  const load = useCallback(async () => {
    const [nextTypes, nextSuppliers] = await Promise.all([
      apiJson<ExpenseType[]>("/finance/expense-types"),
      apiJson<Supplier[]>("/stock/suppliers"),
    ]);
    setTypes(nextTypes);
    setSuppliers(nextSuppliers);
    if (branchId) setRows(await apiJson<Contract[]>(`/finance/contracts?branchId=${branchId}`));
  }, [apiJson, branchId]);
  useEffect(() => { void load().catch((reason) => onError(describeWorkspaceError(reason, "Os contratos não abriram."))); }, [load, onError]);
  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await apiJson("/finance/contracts", { method: "POST", body: JSON.stringify({ ...form, branchId, amount: form.amount ? Number(form.amount) : undefined, indexPercent: Number(form.indexPercent), endsOn: form.endsOn || undefined }) });
      onError(null);
      onMessage("Contrato gravado. As parcelas entraram no contas a pagar.");
      await load();
    } catch (reason) {
      onError(describeWorkspaceError(reason, "O contrato não foi gravado."));
    }
  }
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">Contratos</h2>
      <BranchField branches={branches} branchId={branchId} onBranch={setBranchId} />
      <p className="os-rule-banner">Sem data final, o sistema mantém doze meses à frente. Valor variável nasce a complementar. O índice informado reajusta na data, por aviso ou automático.</p>
      {canLaunch ? (
        <form className="form-grid" onSubmit={save}>
          <label className="field"><span>Fornecedor</span><select value={form.supplierId} onChange={(event) => setForm({ ...form, supplierId: event.target.value })} required><option value="">Escolha</option>{suppliers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="field"><span>Tipo de despesa</span><select value={form.expenseTypeId} onChange={(event) => setForm({ ...form, expenseTypeId: event.target.value })} required><option value="">Escolha</option>{types.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.valueKind === "fixed" ? "fixo" : "variável"}</option>)}</select></label>
          <label className="field"><span>Valor fixo</span><input value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label>
          <label className="field"><span>Início</span><input type="date" value={form.startsOn} onChange={(event) => setForm({ ...form, startsOn: event.target.value })} required /></label>
          <label className="field"><span>Fim</span><input type="date" value={form.endsOn} onChange={(event) => setForm({ ...form, endsOn: event.target.value })} /></label>
          <label className="field"><span>Índice</span><select value={form.indexKind} onChange={(event) => setForm({ ...form, indexKind: event.target.value })}><option value="ipca">IPCA</option><option value="igpm">IGP-M</option><option value="inpc">INPC</option><option value="percent">Percentual</option></select></label>
          <label className="field"><span>Percentual do período</span><input value={form.indexPercent} onChange={(event) => setForm({ ...form, indexPercent: event.target.value })} /></label>
          <label className="field"><span>Renovação</span><select value={form.renewal} onChange={(event) => setForm({ ...form, renewal: event.target.value })}><option value="notice">Aviso</option><option value="automatic">Automática</option></select></label>
          <div className="button-row"><button className="button" type="submit">Gravar contrato</button></div>
        </form>
      ) : null}
      <div className="data-table-wrapper">
        <table className="data-table">
          <thead><tr><th>Contrato</th><th>Fornecedor</th><th>Despesa</th><th>Valor</th><th>Prazo</th><th>Índice</th><th>Renovação</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.contractNo}</td>
                <td>{row.supplierName}</td>
                <td>{row.expenseName}</td>
                <td>{row.valueKind === "variable" ? "Variável" : money(row.amount ?? 0)}</td>
                <td>{String(row.startsOn).slice(0, 10)}{row.endsOn ? ` a ${String(row.endsOn).slice(0, 10)}` : " · sem vigência"}</td>
                <td>{row.indexKind.toUpperCase()} {row.indexPercent}%</td>
                <td>{row.renewal === "automatic" ? "Automática" : "Aviso"}{row.renewalDue ? " · vence agora" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TreasuryScreen({ apiJson, branches, branchId: initialBranch, canReconcile, onError }: Shared) {
  const [branchId, setBranchId] = useState(initialBranch);
  const [view, setView] = useState<{ expected: Array<{ titleNo: string; direction: string; dueDate: string; balance: string; cashflowName: string | null }>; actual: Array<{ titleNo: string; direction: string; amount: string; settledAt: string; settlementId: string; reconciledAt: string | null; bankName: string | null; cashflowName: string | null }> }>({ expected: [], actual: [] });
  const load = useCallback(async () => {
    if (!branchId) return;
    setView(await apiJson(`/finance/treasury?branchId=${branchId}`));
  }, [apiJson, branchId]);
  useEffect(() => { void load().catch((reason) => onError(describeWorkspaceError(reason, "A tesouraria não abriu."))); }, [load, onError]);
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">Tesouraria</h2>
      <BranchField branches={branches} branchId={branchId} onBranch={setBranchId} />
      <h3>Previsto</h3>
      <div className="data-table-wrapper">
        <table className="data-table">
          <thead><tr><th>Título</th><th>Fluxo</th><th>Vencimento</th><th>Saldo</th></tr></thead>
          <tbody>{view.expected.map((row) => <tr key={`${row.titleNo}-${row.dueDate}`}><td>{row.titleNo}</td><td>{row.cashflowName || (row.direction === "receivable" ? "Entrada" : "Saída")}</td><td>{String(row.dueDate).slice(0, 10)}</td><td>{money(row.balance)}</td></tr>)}</tbody>
        </table>
      </div>
      <h3>Realizado</h3>
      <div className="data-table-wrapper">
        <table className="data-table">
          <thead><tr><th>Título</th><th>Fluxo</th><th>Conta</th><th>Valor</th><th>Quando</th><th></th></tr></thead>
          <tbody>{view.actual.map((row) => <tr key={row.settlementId}><td>{row.titleNo}</td><td>{row.cashflowName || (row.direction === "receivable" ? "Entrada" : "Saída")}</td><td>{row.bankName || "—"}</td><td>{money(row.amount)}</td><td>{new Date(row.settledAt).toLocaleString("pt-BR")}</td><td>{canReconcile && !row.reconciledAt ? <button className="button-secondary" type="button" onClick={() => void apiJson(`/finance/settlements/${row.settlementId}/reconcile`, { method: "POST" }).then(load).catch((reason) => onError(describeWorkspaceError(reason, "A conciliação não concluiu.")))}>Conciliar</button> : row.reconciledAt ? "Conciliado" : ""}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

function ExpenseTypesScreen({ apiJson, canMaster, onError, onMessage }: Shared) {
  const [rows, setRows] = useState<ExpenseType[]>([]);
  const [name, setName] = useState("");
  const [valueKind, setValueKind] = useState("fixed");
  const load = useCallback(async () => setRows(await apiJson<ExpenseType[]>("/finance/expense-types")), [apiJson]);
  useEffect(() => { void load().catch((reason) => onError(describeWorkspaceError(reason, "Os tipos de despesa não abriram."))); }, [load, onError]);
  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await apiJson("/finance/expense-types", { method: "POST", body: JSON.stringify({ name, valueKind }) });
      setName("");
      onMessage("Tipo de despesa gravado.");
      await load();
    } catch (reason) {
      onError(describeWorkspaceError(reason, "O tipo não foi gravado."));
    }
  }
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">Tipos de despesa</h2>
      <p className="os-rule-banner">Energia, água e telefone costumam ser variáveis. Aluguel e manutenção fixa copiam o valor para cada parcela.</p>
      {canMaster ? <form className="form-grid" onSubmit={save}><label className="field"><span>Nome</span><input value={name} onChange={(event) => setName(event.target.value)} required /></label><label className="field"><span>Valor</span><select value={valueKind} onChange={(event) => setValueKind(event.target.value)}><option value="fixed">Fixo</option><option value="variable">Variável</option></select></label><div className="button-row"><button className="button" type="submit">Gravar</button></div></form> : null}
      <ul>{rows.map((row) => <li key={row.id}>{row.name} · {row.valueKind === "fixed" ? "fixo" : "variável"}</li>)}</ul>
    </section>
  );
}

function ChartScreen({ apiJson, canMaster, onError, onMessage }: Shared) {
  const [models, setModels] = useState<Chart[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [chartId, setChartId] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [account, setAccount] = useState({ code: "", name: "", nature: "expense", costCenterRule: "optional", analytical: true, referentialCode: "" });
  const loadModels = useCallback(async () => {
    const [nextModels, nextCompanies] = await Promise.all([apiJson<Chart[]>("/finance/chart-models"), apiJson<Company[]>("/finance/companies")]);
    setModels(nextModels);
    setCompanies(nextCompanies);
    setChartId((current) => current || nextModels[0]?.id || "");
  }, [apiJson]);
  useEffect(() => { void loadModels().catch((reason) => onError(describeWorkspaceError(reason, "O plano não abriu."))); }, [loadModels, onError]);
  useEffect(() => {
    if (!chartId) return;
    void apiJson<Account[]>(`/finance/accounts?chartModelId=${chartId}`).then(setAccounts).catch((reason) => onError(describeWorkspaceError(reason, "As contas não abriram.")));
  }, [apiJson, chartId, onError]);
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">Plano de contas</h2>
      <p className="os-rule-banner">O código do modelo tem 4 dígitos. A empresa só enxerga os grupos desse modelo. A conta diz se o centro de custo é obrigatório, opcional ou específico.</p>
      {canMaster ? (
        <form className="form-grid" onSubmit={(event) => { event.preventDefault(); void apiJson("/finance/chart-models", { method: "POST", body: JSON.stringify({ code, name }) }).then(() => { setCode(""); setName(""); onMessage("Modelo gravado."); return loadModels(); }).catch((reason) => onError(describeWorkspaceError(reason, "O modelo não foi gravado."))); }}>
          <label className="field"><span>Código</span><input value={code} onChange={(event) => setCode(event.target.value)} placeholder="0001" required /></label>
          <label className="field"><span>Nome</span><input value={name} onChange={(event) => setName(event.target.value)} required /></label>
          <div className="button-row"><button className="button" type="submit">Gravar modelo</button></div>
        </form>
      ) : null}
      <label className="field"><span>Modelo</span><select value={chartId} onChange={(event) => setChartId(event.target.value)}><option value="">Escolha</option>{models.map((model) => <option key={model.id} value={model.id}>{model.code} · {model.name}</option>)}</select></label>
      {companies.map((company) => (
        <label className="field" key={company.id}>
          <span>{company.legalName}</span>
          <select value={company.chartModelId ?? ""} disabled={!canMaster} onChange={(event) => void apiJson(`/finance/companies/${company.id}/chart`, { method: "PUT", body: JSON.stringify({ chartModelId: event.target.value }) }).then(loadModels).catch((reason) => onError(describeWorkspaceError(reason, "A empresa não recebeu o plano.")))}>
            <option value="">Sem plano</option>
            {models.map((model) => <option key={model.id} value={model.id}>{model.code} · {model.name}</option>)}
          </select>
        </label>
      ))}
      {canMaster && chartId ? (
        <form className="form-grid" onSubmit={(event) => { event.preventDefault(); void apiJson("/finance/accounts", { method: "POST", body: JSON.stringify({ ...account, chartModelId: chartId, referentialCode: account.referentialCode || undefined }) }).then(() => { onMessage("Conta gravada."); return apiJson<Account[]>(`/finance/accounts?chartModelId=${chartId}`).then(setAccounts); }).catch((reason) => onError(describeWorkspaceError(reason, "A conta não foi gravada."))); }}>
          <label className="field"><span>Código da conta</span><input value={account.code} onChange={(event) => setAccount({ ...account, code: event.target.value })} required /></label>
          <label className="field"><span>Nome</span><input value={account.name} onChange={(event) => setAccount({ ...account, name: event.target.value })} required /></label>
          <label className="field"><span>Natureza</span><select value={account.nature} onChange={(event) => setAccount({ ...account, nature: event.target.value })}>{Object.entries(NATURE).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className="field"><span>Centro de custo</span><select value={account.costCenterRule} onChange={(event) => setAccount({ ...account, costCenterRule: event.target.value })}><option value="optional">Opcional</option><option value="required">Obrigatório</option><option value="specific">Específico</option></select></label>
          <label className="field"><span>Conta analítica</span><select value={account.analytical ? "yes" : "no"} onChange={(event) => setAccount({ ...account, analytical: event.target.value === "yes" })}><option value="yes">Sim</option><option value="no">Não, é sintética</option></select></label>
          <label className="field"><span>Código referencial</span><input value={account.referentialCode} onChange={(event) => setAccount({ ...account, referentialCode: event.target.value })} /></label>
          <div className="button-row"><button className="button" type="submit">Gravar conta</button></div>
        </form>
      ) : null}
      <ul>{accounts.map((row) => <li key={row.id}>{row.code} · {row.name} · {NATURE[row.nature] ?? row.nature} · centro {row.costCenterRule}{row.referentialCode ? ` · ref ${row.referentialCode}` : ""}</li>)}</ul>
      <CostCenterBlock apiJson={apiJson} companies={companies} accounts={accounts} canMaster={canMaster} onError={onError} onMessage={onMessage} />
    </section>
  );
}

function CostCenterBlock({ apiJson, companies, accounts, canMaster, onError, onMessage }: { apiJson: ApiJson; companies: Company[]; accounts: Account[]; canMaster: boolean; onError: (value: string | null) => void; onMessage: (value: string | null) => void }) {
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? "");
  const [rows, setRows] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [accountId, setAccountId] = useState("");
  const [costCenterId, setCostCenterId] = useState("");
  const load = useCallback(async () => {
    if (!companyId) return;
    setRows(await apiJson(`/finance/cost-centers?companyId=${companyId}`));
  }, [apiJson, companyId]);
  useEffect(() => { setCompanyId((current) => current || companies[0]?.id || ""); }, [companies]);
  useEffect(() => { void load().catch(() => setRows([])); }, [load]);
  if (!canMaster) return null;
  return (
    <>
      <h3>Centros de custo</h3>
      <p className="os-rule-banner">O centro é da empresa. Na conta específica, o vínculo ao lado escolhe qual centro aquela conta usa.</p>
      <label className="field"><span>Empresa</span><select value={companyId} onChange={(event) => setCompanyId(event.target.value)}>{companies.map((company) => <option key={company.id} value={company.id}>{company.legalName}</option>)}</select></label>
      <form className="form-grid" onSubmit={(event) => { event.preventDefault(); void apiJson("/finance/cost-centers", { method: "POST", body: JSON.stringify({ companyId, code, name }) }).then(() => { setCode(""); setName(""); onMessage("Centro de custo gravado."); return load(); }).catch((reason) => onError(describeWorkspaceError(reason, "O centro de custo não foi gravado."))); }}>
        <label className="field"><span>Código</span><input value={code} onChange={(event) => setCode(event.target.value)} required /></label>
        <label className="field"><span>Nome</span><input value={name} onChange={(event) => setName(event.target.value)} required /></label>
        <div className="button-row"><button className="button" type="submit">Gravar centro</button></div>
      </form>
      <form className="form-grid" onSubmit={(event) => { event.preventDefault(); void apiJson("/finance/account-cost-centers", { method: "PUT", body: JSON.stringify({ companyId, ledgerAccountId: accountId, costCenterId }) }).then(() => onMessage("Conta específica vinculada ao centro.")).catch((reason) => onError(describeWorkspaceError(reason, "O vínculo não foi gravado."))); }}>
        <label className="field"><span>Conta</span><select value={accountId} onChange={(event) => setAccountId(event.target.value)}><option value="">Escolha</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</select></label>
        <label className="field"><span>Centro específico</span><select value={costCenterId} onChange={(event) => setCostCenterId(event.target.value)}><option value="">Escolha</option>{rows.map((row) => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}</select></label>
        <div className="button-row"><button className="button" type="submit">Vincular</button></div>
      </form>
    </>
  );
}

function GroupsScreen({ apiJson, canMaster, onError, onMessage }: Shared) {
  const [models, setModels] = useState<Chart[]>([]);
  const [chartId, setChartId] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [rows, setRows] = useState<Group[]>([]);
  const [form, setForm] = useState({ kind: "expense", name: "", resultAccountId: "", cashflowName: "", irrfRate: "0", csrfRate: "0", issRate: "0", inssRate: "0" });
  useEffect(() => { void apiJson<Chart[]>("/finance/chart-models").then((next) => { setModels(next); setChartId(next[0]?.id ?? ""); }).catch((reason) => onError(describeWorkspaceError(reason, "Os grupos não abriram."))); }, [apiJson, onError]);
  useEffect(() => {
    if (!chartId) return;
    void Promise.all([apiJson<Account[]>(`/finance/accounts?chartModelId=${chartId}`), apiJson<Group[]>(`/finance/groups?chartModelId=${chartId}`)]).then(([nextAccounts, nextGroups]) => { setAccounts(nextAccounts); setRows(nextGroups); }).catch((reason) => onError(describeWorkspaceError(reason, "Os grupos não abriram.")));
  }, [apiJson, chartId, onError]);
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">Grupos de receitas e despesas</h2>
      <label className="field"><span>Plano</span><select value={chartId} onChange={(event) => setChartId(event.target.value)}>{models.map((model) => <option key={model.id} value={model.id}>{model.code} · {model.name}</option>)}</select></label>
      <p className="os-rule-banner">O grupo leva a conta de resultado, a conta de fluxo e as retenções sugeridas. Ele só aparece para a empresa daquele plano.</p>
      {canMaster && chartId ? (
        <form className="form-grid" onSubmit={(event) => { event.preventDefault(); void apiJson("/finance/groups", { method: "POST", body: JSON.stringify({ ...form, chartModelId: chartId, irrfRate: Number(form.irrfRate), csrfRate: Number(form.csrfRate), issRate: Number(form.issRate), inssRate: Number(form.inssRate) }) }).then(() => { onMessage("Grupo gravado."); return apiJson<Group[]>(`/finance/groups?chartModelId=${chartId}`).then(setRows); }).catch((reason) => onError(describeWorkspaceError(reason, "O grupo não foi gravado."))); }}>
          <label className="field"><span>Tipo</span><select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}><option value="revenue">Receita</option><option value="expense">Despesa</option></select></label>
          <label className="field"><span>Nome</span><input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
          <label className="field"><span>Conta de resultado</span><select value={form.resultAccountId} onChange={(event) => setForm({ ...form, resultAccountId: event.target.value })} required><option value="">Escolha</option>{accounts.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>
          <label className="field"><span>Conta de fluxo</span><input value={form.cashflowName} onChange={(event) => setForm({ ...form, cashflowName: event.target.value })} required /></label>
          <label className="field"><span>IRRF %</span><input value={form.irrfRate} onChange={(event) => setForm({ ...form, irrfRate: event.target.value })} /></label>
          <label className="field"><span>CSRF %</span><input value={form.csrfRate} onChange={(event) => setForm({ ...form, csrfRate: event.target.value })} /></label>
          <label className="field"><span>ISS %</span><input value={form.issRate} onChange={(event) => setForm({ ...form, issRate: event.target.value })} /></label>
          <label className="field"><span>INSS %</span><input value={form.inssRate} onChange={(event) => setForm({ ...form, inssRate: event.target.value })} /></label>
          <div className="button-row"><button className="button" type="submit">Gravar grupo</button></div>
        </form>
      ) : null}
      <ul>{rows.map((row) => <li key={row.id}>{row.kind === "revenue" ? "Receita" : "Despesa"} · {row.name} · fluxo {row.cashflowName} · conta {row.resultCode}</li>)}</ul>
    </section>
  );
}

function BanksScreen({ apiJson, branches, canMaster, onError, onMessage }: Shared) {
  const companies = [...new Map(branches.filter((branch) => branch.companyId).map((branch) => [branch.companyId as string, branch.label])).entries()];
  const [companyId, setCompanyId] = useState(companies[0]?.[0] ?? "");
  const [rows, setRows] = useState<Array<Bank & { bankName: string; agency: string; accountNumber: string }>>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [form, setForm] = useState({ name: "", bankName: "", agency: "", accountNumber: "", ledgerAccountId: "" });
  const load = useCallback(async () => {
    if (!companyId) return;
    const company = await apiJson<Company[]>("/finance/companies");
    const chartId = company.find((item) => item.id === companyId)?.chartModelId;
    setRows(await apiJson(`/finance/banks?companyId=${companyId}`));
    setAccounts(chartId ? await apiJson<Account[]>(`/finance/accounts?chartModelId=${chartId}`) : []);
  }, [apiJson, companyId]);
  useEffect(() => { void load().catch((reason) => onError(describeWorkspaceError(reason, "As contas correntes não abriram."))); }, [load, onError]);
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">Contas correntes</h2>
      <label className="field"><span>Empresa</span><select value={companyId} onChange={(event) => setCompanyId(event.target.value)}>{companies.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <p className="os-rule-banner">A conta corrente leva a conta contábil do banco. A liquidação do título usa essa conta e fica pronta para a conciliação.</p>
      {canMaster ? (
        <form className="form-grid" onSubmit={(event) => { event.preventDefault(); void apiJson("/finance/banks", { method: "POST", body: JSON.stringify({ ...form, companyId, ledgerAccountId: form.ledgerAccountId || undefined }) }).then(() => { onMessage("Conta corrente gravada."); return load(); }).catch((reason) => onError(describeWorkspaceError(reason, "A conta corrente não foi gravada."))); }}>
          <label className="field"><span>Nome</span><input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
          <label className="field"><span>Banco</span><input value={form.bankName} onChange={(event) => setForm({ ...form, bankName: event.target.value })} /></label>
          <label className="field"><span>Agência</span><input value={form.agency} onChange={(event) => setForm({ ...form, agency: event.target.value })} /></label>
          <label className="field"><span>Conta</span><input value={form.accountNumber} onChange={(event) => setForm({ ...form, accountNumber: event.target.value })} /></label>
          <label className="field"><span>Conta contábil</span><select value={form.ledgerAccountId} onChange={(event) => setForm({ ...form, ledgerAccountId: event.target.value })}><option value="">Escolha</option>{accounts.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>
          <div className="button-row"><button className="button" type="submit">Gravar</button></div>
        </form>
      ) : null}
      <ul>{rows.map((row) => <li key={row.id}>{row.name} · {row.bankName} {row.agency} {row.accountNumber}</li>)}</ul>
    </section>
  );
}

function PartnersScreen({ apiJson, branches, canMaster, onError, onMessage }: Shared) {
  const companies = [...new Map(branches.filter((branch) => branch.companyId).map((branch) => [branch.companyId as string, branch.label])).entries()];
  const [companyId, setCompanyId] = useState(companies[0]?.[0] ?? "");
  const [partyType, setPartyType] = useState<"customer" | "supplier">("supplier");
  const [parties, setParties] = useState<Array<{ id: string; name: string }>>([]);
  const [partyId, setPartyId] = useState("");
  const [ledger, setLedger] = useState<Account[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [form, setForm] = useState({ ledgerAccountId: "", financeGroupId: "", irrfRate: "", csrfRate: "", issRate: "", inssRate: "" });
  useEffect(() => {
    const path = partyType === "supplier" ? "/stock/suppliers" : "/customers";
    void apiJson<Array<{ id: string; name?: string; legalName?: string }>>(path).then((rows) => {
      setParties(rows.map((row) => ({ id: row.id, name: row.legalName || row.name || row.id })));
    }).catch(() => setParties([]));
  }, [apiJson, partyType]);
  useEffect(() => {
    if (!companyId || !partyId) return;
    void apiJson<{ ledger: Account[]; groups: Group[]; account: { ledgerAccountId: string; financeGroupId: string; irrfRate: string | null; csrfRate: string | null; issRate: string | null; inssRate: string | null } | null }>(`/finance/partners?companyId=${companyId}&partyType=${partyType}&partyId=${partyId}`).then((row) => {
      setLedger(row.ledger ?? []);
      setGroups((row.groups ?? []).filter((group) => group.kind === (partyType === "customer" ? "revenue" : "expense")));
      if (row.account) setForm({ ledgerAccountId: row.account.ledgerAccountId, financeGroupId: row.account.financeGroupId, irrfRate: row.account.irrfRate ?? "", csrfRate: row.account.csrfRate ?? "", issRate: row.account.issRate ?? "", inssRate: row.account.inssRate ?? "" });
    }).catch((reason) => onError(describeWorkspaceError(reason, "O vínculo contábil não abriu.")));
  }, [apiJson, companyId, partyId, partyType, onError]);
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">Vínculo contábil</h2>
      <p className="os-rule-banner">Fornecedor leva a conta do passivo e o grupo de despesa. Cliente leva a conta do ativo e o grupo de receita. As retenções ficam junto desse vínculo e podem substituir a sugestão do grupo.</p>
      <label className="field"><span>Empresa</span><select value={companyId} onChange={(event) => setCompanyId(event.target.value)}>{companies.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label className="field"><span>Cadastro</span><select value={partyType} onChange={(event) => { setPartyType(event.target.value as "customer" | "supplier"); setPartyId(""); }}><option value="supplier">Fornecedor</option><option value="customer">Cliente</option></select></label>
      <label className="field"><span>{partyType === "supplier" ? "Fornecedor" : "Cliente"}</span><select value={partyId} onChange={(event) => setPartyId(event.target.value)}><option value="">Escolha</option>{parties.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}</select></label>
      {partyId ? (
        <form className="form-grid" onSubmit={(event) => { event.preventDefault(); void apiJson("/finance/partners", { method: "PUT", body: JSON.stringify({ companyId, partyType, partyId, ledgerAccountId: form.ledgerAccountId, financeGroupId: form.financeGroupId, irrfRate: form.irrfRate === "" ? null : Number(form.irrfRate), csrfRate: form.csrfRate === "" ? null : Number(form.csrfRate), issRate: form.issRate === "" ? null : Number(form.issRate), inssRate: form.inssRate === "" ? null : Number(form.inssRate) }) }).then(() => onMessage("Vínculo contábil gravado.")).catch((reason) => onError(describeWorkspaceError(reason, "O vínculo não foi gravado."))); }}>
          <label className="field"><span>{partyType === "supplier" ? "Conta do passivo" : "Conta do ativo"}</span><select value={form.ledgerAccountId} onChange={(event) => setForm({ ...form, ledgerAccountId: event.target.value })} required><option value="">Escolha</option>{ledger.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>
          <label className="field"><span>{partyType === "supplier" ? "Grupo de despesa" : "Grupo de receita"}</span><select value={form.financeGroupId} onChange={(event) => setForm({ ...form, financeGroupId: event.target.value })} required><option value="">Escolha</option>{groups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="field"><span>IRRF %</span><input value={form.irrfRate} onChange={(event) => setForm({ ...form, irrfRate: event.target.value })} /></label>
          <label className="field"><span>CSRF %</span><input value={form.csrfRate} onChange={(event) => setForm({ ...form, csrfRate: event.target.value })} /></label>
          <label className="field"><span>ISS %</span><input value={form.issRate} onChange={(event) => setForm({ ...form, issRate: event.target.value })} /></label>
          <label className="field"><span>INSS %</span><input value={form.inssRate} onChange={(event) => setForm({ ...form, inssRate: event.target.value })} /></label>
          <div className="button-row"><button className="button" type="submit" disabled={!canMaster}>Gravar vínculo</button></div>
        </form>
      ) : null}
    </section>
  );
}

function ObligationScreen({ apiJson, branches, kind, onError }: Shared & { kind: string }) {
  const companies = [...new Map(branches.filter((branch) => branch.companyId).map((branch) => [branch.companyId as string, branch.label])).entries()];
  const [companyId, setCompanyId] = useState(companies[0]?.[0] ?? "");
  const [row, setRow] = useState<{ legalName: string; regime: string; chartReady: boolean; issuedNotes: number; inboundNotes: number; referentialAccounts: number; journalEntries: number } | null>(null);
  useEffect(() => {
    if (!companyId) return;
    void apiJson<NonNullable<typeof row>>(`/finance/obligations?companyId=${companyId}`).then(setRow).catch((reason) => onError(describeWorkspaceError(reason, "A obrigação não abriu.")));
  }, [apiJson, companyId, onError]);
  const title = kind === "ecd" ? "ECD" : kind === "ecf" ? "ECF" : "EFD Contribuições";
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">{title}</h2>
      <label className="field"><span>Empresa</span><select value={companyId} onChange={(event) => setCompanyId(event.target.value)}>{companies.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <p className="os-rule-banner">Esta tela mostra a origem do arquivo. A transmissão espera o razão, as notas e o código referencial do plano. IBS e CBS ficam reservados no grupo, sem envio.</p>
      {row ? (
        <ul>
          <li>{row.legalName} · regime {row.regime || "não informado"}</li>
          <li>Plano da empresa: {row.chartReady ? "definido" : "ainda sem modelo"}</li>
          <li>NFS-e emitidas: {row.issuedNotes}</li>
          <li>Notas de entrada nos títulos: {row.inboundNotes}</li>
          <li>Contas com código referencial: {row.referentialAccounts}</li>
          <li>Lançamentos contábeis: {row.journalEntries}</li>
        </ul>
      ) : null}
    </section>
  );
}
