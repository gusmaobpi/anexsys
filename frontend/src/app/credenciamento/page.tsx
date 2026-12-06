"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";

type Plan = { count: number; installmentCents: number; lastInstallmentCents: number; annualCents: number };
type Offer = {
  seller: string;
  months: number;
  loginHost: string;
  resources: string[];
  annualCents: number | null;
  plans: Plan[];
  ready: boolean;
  trialDays?: number;
  renewal: string;
  card: string;
};
type PurchaseResult = {
  status: string;
  establishmentCode: string;
  loginUrl: string;
  email: string;
  emailSent?: boolean;
  temporaryPassword?: string | null;
};

const RESOURCES = [
  "Ordem de serviço, medidas e cadastro de clientes",
  "Produção, sacola, sala e leitura do QR",
  "Qualidade e expedição",
  "Financeiro, com contas a pagar e a receber, contratos, tesouraria e conciliação",
  "Estoque, compras e cotação",
  "Pagamento da ordem em Pix, cartão e maquininha",
  "Cadastro fiscal, com certificado e escolha do ambiente",
];

function money(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

async function postJson<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = (await response.json().catch(() => null)) as { message?: string | string[] } | T | null;
  if (!response.ok) {
    const message = payload && typeof payload === "object" && "message" in payload
      ? Array.isArray(payload.message) ? payload.message.join(", ") : payload.message
      : null;
    throw new Error(message || "Não foi possível concluir a compra.");
  }
  return payload as T;
}

export default function CredenciamentoPage() {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [installments, setInstallments] = useState(12);
  const [accepted, setAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PurchaseResult | null>(null);

  useEffect(() => {
    void postJson<Offer>("/backend-api/public/onboarding/offer").then(setOffer).catch((reason) => {
      setError(reason instanceof Error ? reason.message : "A oferta não abriu.");
    });
  }, []);

  const plan = offer?.plans.find((item) => item.count === installments) ?? offer?.plans[0];

  async function buy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    setSubmitting(true);
    try {
      const purchased = await postJson<PurchaseResult>("/backend-api/public/onboarding/purchase", {
        legalName: String(form.get("legalName") ?? ""),
        tradeName: String(form.get("tradeName") ?? ""),
        cnpj: String(form.get("cnpj") ?? ""),
        adminName: String(form.get("adminName") ?? ""),
        email: String(form.get("email") ?? ""),
        phone: String(form.get("phone") ?? ""),
        establishmentCode: String(form.get("establishmentCode") ?? ""),
        holderName: String(form.get("holderName") ?? ""),
        holderCpf: String(form.get("holderCpf") ?? ""),
        postalCode: String(form.get("postalCode") ?? ""),
        addressNumber: String(form.get("addressNumber") ?? ""),
        cardNumber: String(form.get("cardNumber") ?? ""),
        expiryMonth: String(form.get("expiryMonth") ?? ""),
        expiryYear: String(form.get("expiryYear") ?? ""),
        cvv: String(form.get("cvv") ?? ""),
        installments,
        acceptedContract: accepted,
      });
      setResult(purchased);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "A compra não foi concluída.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="screen-shell" style={{ alignItems: "flex-start" }}>
      <div style={{ width: "min(920px, 100%)", display: "grid", gap: 16 }}>
        <section className="mini-card">
          <div className="eyebrow">ANEXSYS · CREDENCIAMENTO</div>
          <h1 className="title" style={{ fontSize: 28, marginTop: 8 }}>Começar o AnexSys</h1>
          <p className="subtitle">{offer?.trialDays ?? 30} dias grátis. O cartão de crédito é obrigatório e fica vinculado, sem cobrança nesse período. Depois o acesso para sozinho. O botão Pagar cobra o contrato de {offer?.months ?? 12} meses, em até 12 vezes sem juros, e devolve a mesma conta com os dados já cadastrados. A cobrança é da {offer?.seller ?? "BPI Governança"}, pela conta ASAAS.</p>
          <ul>
            {(offer?.resources?.length ? offer.resources : RESOURCES).map((item) => <li key={item}>{item}</li>)}
          </ul>
          <p className="os-rule-banner">{offer?.renewal ?? "No vencimento, o contrato renova pelo menor índice acumulado entre IPCA e IGP-M."} {offer?.card}</p>
          {plan ? (
            <p><strong>{plan.count}x de {money(plan.installmentCents)}</strong>{plan.lastInstallmentCents !== plan.installmentCents ? `, e a última de ${money(plan.lastInstallmentCents)}` : ""}. Total de {money(plan.annualCents)} no ano.</p>
          ) : <p>O valor anual será publicado pela BPI Governança antes da cobrança.</p>}
          <p>Depois da compra, a entrada fica em {offer?.loginHost ?? "meu.anexsys.com.br"}/código. Um domínio próprio pode apontar para esse acesso, e o nome escolhido abaixo é o que aparece para o cliente do estabelecimento.</p>
        </section>

        {result ? (
          <section className="mini-card">
            <h2>Conta aberta</h2>
            {result.status === "trial" || result.status === "active" ? (
              <p>A conta está aberta por {offer?.trialDays ?? 30} dias grátis. O usuário é {result.email}. O cartão ficou vinculado e ainda não foi cobrado. {result.emailSent ? "A senha foi enviada para esse e-mail." : `Anote a senha de primeiro acesso: ${result.temporaryPassword}.`} No fim dos 30 dias o acesso para. Em Pagar, a mesma conta volta com tudo o que foi cadastrado.</p>
            ) : (
              <p>O cartão está em análise. A senha sai por e-mail quando o vínculo confirmar.</p>
            )}
            <p>Entrada: {result.loginUrl}</p>
            <Link className="button" href={`/login?estabelecimento=${encodeURIComponent(result.establishmentCode)}`}>Entrar</Link>
          </section>
        ) : (
          <form className="mini-card form-grid" onSubmit={buy}>
            {error ? <div className="workspace-flash workspace-flash--error"><p>{error}</p></div> : null}
            <div className="os-header-grid">
              <label className="field"><span>Razão social</span><input name="legalName" required /></label>
              <label className="field"><span>Nome para o cliente</span><input name="tradeName" required /></label>
              <label className="field"><span>CNPJ</span><input name="cnpj" required inputMode="numeric" /></label>
              <label className="field"><span>Código do estabelecimento</span><input name="establishmentCode" required minLength={3} maxLength={20} /></label>
              <label className="field"><span>Responsável</span><input name="adminName" required /></label>
              <label className="field"><span>E-mail de acesso</span><input name="email" type="email" required /></label>
              <label className="field"><span>Celular com DDD</span><input name="phone" required inputMode="tel" /></label>
              <label className="field"><span>Parcelas sem juros</span>
                <select value={installments} onChange={(event) => setInstallments(Number(event.target.value))}>
                  {(offer?.plans.length ? offer.plans : [{ count: 12, installmentCents: 0, lastInstallmentCents: 0, annualCents: 0 }]).map((item) => (
                    <option key={item.count} value={item.count}>{item.count}x{item.installmentCents ? ` de ${money(item.installmentCents)}` : ""}</option>
                  ))}
                </select>
              </label>
            </div>
            <h2>Cartão de crédito</h2>
            <div className="os-header-grid">
              <label className="field"><span>Nome impresso</span><input name="holderName" required autoComplete="cc-name" /></label>
              <label className="field"><span>CPF do titular</span><input name="holderCpf" required inputMode="numeric" /></label>
              <label className="field"><span>Número do cartão</span><input name="cardNumber" required inputMode="numeric" autoComplete="cc-number" /></label>
              <label className="field"><span>Mês</span><input name="expiryMonth" required inputMode="numeric" placeholder="MM" maxLength={2} /></label>
              <label className="field"><span>Ano</span><input name="expiryYear" required inputMode="numeric" placeholder="AAAA" maxLength={4} /></label>
              <label className="field"><span>Código</span><input name="cvv" required inputMode="numeric" autoComplete="cc-csc" maxLength={4} /></label>
              <label className="field"><span>CEP do titular</span><input name="postalCode" required inputMode="numeric" /></label>
              <label className="field"><span>Número do endereço</span><input name="addressNumber" required /></label>
            </div>
            <label className="field">
              <span>Contrato</span>
              <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
              Aceito os 30 dias grátis com o cartão vinculado, e o contrato de 12 meses quando eu clicar em Pagar. A renovação usa o menor índice entre IPCA e IGP-M. A cobrança é da BPI Governança, na ASAAS.
            </label>
            <div className="button-row">
              <Link className="button-secondary" href="/login">Já tenho conta</Link>
              <button className="button" disabled={submitting || !offer?.ready || !accepted} type="submit">
                {submitting ? "Vinculando o cartão…" : offer?.ready ? "Começar os 30 dias grátis" : "Aguardando a cobrança ASAAS"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
