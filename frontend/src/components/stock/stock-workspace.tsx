"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useWorkspaceManager, useWorkspaceRegistration } from "@/components/app-shell/workspace-manager";
import { getWorkspaceBasePath } from "@/components/app-shell/workspace-manager-store";
import { useWorkspacePane } from "@/components/app-shell/workspace-pane";
import { useSession } from "@/components/providers/session-provider";
import { keepOrFill, type CnpjCard } from "@/components/registry/cnpj-card";
import { WorkspaceFlash, describeWorkspaceError } from "@/components/ui/workspace-flash";

type ApiJson = <T>(path: string, init?: RequestInit) => Promise<T>;
type Supplier = {
  id: string; name: string; phone: string | null; status: string; cnpj?: string | null; tradeName?: string | null;
  city?: string | null; state?: string | null;
};
type Material = { id: string; name: string; unit: string; status: string; supplierId: string | null; supplierName: string | null; leadTimeDays: number | null };
type Balance = { materialId: string; name: string; unit: string; onHand: string; reserved: string; minimumQty: string; informedMonthly: string | null };
type Suggestion = {
  materialId: string; name: string; unit: string; onHand: number; minimumQty: number; monthly: number;
  monthlySource: string; leadTimeDays: number; supplierId: string | null; supplierName: string | null; suggestion: number;
};
type PurchaseLine = { name: string; unit: string; quantity: string; receivedQuantity: string; unitPrice?: string | null };
type Purchase = { id: string; orderNo?: string | null; status: string; createdAt: string; supplierName: string; supplierPhone: string | null; fiscalDocumentNo?: string | null; lines: PurchaseLine[] };

const TITLES: Record<string, string> = {
  "/settings/modules": "Módulos",
  "/stock/materials": "Materiais",
  "/stock/suppliers": "Fornecedores",
  "/stock/balances": "Estoque da filial",
  "/stock/replenishment": "Ressuprimento",
  "/stock/purchases": "Compras",
};
const PURCHASE_STATUS: Record<string, string> = { draft: "Rascunho", sent: "Cotação enviada", answered: "Cotação preenchida", approved: "Aprovado", received: "Atendido", cancelled: "Cancelado" };

function numberText(value: number) {
  return Number.isFinite(value) ? String(Math.round(value * 100) / 100) : "0";
}

export function StockWorkspace() {
  const pane = useWorkspacePane();
  const path = getWorkspaceBasePath(pane?.pathname ?? "/settings/modules");
  const { apiJson, hasAnyPermission, session } = useSession();
  const canWrite = hasAnyPermission("stock.write");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useWorkspaceRegistration({ label: TITLES[path] ?? "Estoque", subtitle: "Estoque" });
  const screen = path === "/stock/materials"
    ? <MaterialsScreen apiJson={apiJson} canWrite={canWrite} onError={setError} onMessage={setMessage} />
    : path === "/stock/suppliers"
      ? <SuppliersScreen apiJson={apiJson} canWrite={canWrite} onError={setError} onMessage={setMessage} />
      : path === "/stock/balances"
        ? <BalancesScreen apiJson={apiJson} branchId={session?.activeBranchId ?? ""} branches={session?.branches ?? []} canWrite={canWrite} onError={setError} onMessage={setMessage} />
        : path === "/stock/replenishment"
          ? <ReplenishmentScreen apiJson={apiJson} branchId={session?.activeBranchId ?? ""} branches={session?.branches ?? []} canWrite={canWrite} onError={setError} onMessage={setMessage} />
          : path === "/stock/purchases"
            ? <PurchasesScreen apiJson={apiJson} branchId={session?.activeBranchId ?? ""} branches={session?.branches ?? []} canWrite={canWrite} onError={setError} onMessage={setMessage} />
            : <ModulesScreen apiJson={apiJson} canWrite={canWrite} onError={setError} onMessage={setMessage} />;
  return (
    <>
      {message ? <WorkspaceFlash message={message} /> : null}
      {error ? <WorkspaceFlash message={error} /> : null}
      {screen}
    </>
  );
}

function BranchField({ branches, branchId, onBranch }: { branches: Array<{ id: string; label: string }>; branchId: string; onBranch: (id: string) => void }) {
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

function ModulesScreen({ apiJson, canWrite, onError, onMessage }: { apiJson: ApiJson; canWrite: boolean; onError: (value: string | null) => void; onMessage: (value: string | null) => void }) {
  const { openWorkspaceFromMenu } = useWorkspaceManager();
  const { hasAnyPermission } = useSession();
  const canFinance = hasAnyPermission("finance.master");
  const [enabled, setEnabled] = useState(false);
  const [financeEnabled, setFinanceEnabled] = useState(false);
  const [waived, setWaived] = useState(false);
  const [waiverReason, setWaiverReason] = useState("");
  useEffect(() => {
    void apiJson<{ enabled: boolean }>("/stock/module").then((row) => setEnabled(row.enabled === true)).catch((reason) => onError(describeWorkspaceError(reason, "Os módulos não abriram.")));
    void apiJson<{ enabled: boolean; waived: boolean; waiverReason: string }>("/finance/module").then((row) => {
      setFinanceEnabled(row.enabled === true);
      setWaived(row.waived === true);
      setWaiverReason(row.waiverReason ?? "");
    }).catch(() => undefined);
  }, [apiJson, onError]);
  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      const saved = await apiJson<{ enabled: boolean }>("/stock/module", { method: "PUT", body: JSON.stringify({ enabled }) });
      setEnabled(saved.enabled);
      window.dispatchEvent(new CustomEvent("anexsys-stock-module", { detail: saved.enabled }));
      onError(null);
      onMessage(saved.enabled ? "Controle de estoque ligado. As peças de reposição entram na OS." : "Controle de estoque desligado. A OS fica como estava.");
    } catch (reason) {
      onError(describeWorkspaceError(reason, "O módulo não foi gravado."));
    }
  }
  async function saveFinance(event: FormEvent) {
    event.preventDefault();
    try {
      const saved = await apiJson<{ enabled: boolean; waived: boolean; waiverReason: string }>("/finance/module", { method: "PUT", body: JSON.stringify({ enabled: financeEnabled, waived, waiverReason }) });
      setFinanceEnabled(saved.enabled);
      window.dispatchEvent(new CustomEvent("anexsys-finance-module", { detail: saved.enabled }));
      onError(null);
      onMessage(saved.enabled ? "Financeiro ligado. Os títulos passam a nascer da OS, do pedido e do contrato." : "Financeiro desligado.");
    } catch (reason) {
      onError(describeWorkspaceError(reason, "O financeiro não foi gravado."));
    }
  }
  return (
    <section className="mini-card cadastro-form">
      <h2 className="cadastro-list__title">Módulos</h2>
      <form className="form-grid" onSubmit={save}>
        <label className="field">
          <span>Controle de estoque e ressuprimento</span>
          <select value={enabled ? "on" : "off"} onChange={(event) => setEnabled(event.target.value === "on")} disabled={!canWrite}>
            <option value="off">Desligado</option>
            <option value="on">Ligado</option>
          </select>
        </label>
        <p className="os-rule-banner">Ligado, a ordem de serviço ganha Peças de reposição. O produto da roupa e o preço permanecem.</p>
        <div className="button-row">
          <button className="button" type="submit" disabled={!canWrite}>Gravar estoque</button>
          {enabled ? <button className="button-secondary" type="button" onClick={() => openWorkspaceFromMenu("/stock/materials", "Materiais")}>Abrir materiais</button> : null}
        </div>
      </form>
      <form className="form-grid" onSubmit={saveFinance}>
        <label className="field">
          <span>Financeiro</span>
          <select value={financeEnabled ? "on" : "off"} onChange={(event) => setFinanceEnabled(event.target.value === "on")} disabled={!canFinance}>
            <option value="off">Desligado</option>
            <option value="on">Ligado</option>
          </select>
        </label>
        <label className="field">
          <span>Dispensa de segregação</span>
          <select value={waived ? "on" : "off"} onChange={(event) => setWaived(event.target.value === "on")} disabled={!canFinance}>
            <option value="off">Funções separadas</option>
            <option value="on">Mesma pessoa, com motivo</option>
          </select>
        </label>
        {waived ? <label className="field"><span>Motivo da dispensa</span><input value={waiverReason} onChange={(event) => setWaiverReason(event.target.value)} disabled={!canFinance} /></label> : null}
        <p className="os-rule-banner">Ligado, a OS gera conta a receber, o pedido aprovado gera conta a pagar e o contrato gera as parcelas. Quem cota não aprova, quem aprova não atende, quem lança não liquida e quem liquida não concilia.</p>
        <div className="button-row">
          <button className="button" type="submit" disabled={!canFinance}>Gravar financeiro</button>
        </div>
      </form>
    </section>
  );
}

const emptySupplierForm = () => ({
  name: "", tradeName: "", phone: "", cnpj: "", email: "", postalCode: "", street: "", number: "",
  complement: "", district: "", city: "", state: "", stateRegistration: "", municipalRegistration: "",
  mainCnae: "", cnaeDescription: "", taxRegime: "", registrationStatus: "",
});

function SuppliersScreen({ apiJson, canWrite, onError, onMessage }: { apiJson: ApiJson; canWrite: boolean; onError: (value: string | null) => void; onMessage: (value: string | null) => void }) {
  const [rows, setRows] = useState<Supplier[]>([]);
  const [form, setForm] = useState(emptySupplierForm);
  const [lookingUp, setLookingUp] = useState(false);
  const load = useCallback(async () => setRows(await apiJson<Supplier[]>("/stock/suppliers")), [apiJson]);
  useEffect(() => { void load().catch((reason) => onError(describeWorkspaceError(reason, "Os fornecedores não abriram."))); }, [load, onError]);
  function setField(key: keyof ReturnType<typeof emptySupplierForm>, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }
  async function lookupCnpj() {
    const cnpj = form.cnpj.replace(/\D/g, "");
    if (cnpj.length !== 14) {
      onError("Informe o CNPJ com 14 dígitos.");
      return;
    }
    setLookingUp(true);
    try {
      const card = await apiJson<CnpjCard>(`/registry/cnpj/${cnpj}`);
      setForm((current) => ({
        ...current,
        cnpj,
        name: keepOrFill(current.name, card.legalName),
        tradeName: keepOrFill(current.tradeName, card.tradeName),
        phone: keepOrFill(current.phone, card.phone),
        email: keepOrFill(current.email, card.email),
        postalCode: keepOrFill(current.postalCode, card.postalCode),
        street: keepOrFill(current.street, card.street),
        number: keepOrFill(current.number, card.number),
        complement: keepOrFill(current.complement, card.complement),
        district: keepOrFill(current.district, card.district),
        city: keepOrFill(current.city, card.city),
        state: keepOrFill(current.state, card.state),
        mainCnae: keepOrFill(current.mainCnae, card.mainCnae),
        cnaeDescription: keepOrFill(current.cnaeDescription, card.cnaeDescription),
        taxRegime: keepOrFill(current.taxRegime, card.taxRegime),
        registrationStatus: card.registrationStatus ?? current.registrationStatus,
      }));
      onError(null);
      onMessage(card.registrationStatus ? `Ficha do CNPJ carregada. Situação: ${card.registrationStatus}. Complete a inscrição estadual e a municipal.` : "Ficha do CNPJ carregada. Complete a inscrição estadual e a municipal.");
    } catch (reason) {
      onError(describeWorkspaceError(reason, "A consulta do CNPJ não concluiu."));
    } finally {
      setLookingUp(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await apiJson("/stock/suppliers", { method: "POST", body: JSON.stringify(form) });
      setForm(emptySupplierForm());
      onError(null);
      onMessage("Fornecedor gravado.");
      await load();
    } catch (reason) {
      onError(describeWorkspaceError(reason, "O fornecedor não foi gravado."));
    }
  }
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">Fornecedores</h2>
      <p className="os-rule-banner">Digite o CNPJ e busque a ficha pública. O que já estiver preenchido permanece. A inscrição estadual e a municipal ficam para completar. A conta do passivo, o grupo de despesa e as retenções ficam em Financeiro, no vínculo contábil.</p>
      {canWrite ? (
        <form className="form-grid" onSubmit={save}>
          <label className="field">
            <span>CNPJ</span>
            <div className="button-row">
              <input value={form.cnpj} onChange={(event) => setField("cnpj", event.target.value)} onBlur={() => { if (form.cnpj.replace(/\D/g, "").length === 14) void lookupCnpj(); }} />
              <button className="button-secondary" type="button" disabled={lookingUp} onClick={() => void lookupCnpj()}>{lookingUp ? "Buscando…" : "Buscar CNPJ"}</button>
            </div>
          </label>
          <label className="field"><span>Razão social</span><input value={form.name} onChange={(event) => setField("name", event.target.value)} required /></label>
          <label className="field"><span>Nome fantasia</span><input value={form.tradeName} onChange={(event) => setField("tradeName", event.target.value)} /></label>
          <label className="field"><span>WhatsApp</span><input value={form.phone} onChange={(event) => setField("phone", event.target.value)} placeholder="(11) 98888-7777" /></label>
          <label className="field"><span>E-mail</span><input value={form.email} onChange={(event) => setField("email", event.target.value)} /></label>
          <label className="field"><span>CEP</span><input value={form.postalCode} onChange={(event) => setField("postalCode", event.target.value)} /></label>
          <label className="field"><span>Rua</span><input value={form.street} onChange={(event) => setField("street", event.target.value)} /></label>
          <label className="field"><span>Número</span><input value={form.number} onChange={(event) => setField("number", event.target.value)} /></label>
          <label className="field"><span>Complemento</span><input value={form.complement} onChange={(event) => setField("complement", event.target.value)} /></label>
          <label className="field"><span>Bairro</span><input value={form.district} onChange={(event) => setField("district", event.target.value)} /></label>
          <label className="field"><span>Cidade</span><input value={form.city} onChange={(event) => setField("city", event.target.value)} /></label>
          <label className="field"><span>UF</span><input value={form.state} onChange={(event) => setField("state", event.target.value.toUpperCase())} /></label>
          <label className="field"><span>Inscrição estadual</span><input value={form.stateRegistration} onChange={(event) => setField("stateRegistration", event.target.value)} /></label>
          <label className="field"><span>Inscrição municipal</span><input value={form.municipalRegistration} onChange={(event) => setField("municipalRegistration", event.target.value)} /></label>
          <label className="field"><span>CNAE</span><input value={form.mainCnae} onChange={(event) => setField("mainCnae", event.target.value)} /></label>
          <label className="field"><span>Regime</span><input value={form.taxRegime} onChange={(event) => setField("taxRegime", event.target.value)} /></label>
          {form.registrationStatus ? <p className="os-rule-banner">Situação na ficha pública: {form.registrationStatus}.{form.cnaeDescription ? ` ${form.cnaeDescription}.` : ""}</p> : null}
          <div className="button-row"><button className="button" type="submit">Gravar</button></div>
        </form>
      ) : null}
      <div className="data-table-wrapper">
        <table className="data-table">
          <thead><tr><th>Nome</th><th>CNPJ</th><th>Cidade</th><th>WhatsApp</th><th>Situação</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td>{row.cnpj || "—"}</td>
                <td>{row.city ? `${row.city}${row.state ? `/${row.state}` : ""}` : "—"}</td>
                <td>{row.phone || "—"}</td>
                <td>{row.status === "active" ? "Ativo" : "Inativo"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function MaterialsScreen({ apiJson, canWrite, onError, onMessage }: { apiJson: ApiJson; canWrite: boolean; onError: (value: string | null) => void; onMessage: (value: string | null) => void }) {
  const [rows, setRows] = useState<Material[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("un");
  const [supplierId, setSupplierId] = useState("");
  const [leadTimeDays, setLeadTimeDays] = useState("7");
  const load = useCallback(async () => {
    const [materials, nextSuppliers] = await Promise.all([
      apiJson<Material[]>("/stock/materials"),
      apiJson<Supplier[]>("/stock/suppliers"),
    ]);
    setRows(materials);
    setSuppliers(nextSuppliers.filter((item) => item.status === "active"));
  }, [apiJson]);
  useEffect(() => { void load().catch((reason) => onError(describeWorkspaceError(reason, "Os materiais não abriram."))); }, [load, onError]);
  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await apiJson("/stock/materials", {
        method: "POST",
        body: JSON.stringify({ name, unit, supplierId: supplierId || undefined, leadTimeDays: Number(leadTimeDays) }),
      });
      setName("");
      onError(null);
      onMessage("Peça de reposição gravada.");
      await load();
    } catch (reason) {
      onError(describeWorkspaceError(reason, "O material não foi gravado."));
    }
  }
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">Materiais</h2>
      <p className="os-rule-banner">Peças de reposição da conta. O produto da roupa do cliente continua no cadastro de produtos.</p>
      {canWrite ? (
        <form className="form-grid" onSubmit={save}>
          <label className="field"><span>Nome</span><input value={name} onChange={(event) => setName(event.target.value)} required /></label>
          <label className="field"><span>Unidade</span><input value={unit} onChange={(event) => setUnit(event.target.value)} /></label>
          <label className="field">
            <span>Fornecedor</span>
            <select value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
              <option value="">Sem fornecedor</option>
              {suppliers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Prazo de entrega (dias)</span><input type="number" min="0" max="365" value={leadTimeDays} onChange={(event) => setLeadTimeDays(event.target.value)} /></label>
          <div className="button-row"><button className="button" type="submit">Gravar</button></div>
        </form>
      ) : null}
      <div className="data-table-wrapper">
        <table className="data-table">
          <thead><tr><th>Nome</th><th>Unidade</th><th>Fornecedor</th><th>Prazo</th><th>Situação</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td>{row.unit}</td>
                <td>{row.supplierName || "—"}</td>
                <td>{row.leadTimeDays === null ? "—" : `${row.leadTimeDays} dias`}</td>
                <td>{row.status === "active" ? "Ativo" : "Inativo"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function BalancesScreen({ apiJson, branchId: initialBranch, branches, canWrite, onError, onMessage }: { apiJson: ApiJson; branchId: string; branches: Array<{ id: string; label: string }>; canWrite: boolean; onError: (value: string | null) => void; onMessage: (value: string | null) => void }) {
  const [branchId, setBranchId] = useState(initialBranch);
  const [rows, setRows] = useState<Balance[]>([]);
  const load = useCallback(async () => {
    if (!branchId) return;
    setRows(await apiJson<Balance[]>(`/stock/balances?branchId=${branchId}`));
  }, [apiJson, branchId]);
  useEffect(() => { void load().catch((reason) => onError(describeWorkspaceError(reason, "O estoque não abriu."))); }, [load, onError]);
  async function save(row: Balance, minimumQty: string, informedMonthly: string, onHand: string) {
    try {
      const saved = await apiJson<Balance[]>("/stock/balances", {
        method: "PUT",
        body: JSON.stringify({
          branchId,
          materialId: row.materialId,
          minimumQty: Number(minimumQty || 0),
          informedMonthly: informedMonthly.trim() === "" ? undefined : Number(informedMonthly),
          clearInformedMonthly: informedMonthly.trim() === "",
          onHand: onHand.trim() === "" ? Number(row.onHand) : Number(onHand),
        }),
      });
      setRows(saved);
      onError(null);
      onMessage(`Saldo de ${row.name} gravado nesta filial.`);
    } catch (reason) {
      onError(describeWorkspaceError(reason, "O saldo não foi gravado."));
    }
  }
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">Estoque da filial</h2>
      <BranchField branches={branches} branchId={branchId} onBranch={setBranchId} />
      <p className="os-rule-banner">Cada filial tem o próprio saldo. A média informada vale até existirem saídas dos últimos meses.</p>
      <div className="data-table-wrapper">
        <table className="data-table">
          <thead><tr><th>Material</th><th>Saldo</th><th>Reservado</th><th>Mínimo</th><th>Média informada</th><th></th></tr></thead>
          <tbody>
            {rows.map((row) => <BalanceRow key={row.materialId} canWrite={canWrite} row={row} onSave={save} />)}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function BalanceRow({ row, canWrite, onSave }: { row: Balance; canWrite: boolean; onSave: (row: Balance, minimum: string, monthly: string, onHand: string) => Promise<void> }) {
  const [onHand, setOnHand] = useState(String(Number(row.onHand)));
  const [minimum, setMinimum] = useState(String(Number(row.minimumQty)));
  const [monthly, setMonthly] = useState(row.informedMonthly === null ? "" : String(Number(row.informedMonthly)));
  useEffect(() => {
    setOnHand(String(Number(row.onHand)));
    setMinimum(String(Number(row.minimumQty)));
    setMonthly(row.informedMonthly === null ? "" : String(Number(row.informedMonthly)));
  }, [row]);
  return (
    <tr>
      <td>{row.name} ({row.unit})</td>
      <td>{canWrite ? <input type="number" min="0" step="1" value={onHand} onChange={(event) => setOnHand(event.target.value)} /> : onHand}</td>
      <td>{Number(row.reserved)}</td>
      <td>{canWrite ? <input type="number" min="0" step="1" value={minimum} onChange={(event) => setMinimum(event.target.value)} /> : minimum}</td>
      <td>{canWrite ? <input type="number" min="0" step="0.01" value={monthly} onChange={(event) => setMonthly(event.target.value)} placeholder="Pelas saídas" /> : monthly || "—"}</td>
      <td>{canWrite ? <button className="button-secondary" type="button" onClick={() => void onSave(row, minimum, monthly, onHand)}>Gravar</button> : null}</td>
    </tr>
  );
}

function ReplenishmentScreen({ apiJson, branchId: initialBranch, branches, canWrite, onError, onMessage }: { apiJson: ApiJson; branchId: string; branches: Array<{ id: string; label: string }>; canWrite: boolean; onError: (value: string | null) => void; onMessage: (value: string | null) => void }) {
  const [branchId, setBranchId] = useState(initialBranch);
  const [rows, setRows] = useState<Suggestion[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierId, setSupplierId] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const load = useCallback(async () => {
    if (!branchId) return;
    const [suggestions, nextSuppliers] = await Promise.all([
      apiJson<Suggestion[]>(`/stock/replenishment?branchId=${branchId}`),
      apiJson<Supplier[]>("/stock/suppliers"),
    ]);
    setRows(suggestions);
    setSuppliers(nextSuppliers.filter((item) => item.status === "active"));
    setPicked(suggestions.map((row) => row.materialId));
    setSupplierId((current) => current || suggestions.find((row) => row.supplierId)?.supplierId || "");
  }, [apiJson, branchId]);
  useEffect(() => { void load().catch((reason) => onError(describeWorkspaceError(reason, "O ressuprimento não abriu."))); }, [load, onError]);
  async function createOrder() {
    if (!supplierId) {
      onError("Escolha o fornecedor do pedido.");
      return;
    }
    try {
      await apiJson("/stock/purchases", { method: "POST", body: JSON.stringify({ branchId, supplierId, materialIds: picked }) });
      onError(null);
      onMessage("Pedido de compra montado. Ele está em Compras para enviar no WhatsApp.");
      await load();
    } catch (reason) {
      onError(describeWorkspaceError(reason, "O pedido não foi montado."));
    }
  }
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">Ressuprimento</h2>
      <BranchField branches={branches} branchId={branchId} onBranch={setBranchId} />
      <p className="os-rule-banner">Ponto de compra = consumo diário × prazo do fornecedor + estoque mínimo. A média mensal sai das saídas da filial.</p>
      <label className="field">
        <span>Fornecedor do pedido</span>
        <select value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
          <option value="">Escolha</option>
          {suppliers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <div className="data-table-wrapper">
        <table className="data-table">
          <thead><tr><th></th><th>Material</th><th>Saldo</th><th>Média mensal</th><th>Prazo</th><th>Sugestão</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.materialId}>
                <td><input type="checkbox" checked={picked.includes(row.materialId)} onChange={(event) => setPicked((current) => event.target.checked ? [...current, row.materialId] : current.filter((id) => id !== row.materialId))} /></td>
                <td>{row.name}</td>
                <td>{numberText(row.onHand)} {row.unit}</td>
                <td>{numberText(row.monthly)} {row.monthlySource === "movement" ? "pelas saídas" : "informada"}</td>
                <td>{row.leadTimeDays} dias{row.supplierName ? ` · ${row.supplierName}` : ""}</td>
                <td>{row.suggestion} {row.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 ? <p className="os-rule-banner">Nenhuma peça chegou no ponto de compra desta filial.</p> : null}
      {canWrite && rows.length > 0 ? <div className="button-row"><button className="button" type="button" onClick={() => void createOrder()}>Montar pedido</button></div> : null}
    </section>
  );
}

function PurchasesScreen({ apiJson, branchId: initialBranch, branches, onError, onMessage }: { apiJson: ApiJson; branchId: string; branches: Array<{ id: string; label: string }>; canWrite: boolean; onError: (value: string | null) => void; onMessage: (value: string | null) => void }) {
  const { hasAnyPermission } = useSession();
  const canQuote = hasAnyPermission("purchase.quote");
  const canApprove = hasAnyPermission("purchase.approve");
  const canFulfill = hasAnyPermission("purchase.fulfill");
  const [branchId, setBranchId] = useState(initialBranch);
  const [rows, setRows] = useState<Purchase[]>([]);
  const [fiscalNo, setFiscalNo] = useState<Record<string, string>>({});
  const [financeOn, setFinanceOn] = useState(false);
  useEffect(() => {
    void apiJson<{ enabled: boolean }>("/finance/module").then((row) => setFinanceOn(row.enabled === true)).catch(() => setFinanceOn(false));
  }, [apiJson]);
  const load = useCallback(async () => {
    if (!branchId) return;
    setRows(await apiJson<Purchase[]>(`/stock/purchases?branchId=${branchId}`));
  }, [apiJson, branchId]);
  useEffect(() => { void load().catch((reason) => onError(describeWorkspaceError(reason, "As compras não abriram."))); }, [load, onError]);
  async function send(id: string) {
    try {
      const sent = await apiJson<{ message: string; whatsappUrl: string | null; quoteUrl: string }>(`/stock/purchases/${id}/send`, { method: "POST", body: JSON.stringify({ origin: window.location.origin }) });
      if (sent.whatsappUrl) window.open(sent.whatsappUrl, "_blank", "noopener,noreferrer");
      onError(null);
      onMessage(sent.whatsappUrl ? "Cotação aberta no WhatsApp do fornecedor." : sent.message);
      await load();
    } catch (reason) {
      onError(describeWorkspaceError(reason, "A cotação não foi enviada."));
    }
  }
  async function approve(id: string) {
    try {
      await apiJson(`/stock/purchases/${id}/approve`, { method: "POST" });
      onError(null);
      onMessage("Pedido aprovado. O título entrou no contas a pagar.");
      await load();
    } catch (reason) {
      onError(describeWorkspaceError(reason, "O pedido não foi aprovado."));
    }
  }
  async function receive(id: string) {
    try {
      await apiJson(`/stock/purchases/${id}/receive`, { method: "POST", body: JSON.stringify({ fiscalDocumentNo: fiscalNo[id] ?? "" }) });
      onError(null);
      onMessage("Pedido atendido. A nota entrou no título e o saldo da filial aumentou.");
      await load();
    } catch (reason) {
      onError(describeWorkspaceError(reason, "O atendimento não concluiu."));
    }
  }
  async function cancel(id: string) {
    try {
      await apiJson(`/stock/purchases/${id}/cancel`, { method: "POST" });
      onError(null);
      onMessage("Pedido cancelado.");
      await load();
    } catch (reason) {
      onError(describeWorkspaceError(reason, "O pedido não foi cancelado."));
    }
  }
  return (
    <section className="mini-card cadastro-list">
      <h2 className="cadastro-list__title">Compras</h2>
      <BranchField branches={branches} branchId={branchId} onBranch={setBranchId} />
      <p className="os-rule-banner">A necessidade vira pedido. A cotação, a aprovação e o atendimento ficam neste grid. Cada botão segue a permissão do perfil.</p>
      {rows.map((row) => (
        <article className="mini-section" key={row.id}>
          <h4>{row.orderNo || "Pedido"} · {row.supplierName} · {PURCHASE_STATUS[row.status] ?? row.status}</h4>
          <p className="table-subtle">{new Date(row.createdAt).toLocaleString("pt-BR")}{row.fiscalDocumentNo ? ` · Nota ${row.fiscalDocumentNo}` : ""}</p>
          <ul>
            {row.lines.map((line) => <li key={`${row.id}-${line.name}`}>{line.name}: {Number(line.quantity)} {line.unit}{line.unitPrice ? ` · ${Number(line.unitPrice).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}` : ""}</li>)}
          </ul>
          <div className="button-row">
            {canQuote && (row.status === "draft" || row.status === "sent" || row.status === "answered") ? <button className="button" type="button" onClick={() => void send(row.id)}>Enviar cotação</button> : null}
            {canApprove && row.status === "answered" ? <button className="button" type="button" onClick={() => void approve(row.id)}>Aprovar pedido</button> : null}
            {canFulfill && row.status === "approved" ? (
              <>
                <input value={fiscalNo[row.id] ?? ""} onChange={(event) => setFiscalNo((current) => ({ ...current, [row.id]: event.target.value }))} placeholder="Documento fiscal" />
                <button className="button" type="button" onClick={() => void receive(row.id)}>Atender pedido</button>
              </>
            ) : null}
            {!financeOn && canFulfill && (row.status === "draft" || row.status === "sent") ? <button className="button-secondary" type="button" onClick={() => void receive(row.id)}>Receber estoque</button> : null}
            {canQuote && (row.status === "draft" || row.status === "sent" || row.status === "answered") ? <button className="button-secondary" type="button" onClick={() => void cancel(row.id)}>Cancelar</button> : null}
          </div>
        </article>
      ))}
      {rows.length === 0 ? <p className="os-rule-banner">Nenhum pedido nesta filial.</p> : null}
    </section>
  );
}
