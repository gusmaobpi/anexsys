import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { TenantService } from 'src/modules/tenant/application/tenant/tenant.service';
import { deadlineInstant, gradeMinutes } from './dashboard-rules';
import {
  orderTone,
  personInitials,
  rankProductivity,
  sequenceLineClocks,
  workedMinutes,
  type OrderTone,
  type SequencedLine,
} from './floor-board.rules';

export type FloorBoardLine = SequencedLine & {
  title: string;
  detail: string;
  grade: number | null;
};

export type FloorBoardBag = {
  orderNo: string;
  tone: OrderTone;
  promisedAt: string;
  lines: FloorBoardLine[];
};

export type FloorBoardPerson = {
  userId: string;
  displayName: string;
  initials: string;
  hasPortrait: boolean;
  active: boolean;
  checkedInAt: string | null;
  pieces: number;
  points: number;
  pace: number;
  rank: number;
  bag: FloorBoardBag | null;
};

export type FloorBoard = {
  branchName: string;
  generatedAt: string;
  displayCode: string;
  leadHours: number;
  grades: Array<{ grade: number; minutes: number }>;
  people: FloorBoardPerson[];
  ranking: Array<{
    userId: string;
    displayName: string;
    initials: string;
    hasPortrait: boolean;
    active: boolean;
    pieces: number;
    points: number;
    pace: number;
    rank: number;
  }>;
};

type SessionRow = { userId: string; displayName: string; openedAt: Date; closedAt: Date | null; status: string };
type FinishRow = { userId: string; displayName: string; itemId: string | null; grade: number | null };
type BagRow = {
  id: string;
  orderNo: string;
  status: string;
  promisedDate: string;
  promisedTime: string | null;
  userId: string;
};
type ItemRow = {
  id: string;
  serviceOrderId: string;
  itemNo: number;
  description: string;
  complement: string | null;
  brand: string;
  product: string | null;
  service: string | null;
  grade: number | null;
};
type DiaryRow = { serviceOrderId: string; action: string; happenedAt: Date; itemId: string | null };
type VersionRow = { serviceOrderId: string; itemIds: unknown };

@Injectable()
export class FloorBoardService {
  constructor(
    @Inject(DataSource)
    private readonly dataSource: DataSource,
    @Inject(TenantService)
    private readonly tenantService: TenantService,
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
        WHERE tenant_id = $1 AND branch_id = $2 AND purpose = 'sewing'`,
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

  async portrait(code: string, userId: string) {
    const anchor = await this.findCode(code);
    if (!anchor) return null;
    const day = saoPauloDay(new Date());
    const rows = await this.dataSource.query(
      `SELECT u.portrait_mime_type AS "mimeType", u.portrait_base64 AS "contentBase64"
         FROM user_identities u
        WHERE u.id = $1
          AND u.tenant_id = $2
          AND u.portrait_base64 IS NOT NULL
          AND u.portrait_mime_type IS NOT NULL
          AND (
            EXISTS (
              SELECT 1 FROM floor_sessions s
               WHERE s.tenant_id = $2 AND s.branch_id = $3 AND s.user_id = u.id
                 AND s.purpose = 'production' AND s.status = 'active'
            )
            OR EXISTS (
              SELECT 1 FROM floor_diary_entries e
               WHERE e.tenant_id = $2 AND e.branch_id = $3 AND e.user_id = u.id
                 AND e.action = 'finish_item'
                 AND (e.happened_at AT TIME ZONE 'America/Sao_Paulo')::date = $4::date
            )
          )`,
      [userId, anchor.tenantId, anchor.branchId, day],
    );
    const row = rows[0] as { mimeType?: string; contentBase64?: string } | undefined;
    if (!row?.mimeType || !row.contentBase64) return null;
    return { mimeType: row.mimeType, contentBase64: row.contentBase64 };
  }

  private async compose(tenantId: string, branchId: string, now: Date): Promise<Omit<FloorBoard, 'displayCode'>> {
    const day = saoPauloDay(now);
    const dayStart = new Date(`${day}T00:00:00-03:00`);
    const tenant = await this.tenantService.getById(tenantId);
    const minutes = [
      tenant.grade1Minutes ?? 30,
      tenant.grade2Minutes ?? 60,
      tenant.grade3Minutes ?? 90,
      tenant.grade4Minutes ?? 180,
    ];
    const leadHours = tenant.delayAlertLeadHours ?? 2;
    const [branchRows, sessions, finishes] = await Promise.all([
      this.dataSource.query(
        `SELECT display_name AS "displayName" FROM branches WHERE id = $1 AND tenant_id = $2`,
        [branchId, tenantId],
      ),
      this.dataSource.query(
        `SELECT s.user_id AS "userId", u.display_name AS "displayName",
                s.opened_at AS "openedAt", s.closed_at AS "closedAt", s.status
           FROM floor_sessions s
           JOIN user_identities u ON u.id = s.user_id
          WHERE s.tenant_id = $1 AND s.branch_id = $2 AND s.purpose = 'production'
            AND (
              s.status = 'active'
              OR (s.opened_at AT TIME ZONE 'America/Sao_Paulo')::date = $3::date
              OR (s.closed_at AT TIME ZONE 'America/Sao_Paulo')::date = $3::date
            )`,
        [tenantId, branchId, day],
      ),
      this.dataSource.query(
        `SELECT e.user_id AS "userId", u.display_name AS "displayName",
                e.service_order_item_id AS "itemId", svc.difficulty_grade AS "grade"
           FROM floor_diary_entries e
           JOIN user_identities u ON u.id = e.user_id
           LEFT JOIN service_order_items i ON i.id = e.service_order_item_id
           LEFT JOIN atelier_services svc ON svc.id = i.service_id
          WHERE e.tenant_id = $1 AND e.branch_id = $2 AND e.action = 'finish_item'
            AND (e.happened_at AT TIME ZONE 'America/Sao_Paulo')::date = $3::date`,
        [tenantId, branchId, day],
      ),
    ]);

    const sessionRows = sessions as SessionRow[];
    const byUserSessions = new Map<string, SessionRow[]>();
    for (const row of sessionRows) {
      const list = byUserSessions.get(row.userId) ?? [];
      list.push(row);
      byUserSessions.set(row.userId, list);
    }
    const production = new Map<string, { displayName: string; pieces: number; points: number; seen: Set<string> }>();
    for (const row of finishes as FinishRow[]) {
      const current = production.get(row.userId) ?? {
        displayName: row.displayName,
        pieces: 0,
        points: 0,
        seen: new Set<string>(),
      };
      const key = row.itemId ?? `${current.pieces}`;
      if (current.seen.has(key)) continue;
      current.seen.add(key);
      current.pieces += 1;
      const grade = row.grade === null || row.grade === undefined ? null : Number(row.grade);
      current.points += gradeMinutes(minutes, grade) ?? 0;
      production.set(row.userId, current);
    }

    const activeIds = [...byUserSessions.entries()]
      .filter(([, list]) => list.some((row) => row.status === 'active'))
      .map(([userId]) => userId);
    const rankedIds = new Set<string>([...byUserSessions.keys(), ...production.keys()]);
    const portraits = await this.portraits(tenantId, [...rankedIds]);
    const bags = activeIds.length > 0 ? await this.bags(tenantId, branchId, activeIds, minutes, leadHours, now) : new Map();

    const paceRows = [...rankedIds].map((userId) => {
      const made = production.get(userId);
      const list = byUserSessions.get(userId) ?? [];
      const displayName = portraits.get(userId)?.displayName ?? made?.displayName ?? list[0]?.displayName ?? 'Costureira';
      return {
        userId,
        displayName,
        pieces: made?.pieces ?? 0,
        points: made?.points ?? 0,
        elapsedMinutes: workedMinutes(
          list.map((row) => ({ openedAt: new Date(row.openedAt), closedAt: row.closedAt ? new Date(row.closedAt) : null })),
          now,
          dayStart,
        ),
      };
    });
    const ranking = rankProductivity(paceRows);
    const rankByUser = new Map(ranking.map((row) => [row.userId, row]));

    const people: FloorBoardPerson[] = activeIds.map((userId) => {
      const score = rankByUser.get(userId);
      const list = byUserSessions.get(userId) ?? [];
      const activeSession = list
        .filter((row) => row.status === 'active')
        .sort((left, right) => new Date(left.openedAt).getTime() - new Date(right.openedAt).getTime())[0];
      const portrait = portraits.get(userId);
      const displayName = score?.displayName ?? portrait?.displayName ?? 'Costureira';
      return {
        userId,
        displayName,
        initials: personInitials(displayName),
        hasPortrait: Boolean(portrait?.hasPortrait),
        active: true,
        checkedInAt: activeSession ? new Date(activeSession.openedAt).toISOString() : null,
        pieces: score?.pieces ?? 0,
        points: score?.points ?? 0,
        pace: score?.pace ?? 0,
        rank: score?.rank ?? ranking.length,
        bag: bags.get(userId) ?? null,
      };
    });
    people.sort((left, right) => bagWeight(left) - bagWeight(right) || left.rank - right.rank || left.displayName.localeCompare(right.displayName, 'pt-BR'));

    return {
      branchName: (branchRows[0] as { displayName?: string } | undefined)?.displayName ?? 'Filial',
      generatedAt: now.toISOString(),
      leadHours,
      grades: minutes.map((value, index) => ({ grade: index + 1, minutes: value })),
      people,
      ranking: ranking.map((row) => {
        const portrait = portraits.get(row.userId);
        const active = activeIds.includes(row.userId);
        return {
          userId: row.userId,
          displayName: row.displayName,
          initials: personInitials(row.displayName),
          hasPortrait: Boolean(portrait?.hasPortrait),
          active,
          pieces: row.pieces,
          points: row.points,
          pace: row.pace,
          rank: row.rank,
        };
      }),
    };
  }

  private async portraits(tenantId: string, userIds: string[]) {
    const map = new Map<string, { displayName: string; hasPortrait: boolean }>();
    if (userIds.length === 0) return map;
    const rows = await this.dataSource.query(
      `SELECT id, display_name AS "displayName",
              portrait_mime_type AS "mimeType", portrait_base64 AS "contentBase64"
         FROM user_identities
        WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, userIds],
    );
    for (const row of rows as Array<{ id: string; displayName: string; mimeType: string | null; contentBase64: string | null }>) {
      map.set(row.id, { displayName: row.displayName, hasPortrait: Boolean(row.mimeType && row.contentBase64) });
    }
    return map;
  }

  private async bags(
    tenantId: string,
    branchId: string,
    userIds: string[],
    minutes: number[],
    leadHours: number,
    now: Date,
  ) {
    const orders = (await this.dataSource.query(
      `SELECT id, order_no AS "orderNo", status,
              promised_delivery_date::text AS "promisedDate",
              promised_delivery_time AS "promisedTime",
              floor_holder_user_id AS "userId"
         FROM service_orders
        WHERE tenant_id = $1 AND branch_id = $2 AND is_deleted = false
          AND floor_holder_user_id = ANY($3::uuid[])
        ORDER BY updated_at DESC`,
      [tenantId, branchId, userIds],
    )) as BagRow[];
    const result = new Map<string, FloorBoardBag>();
    if (orders.length === 0) return result;
    const orderIds = orders.map((order) => order.id);
    const [items, diary, versions] = await Promise.all([
      this.dataSource.query(
        `SELECT i.id, i.service_order_id AS "serviceOrderId", i.item_no AS "itemNo",
                i.description, i.complement, i.brand,
                gp.display_name AS "product", svc.display_name AS "service",
                svc.difficulty_grade AS "grade"
           FROM service_order_items i
           LEFT JOIN garment_products gp ON gp.id = i.product_id
           LEFT JOIN atelier_services svc ON svc.id = i.service_id
          WHERE i.tenant_id = $1 AND i.is_deleted = false AND i.service_order_id = ANY($2::uuid[])
          ORDER BY i.item_no ASC`,
        [tenantId, orderIds],
      ),
      this.dataSource.query(
        `SELECT service_order_id AS "serviceOrderId", action, happened_at AS "happenedAt",
                service_order_item_id AS "itemId"
           FROM floor_diary_entries
          WHERE tenant_id = $1 AND branch_id = $2 AND service_order_id = ANY($3::uuid[])
            AND action IN ('pick_up', 'pick_up_rework', 'finish_item')
          ORDER BY happened_at ASC`,
        [tenantId, branchId, orderIds],
      ),
      this.dataSource.query(
        `SELECT po.service_order_id AS "serviceOrderId", v.affected_service_order_item_ids AS "itemIds"
           FROM production_orders po
           JOIN production_order_versions v
             ON v.production_order_id = po.id AND v.is_active = true
            AND v.version_reason IN ('rework', 'warranty_execution', 'corrective_production')
          WHERE po.tenant_id = $1 AND po.is_deleted = false AND po.service_order_id = ANY($2::uuid[])
          ORDER BY v.version_no DESC`,
        [tenantId, orderIds],
      ),
    ]);
    const itemsByOrder = new Map<string, ItemRow[]>();
    for (const item of items as ItemRow[]) {
      const list = itemsByOrder.get(item.serviceOrderId) ?? [];
      list.push(item);
      itemsByOrder.set(item.serviceOrderId, list);
    }
    const diaryByOrder = new Map<string, DiaryRow[]>();
    for (const entry of diary as DiaryRow[]) {
      const list = diaryByOrder.get(entry.serviceOrderId) ?? [];
      list.push(entry);
      diaryByOrder.set(entry.serviceOrderId, list);
    }
    const reworkByOrder = new Map<string, string[]>();
    for (const version of versions as VersionRow[]) {
      if (!reworkByOrder.has(version.serviceOrderId)) {
        reworkByOrder.set(version.serviceOrderId, readIdList(version.itemIds));
      }
    }
    for (const order of orders) {
      if (result.has(order.userId)) continue;
      const source = itemsByOrder.get(order.id) ?? [];
      const reworkIds = order.status === 'in_rework' ? reworkByOrder.get(order.id) ?? [] : [];
      const visible = reworkIds.length > 0 ? source.filter((item) => reworkIds.includes(item.id)) : source;
      const entries = diaryByOrder.get(order.id) ?? [];
      const pickAction = order.status === 'in_rework' ? 'pick_up_rework' : 'pick_up';
      const picks = entries.filter((entry) => entry.action === pickAction);
      const fallbackPicks = entries.filter((entry) => entry.action === 'pick_up' || entry.action === 'pick_up_rework');
      const pickedAt = (picks.at(-1) ?? fallbackPicks.at(-1))?.happenedAt ?? null;
      const anchor = pickedAt ? new Date(pickedAt) : null;
      const finishes = entries
        .filter((entry) => entry.action === 'finish_item' && entry.itemId && (!anchor || new Date(entry.happenedAt).getTime() >= anchor.getTime()))
        .map((entry) => ({ itemId: entry.itemId as string, at: new Date(entry.happenedAt) }));
      const clocks = sequenceLineClocks(
        visible.map((item) => ({
          id: item.id,
          itemNo: Number(item.itemNo),
          estimatedMinutes: gradeMinutes(minutes, item.grade === null || item.grade === undefined ? null : Number(item.grade)),
        })),
        anchor,
        finishes,
        now,
      );
      const clockById = new Map(clocks.map((line) => [line.id, line]));
      const deadline = deadlineInstant(String(order.promisedDate).slice(0, 10), order.promisedTime);
      result.set(order.userId, {
        orderNo: order.orderNo,
        tone: orderTone(order.status, deadline, now, leadHours),
        promisedAt: deadline.toISOString(),
        lines: visible.map((item) => {
          const clock = clockById.get(item.id);
          const title = item.service?.trim() || item.description?.trim() || 'Serviço';
          const detail = [item.product?.trim(), item.brand?.trim(), item.complement?.trim()].filter(Boolean).join(' · ');
          return {
            id: item.id,
            itemNo: Number(item.itemNo),
            estimatedMinutes: clock?.estimatedMinutes ?? null,
            phase: clock?.phase ?? 'waiting',
            startedAt: clock?.startedAt ?? null,
            finishedAt: clock?.finishedAt ?? null,
            elapsedMinutes: clock?.elapsedMinutes ?? null,
            remainingMinutes: clock?.remainingMinutes ?? null,
            tone: clock?.tone ?? 'neutral',
            blink: clock?.blink ?? false,
            title,
            detail,
            grade: item.grade === null || item.grade === undefined ? null : Number(item.grade),
          };
        }),
      });
    }
    return result;
  }

  private async ensureCode(tenantId: string, branchId: string, actorUserId: string) {
    const existing = await this.dataSource.query(
      `SELECT code_value AS "code"
         FROM floor_display_codes
        WHERE tenant_id = $1 AND branch_id = $2 AND purpose = 'sewing'`,
      [tenantId, branchId],
    );
    if (existing[0]?.code) return String(existing[0].code);
    const code = randomUUID();
    await this.dataSource.query(
      `INSERT INTO floor_display_codes (id, tenant_id, branch_id, purpose, code_value, created_by, updated_by)
       VALUES ($1, $2, $3, 'sewing', $4, $5, $5)
       ON CONFLICT (branch_id, purpose) DO NOTHING`,
      [randomUUID(), tenantId, branchId, code, actorUserId],
    );
    const stored = await this.dataSource.query(
      `SELECT code_value AS "code"
         FROM floor_display_codes
        WHERE tenant_id = $1 AND branch_id = $2 AND purpose = 'sewing'`,
      [tenantId, branchId],
    );
    return String(stored[0]?.code ?? code);
  }

  private async findCode(code: string) {
    const rows = await this.dataSource.query(
      `SELECT tenant_id AS "tenantId", branch_id AS "branchId", code_value AS "code"
         FROM floor_display_codes
        WHERE code_value = $1 AND purpose = 'sewing'`,
      [code],
    );
    return (rows[0] as { tenantId: string; branchId: string; code: string } | undefined) ?? null;
  }
}

function bagWeight(person: FloorBoardPerson) {
  if (!person.bag) return 3;
  if (person.bag.tone === 'late') return 0;
  if (person.bag.tone === 'soon') return 1;
  return 2;
}

function saoPauloDay(now: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function readIdList(value: unknown): string[] {
  const parsed = typeof value === 'string' ? parseJson(value) : value;
  return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return [];
  }
}
