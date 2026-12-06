"use client";

import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";

type Line = { materialId: string; name: string; unit: string; quantity: string; unitPrice: string | null };
type Quote = { orderNo: string | null; status: string; supplierName: string; branchName: string; editable: boolean; lines: Line[] };

async function publicJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(init?.headers as Record<string, string> | undefined) },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload && typeof payload === "object" && "message" in payload ? String(payload.message) : "A cotação não abriu.");
  return payload as T;
}

export default function PurchaseQuotePage() {
  const params = useParams<{ token: string }>();
  const token = params.token;
  const [quote, setQuote] = useState<Quote | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void publicJson<Quote>(`/api/v1/public/purchase-quotes/${token}`).then((row) => {
      setQuote(row);
      setPrices(Object.fromEntries(row.lines.map((line) => [line.materialId, line.unitPrice ?? ""])));
    }).catch((reason: Error) => setError(reason.message));
  }, [token]);
  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      const saved = await publicJson<Quote>(`/api/v1/public/purchase-quotes/${token}`, {
        method: "POST",
        body: JSON.stringify({ lines: Object.entries(prices).map(([materialId, unitPrice]) => ({ materialId, unitPrice: Number(unitPrice) })) }),
      });
      setQuote(saved);
      setError(null);
      setMessage("Preço enviado. A ordem de compra foi atualizada.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "O preço não foi enviado.");
    }
  }
  if (!quote) return <main className="mini-card"><p>{error || "Abrindo a cotação…"}</p></main>;
  return (
    <main className="mini-card cadastro-form">
      <h1>Cotação {quote.orderNo}</h1>
      <p>{quote.branchName} · {quote.supplierName}</p>
      {message ? <p className="os-rule-banner">{message}</p> : null}
      {error ? <p className="os-rule-banner">{error}</p> : null}
      <form className="form-grid" onSubmit={save}>
        {quote.lines.map((line) => (
          <label className="field" key={line.materialId}>
            <span>{line.name} · {Number(line.quantity)} {line.unit}</span>
            <input inputMode="decimal" value={prices[line.materialId] ?? ""} disabled={!quote.editable} onChange={(event) => setPrices((current) => ({ ...current, [line.materialId]: event.target.value }))} required />
          </label>
        ))}
        {quote.editable ? <button className="button" type="submit">Enviar preço</button> : <p>Esta cotação já foi encerrada.</p>}
      </form>
    </main>
  );
}
