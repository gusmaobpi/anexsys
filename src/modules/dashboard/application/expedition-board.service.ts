import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { deadlineInstant } from 'src/modules/dashboard/application/dashboard-rules';
import {
  expeditionLane,
  familyNotice,
  pendingFamilyOrderNos,
  shelfCoordinate,
  shelfLabel,
} from 'src/modules/dashboard/application/expedition.rules';
import { DomainValidationError } from 'src/shared/errors/domain-validation.error';
import { EntityNotFoundError } from 'src/shared/errors/entity-not-found.error';

const READY = 'ready_for_pickup';

export type ExpeditionLine = {
  id: string;
  itemNo: number;
  title: string;
  detail: string;
};

export type ExpeditionBag = {
  serviceOrderId: string;
  orderNo: string;
  customerName: string;
  promisedAt: string;
  locationLabel: string;
  notice: string | null;
  lines: ExpeditionLine[];
};

export type ExpeditionCall = {
  id: string;
  serviceOrderId: string;
  calledAt: string;
  notice: string | null;
  bags: ExpeditionBag[];
};

export type ExpeditionBoard = {
  branchName: string;
  generatedAt: string;
  displayCode: string;
  ready: ExpeditionBag[];
  overdue: ExpeditionBag[];
  calls: ExpeditionCall[];
};

type OrderRow = {
  id: string;
  orderNo: string;
  groupId: string | null;
  status: string;
  promisedDate: string;
  promisedTime: string | null;
  customerName: string;
};

type ItemRow = {
  id: string;
  serviceOrderId: string;
  itemNo: number;
  description: string | null;
  complement: string | null;
  product: string | null;
  service: string | null;
};

type PlaceRow = { serviceOrderId: string; displayLabel: string | null };

@Injectable()
export class ExpeditionBoardService {
  constructor(
    @Inject(DataSource)
    private readonly dataSource: DataSource,
  ) {}

  async openForBranch(tenantId: string, branchId: string, actorUserId: string, now = new Date()) {
    const displayCode = await this.ensureCode(tenantId, branchId, actorUserId);
    const board = await this.compose(tenantId, branchId, now);
    return { ...board, displayCode };
  }

  async rotate(tenantId: string, branchId: string, actorUserId: string) {
    const code = randomUUID();
    await this.ensureCode(tenantId, branchId, actorUserId);
    await this.dataSource.query(
      `UPDATE floor_display_codes
          SET code_value = $3, updated_at = now(), updated_by = $4
        WHERE tenant_id = $1 AND branch_id = $2 AND purpose = 'expedition'`,
      [tenantId, branchId, code, actorUserId],
    );
    return { displayCode: code };
  }

  async openPublic(code: string, now = new Date()) {
    const anchor = await this.findCode(code);
    if (!anchor) return null;
    const board = await this.compose(anchor.tenantId, anchor.branchId, now);
    return { ...board, displayCode: anchor.code };
  }

  async call(tenantId: string, branchId: string, serviceOrderId: string, actorUserId: string) {
    const order = await this.requireReadyOrder(tenantId, branchId, serviceOrderId);
    const id = randomUUID();
    await this.dataSource.query(
      `INSERT INTO expedition_calls (id, tenant_id, branch_id, service_order_id, called_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (service_order_id) WHERE closed_at IS NULL DO NOTHING`,
      [id, tenantId, branchId, order.id, actorUserId],
    );
    const rows = await this.dataSource.query(
      `SELECT id, called_at AS "calledAt"
         FROM expedition_calls
        WHERE tenant_id = $1 AND service_order_id = $2 AND closed_at IS NULL`,
      [tenantId, order.id],
    );
    const saved = rows[0] as { id: string; calledAt: Date } | undefined;
    if (!saved) throw new DomainValidationError('O chamado não foi aberto.');
    return { id: saved.id, serviceOrderId: order.id, orderNo: order.orderNo, calledAt: new Date(saved.calledAt).toISOString() };
  }

  async close(tenantId: string, branchId: string, serviceOrderId: string, reason: 'delivered' | 'cancelled') {
    const rows = await this.dataSource.query(
      `UPDATE expedition_calls
          SET closed_at = now(), close_reason = $4
        WHERE tenant_id = $1 AND branch_id = $2 AND service_order_id = $3 AND closed_at IS NULL
        RETURNING id`,
      [tenantId, branchId, serviceOrderId, reason],
    );
    return { closed: rows.length > 0 };
  }

  async placeShelf(
    tenantId: string,
    serviceOrderId: string,
    actorUserId: string,
    shelf: string | null | undefined,
    row: string | null | undefined,
  ) {
    const shelfCode = shelfCoordinate(shelf);
    const rowCode = shelfCoordinate(row);
    if (!shelfCode && !rowCode) return null;
    const orders = await this.dataSource.query(
      `SELECT id, branch_id AS "branchId"
         FROM service_orders
        WHERE id = $1 AND tenant_id = $2 AND is_deleted = false`,
      [serviceOrderId, tenantId],
    );
    const order = orders[0] as { id: string; branchId: string } | undefined;
    if (!order) throw new EntityNotFoundError('Ordem de serviço não encontrada.');
    const label = shelfLabel(shelfCode, rowCode);
    await this.dataSource.transaction(async (manager) => {
      const current = (await manager.query(
        `SELECT l.shelf_code AS "shelfCode", l.row_code AS "rowCode"
           FROM storage_location_assignments a
           JOIN storage_locations l ON l.id = a.storage_location_id
          WHERE a.tenant_id = $1 AND a.service_order_id = $2 AND a.is_current = true
          LIMIT 1`,
        [tenantId, order.id],
      )) as Array<{ shelfCode: string | null; rowCode: string | null }>;
      if (current[0] && current[0].shelfCode === shelfCode && current[0].rowCode === rowCode) return;

      const found = (await manager.query(
        `SELECT id
           FROM storage_locations
          WHERE tenant_id = $1 AND branch_id = $2 AND is_deleted = false
            AND area = 'expedicao'
            AND corridor IS NULL AND cabinet_code IS NULL AND drawer_code IS NULL
            AND shelf_code IS NOT DISTINCT FROM $3
            AND row_code IS NOT DISTINCT FROM $4
          ORDER BY created_at ASC
          LIMIT 1`,
        [tenantId, order.branchId, shelfCode, rowCode],
      )) as Array<{ id: string }>;
      let locationId = found[0]?.id;
      if (!locationId) {
        locationId = randomUUID();
        await manager.query(
          `INSERT INTO storage_locations (
             id, tenant_id, branch_id, area, corridor, row_code, shelf_code, cabinet_code, drawer_code,
             display_label, status, created_by, updated_by
           ) VALUES ($1, $2, $3, 'expedicao', NULL, $4, $5, NULL, NULL, $6, 'active', $7, $7)`,
          [locationId, tenantId, order.branchId, rowCode, shelfCode, label, actorUserId],
        );
      }
      await manager.query(
        `UPDATE storage_location_assignments
            SET is_current = false, released_at = now(), updated_at = now(), updated_by = $3
          WHERE tenant_id = $1 AND service_order_id = $2 AND is_current = true`,
        [tenantId, order.id, actorUserId],
      );
      await manager.query(
        `INSERT INTO storage_location_assignments (
           id, tenant_id, branch_id, service_order_id, storage_location_id,
           assigned_at, is_current, assignment_reason, created_by, updated_by
         ) VALUES ($1, $2, $3, $4, $5, now(), true, 'expedicao', $6, $6)`,
        [randomUUID(), tenantId, order.branchId, order.id, locationId, actorUserId],
      );
    });
    return { locationLabel: label };
  }

  private async compose(tenantId: string, branchId: string, now: Date): Promise<Omit<ExpeditionBoard, 'displayCode'>> {
    await this.dataSource.query(
      `UPDATE expedition_calls c
          SET closed_at = now(), close_reason = 'delivered'
         FROM service_orders so
        WHERE c.service_order_id = so.id
          AND c.tenant_id = $1 AND c.branch_id = $2 AND c.closed_at IS NULL
          AND (so.status <> $3 OR so.is_deleted = true)`,
      [tenantId, branchId, READY],
    );
    const [branchRows, orders, calls] = await Promise.all([
      this.dataSource.query(
        `SELECT display_name AS "displayName" FROM branches WHERE id = $1 AND tenant_id = $2`,
        [branchId, tenantId],
      ) as Promise<Array<{ displayName?: string }>>,
      this.dataSource.query(
        `SELECT so.id, so.order_no AS "orderNo", so.group_id AS "groupId", so.status,
                so.promised_delivery_date::text AS "promisedDate",
                so.promised_delivery_time AS "promisedTime",
                c.legal_name AS "customerName"
           FROM service_orders so
           JOIN customers c ON c.id = so.customer_id
          WHERE so.tenant_id = $1 AND so.branch_id = $2 AND so.is_deleted = false
            AND so.status = $3
          ORDER BY so.promised_delivery_date ASC, so.order_no ASC`,
        [tenantId, branchId, READY],
      ) as Promise<OrderRow[]>,
      this.dataSource.query(
        `SELECT id, service_order_id AS "serviceOrderId", called_at AS "calledAt"
           FROM expedition_calls
          WHERE tenant_id = $1 AND branch_id = $2 AND closed_at IS NULL
          ORDER BY called_at DESC`,
        [tenantId, branchId],
      ) as Promise<Array<{ id: string; serviceOrderId: string; calledAt: Date }>>,
    ]);

    const groupIds = [...new Set(orders.map((order) => order.groupId).filter((id): id is string => Boolean(id)))];
    const family = groupIds.length
      ? ((await this.dataSource.query(
          `SELECT id, order_no AS "orderNo", group_id AS "groupId", status
             FROM service_orders
            WHERE tenant_id = $1 AND branch_id = $2 AND is_deleted = false AND group_id = ANY($3::uuid[])`,
          [tenantId, branchId, groupIds],
        )) as Array<{ id: string; orderNo: string; groupId: string; status: string }>)
      : [];
    const bags = await this.bagsFor(tenantId, orders, family);
    const ready: ExpeditionBag[] = [];
    const overdue: ExpeditionBag[] = [];
    for (const bag of bags.values()) {
      const lane = expeditionLane(new Date(bag.promisedAt), now);
      (lane === 'overdue' ? overdue : ready).push(bag);
    }
    const byTime = (left: ExpeditionBag, right: ExpeditionBag) =>
      left.promisedAt.localeCompare(right.promisedAt) || left.orderNo.localeCompare(right.orderNo, 'pt-BR');
    ready.sort(byTime);
    overdue.sort(byTime);

    const openCalls: ExpeditionCall[] = [];
    for (const call of calls) {
      const focus = orders.find((order) => order.id === call.serviceOrderId);
      if (!focus) continue;
      const members = focus.groupId ? family.filter((row) => row.groupId === focus.groupId) : [focus];
      const cardBags = members
        .filter((member) => member.status === READY)
        .map((member) => bags.get(member.id))
        .filter((bag): bag is ExpeditionBag => Boolean(bag))
        .sort((left, right) => left.orderNo.localeCompare(right.orderNo, 'pt-BR'));
      if (cardBags.length === 0) continue;
      const others = members.filter((member) => member.id !== focus.id);
      openCalls.push({
        id: call.id,
        serviceOrderId: call.serviceOrderId,
        calledAt: new Date(call.calledAt).toISOString(),
        notice: familyNotice(pendingFamilyOrderNos(others)),
        bags: cardBags.map((bag) => ({ ...bag, notice: null })),
      });
    }

    return {
      branchName: branchRows[0]?.displayName?.trim() || 'Filial',
      generatedAt: now.toISOString(),
      ready,
      overdue,
      calls: openCalls,
    };
  }

  private async bagsFor(
    tenantId: string,
    orders: OrderRow[],
    family: Array<{ id: string; orderNo: string; groupId: string; status: string }>,
  ) {
    const result = new Map<string, ExpeditionBag>();
    if (orders.length === 0) return result;
    const orderIds = orders.map((order) => order.id);
    const [items, places] = await Promise.all([
      this.dataSource.query(
        `SELECT i.id, i.service_order_id AS "serviceOrderId", i.item_no AS "itemNo",
                i.description, i.complement,
                gp.display_name AS "product", svc.display_name AS "service"
           FROM service_order_items i
           LEFT JOIN garment_products gp ON gp.id = i.product_id
           LEFT JOIN atelier_services svc ON svc.id = i.service_id
          WHERE i.tenant_id = $1 AND i.is_deleted = false AND i.service_order_id = ANY($2::uuid[])
          ORDER BY i.item_no ASC`,
        [tenantId, orderIds],
      ) as Promise<ItemRow[]>,
      this.dataSource.query(
        `SELECT a.service_order_id AS "serviceOrderId", l.display_label AS "displayLabel"
           FROM storage_location_assignments a
           JOIN storage_locations l ON l.id = a.storage_location_id
          WHERE a.tenant_id = $1 AND a.is_current = true AND a.service_order_id = ANY($2::uuid[])`,
        [tenantId, orderIds],
      ) as Promise<PlaceRow[]>,
    ]);
    const linesByOrder = new Map<string, ExpeditionLine[]>();
    for (const item of items) {
      const list = linesByOrder.get(item.serviceOrderId) ?? [];
      list.push({
        id: item.id,
        itemNo: Number(item.itemNo) || list.length + 1,
        title: (item.product || item.description || 'Peça').trim(),
        detail: lineDetail(item),
      });
      linesByOrder.set(item.serviceOrderId, list);
    }
    const placeByOrder = new Map(places.map((place) => [place.serviceOrderId, place.displayLabel?.trim() || 'Sem lugar']));
    for (const order of orders) {
      const siblings = order.groupId ? family.filter((row) => row.groupId === order.groupId && row.id !== order.id) : [];
      const promised = deadlineInstant(order.promisedDate, order.promisedTime);
      result.set(order.id, {
        serviceOrderId: order.id,
        orderNo: order.orderNo,
        customerName: order.customerName?.trim() || 'Cliente',
        promisedAt: promised.toISOString(),
        locationLabel: placeByOrder.get(order.id) || 'Sem lugar',
        notice: familyNotice(pendingFamilyOrderNos(siblings)),
        lines: linesByOrder.get(order.id) ?? [],
      });
    }
    return result;
  }

  private async requireReadyOrder(tenantId: string, branchId: string, serviceOrderId: string) {
    const rows = await this.dataSource.query(
      `SELECT id, order_no AS "orderNo", status, branch_id AS "branchId"
         FROM service_orders
        WHERE id = $1 AND tenant_id = $2 AND is_deleted = false`,
      [serviceOrderId, tenantId],
    );
    const order = rows[0] as { id: string; orderNo: string; status: string; branchId: string } | undefined;
    if (!order || order.branchId !== branchId) throw new EntityNotFoundError('Ordem de serviço não encontrada.');
    if (order.status !== READY) {
      throw new DomainValidationError('Só é possível chamar a expedição quando a OS está pronta para retirada.');
    }
    return order;
  }

  private async ensureCode(tenantId: string, branchId: string, actorUserId: string) {
    const existing = await this.dataSource.query(
      `SELECT code_value AS "code"
         FROM floor_display_codes
        WHERE tenant_id = $1 AND branch_id = $2 AND purpose = 'expedition'`,
      [tenantId, branchId],
    );
    if (existing[0]?.code) return String(existing[0].code);
    const code = randomUUID();
    await this.dataSource.query(
      `INSERT INTO floor_display_codes (id, tenant_id, branch_id, purpose, code_value, created_by, updated_by)
       VALUES ($1, $2, $3, 'expedition', $4, $5, $5)
       ON CONFLICT (branch_id, purpose) DO NOTHING`,
      [randomUUID(), tenantId, branchId, code, actorUserId],
    );
    const stored = await this.dataSource.query(
      `SELECT code_value AS "code"
         FROM floor_display_codes
        WHERE tenant_id = $1 AND branch_id = $2 AND purpose = 'expedition'`,
      [tenantId, branchId],
    );
    return String(stored[0]?.code ?? code);
  }

  private async findCode(code: string) {
    const rows = await this.dataSource.query(
      `SELECT tenant_id AS "tenantId", branch_id AS "branchId", code_value AS "code"
         FROM floor_display_codes
        WHERE code_value = $1 AND purpose = 'expedition'`,
      [code],
    );
    return (rows[0] as { tenantId: string; branchId: string; code: string } | undefined) ?? null;
  }
}

function lineDetail(item: ItemRow) {
  const service = item.service?.trim() || '';
  const complement = item.complement?.trim() || '';
  if (service && complement && service !== complement) return `${service} · ${complement}`;
  return service || complement;
}
