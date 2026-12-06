"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { describeWorkspaceError } from "@/components/ui/workspace-flash";

type ApiJson = <T>(path: string, init?: RequestInit) => Promise<T>;
type Material = { id: string; name: string; unit: string; status: string };
type Part = { id: string; quantity: string; shortage: string; status: string; materialName: string; unit: string };

const STATUS: Record<string, string> = { planned: "Prevista", used: "Usada", cancelled: "Cancelada" };

function qty(value: string) {
  const number = Number(value);
  return Number.isFinite(number) ? String(number) : value;
}

export function SparePartsPanel({ apiJson, canWrite, serviceOrderId }: { apiJson: ApiJson; canWrite: boolean; serviceOrderId: string }) {
  const [enabled, setEnabled] = useState(false);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [parts, setParts] = useState<Part[]>([]);
  const [materialId, setMaterialId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const flag = await apiJson<{ enabled: boolean }>("/stock/module");
    setEnabled(flag.enabled === true);
    if (!flag.enabled) return;
    const [nextParts, nextMaterials] = await Promise.all([
      apiJson<{ parts: Part[] }>(`/stock/service-orders/${serviceOrderId}/parts`),
      apiJson<Material[]>("/stock/materials"),
    ]);
    setParts(nextParts.parts);
    setMaterials(nextMaterials.filter((item) => item.status === "active"));
  }, [apiJson, serviceOrderId]);

  useEffect(() => {
    void load().catch(() => setEnabled(false));
  }, [load]);

  async function add(event: FormEvent) {
    event.preventDefault();
    setNote(null);
    try {
      const next = await apiJson<{ parts: Part[] }>(`/stock/service-orders/${serviceOrderId}/parts`, {
        method: "POST",
        body: JSON.stringify({ materialId, quantity: Number(quantity) }),
      });
      setParts(next.parts);
      setQuantity("1");
    } catch (reason) {
      setNote(describeWorkspaceError(reason, "A peça não entrou na OS."));
    }
  }

  async function act(partId: string, action: "use" | "cancel") {
    setNote(null);
    try {
      const next = await apiJson<{ parts: Part[] }>(`/stock/service-orders/${serviceOrderId}/parts/${partId}/${action}`, { method: "POST" });
      setParts(next.parts);
    } catch (reason) {
      setNote(describeWorkspaceError(reason, "A peça não foi atualizada."));
    }
  }

  if (!enabled) return null;
  return (
    <div className="mini-section">
      <h4>Peças de reposição</h4>
      <p className="os-rule-banner">Materiais deste conserto. Não entram no produto da roupa nem no preço. O uso baixa o estoque da filial.</p>
      {note ? <p className="os-rule-banner">{note}</p> : null}
      {canWrite ? (
        <form className="form-grid" onSubmit={add}>
          <label className="field">
            <span>Material</span>
            <select value={materialId} onChange={(event) => setMaterialId(event.target.value)} required>
              <option value="">Escolha</option>
              {materials.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.unit})</option>)}
            </select>
          </label>
          <label className="field">
            <span>Quantidade</span>
            <input type="number" min="0.0001" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
          </label>
          <div className="button-row"><button className="button" type="submit">Incluir peça</button></div>
        </form>
      ) : null}
      {materials.length === 0 ? <p className="os-rule-banner">Cadastre as peças em Materiais. Elas passam a aparecer aqui.</p> : null}
      <div className="data-table-wrapper">
        <table className="data-table">
          <thead><tr><th>Material</th><th>Quantidade</th><th>Situação</th><th>Falta</th><th></th></tr></thead>
          <tbody>
            {parts.map((part) => (
              <tr key={part.id}>
                <td>{part.materialName}</td>
                <td>{qty(part.quantity)} {part.unit}</td>
                <td>{STATUS[part.status] ?? part.status}</td>
                <td>{Number(part.shortage) > 0 ? qty(part.shortage) : "—"}</td>
                <td>
                  {canWrite && part.status === "planned" ? (
                    <div className="table-actions">
                      <button className="button-secondary" type="button" onClick={() => void act(part.id, "use")}>Usar</button>
                      <button className="button-secondary" type="button" onClick={() => void act(part.id, "cancel")}>Cancelar</button>
                    </div>
                  ) : null}
                  {canWrite && part.status === "used" ? (
                    <button className="button-secondary" type="button" onClick={() => void act(part.id, "cancel")}>Devolver</button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
