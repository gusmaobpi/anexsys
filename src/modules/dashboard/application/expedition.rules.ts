const READY = 'ready_for_pickup';
const SILENT = new Set(['picked_up', 'cancelled']);

export function expeditionLane(promisedAt: Date, now: Date): 'ready' | 'overdue' {
  return promisedAt.getTime() < now.getTime() ? 'overdue' : 'ready';
}

export function pendingFamilyOrderNos(siblings: Array<{ orderNo: string; status: string }>): string[] {
  return siblings
    .filter((row) => row.status !== READY && !SILENT.has(row.status))
    .map((row) => row.orderNo)
    .sort((left, right) => left.localeCompare(right, 'pt-BR'));
}

export function familyNotice(orderNos: string[]): string | null {
  if (orderNos.length === 0) return null;
  if (orderNos.length === 1) return `Ainda existe a sacola ${orderNos[0]} em produção.`;
  const last = orderNos[orderNos.length - 1];
  const head = orderNos.slice(0, -1).join(', ');
  return `Ainda existem as sacolas ${head} e ${last} em produção.`;
}

export function shelfLabel(shelf: string | null, row: string | null): string {
  const parts = [shelf ? `Prateleira ${shelf}` : null, row ? `Fila ${row}` : null].filter((part): part is string => Boolean(part));
  return parts.join(' · ') || 'Sem lugar';
}

export function shelfCoordinate(value: string | null | undefined): string | null {
  const clean = (value ?? '').replace(/\s+/g, ' ').trim().slice(0, 50);
  return clean || null;
}
