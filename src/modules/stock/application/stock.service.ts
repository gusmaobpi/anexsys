import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { DomainValidationError } from 'src/shared/errors/domain-validation.error';
import { FinanceLedger } from 'src/modules/finance/application/finance/finance-ledger';
import { cnpjDigits, isValidCnpj } from 'src/modules/registry/application/cnpj.rules';
import { movementAverage, purchaseMessage, purchaseSuggestion, reorderPoint, whatsappPurchaseUrl } from './stock.rules';

type MaterialInput = { name: string; unit?: string; supplierId?: string; leadTimeDays?: number; status?: 'active' | 'inactive' };
type SupplierInput = {
  name: string;
  phone?: string;
  status?: 'active' | 'inactive';
  cnpj?: string;
  tradeName?: string;
  email?: string;
  postalCode?: string;
  street?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string;
  stateRegistration?: string;
  municipalRegistration?: string;
  mainCnae?: string;
  cnaeDescription?: string;
  taxRegime?: string;
  registrationStatus?: string;
};
type BalanceInput = { branchId: string; materialId: string; minimumQty?: number; informedMonthly?: number; clearInformedMonthly?: boolean; onHand?: number };
type SuggestionRow = {
  materialId: string;
  name: string;
  unit: string;
  onHand: number;
  minimumQty: number;
  monthly: number;
  monthlySource: 'informed' | 'movement';
  leadTimeDays: number;
  supplierId: string | null;
  supplierName: string | null;
  onOrder: number;
  reorderPoint: number;
  suggestion: number;
};
type PurchaseLine = { name: string; unit: string; quantity: string; unitPrice?: string | null };

@Injectable()
export class StockService {
  constructor(@Inject(DataSource) private readonly dataSource: DataSource) {}

  async module(tenantId: string) {
    const rows = await this.dataSource.query(`SELECT enabled FROM stock_settings WHERE tenant_id = $1`, [tenantId]);
    return { enabled: rows[0]?.enabled === true };
  }

  async setModule(tenantId: string, actorUserId: string, enabled: boolean) {
    await this.dataSource.query(
      `INSERT INTO stock_settings (tenant_id, enabled, updated_at, updated_by)
       VALUES ($1, $2, now(), $3)
       ON CONFLICT (tenant_id) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [tenantId, enabled, actorUserId],
    );
    return { enabled };
  }

  async suppliers(tenantId: string) {
    return this.dataSource.query(
      `SELECT id, name, phone, status, cnpj, trade_name AS "tradeName", email,
              postal_code AS "postalCode", street, address_number AS number, complement, district, city, state,
              state_registration AS "stateRegistration", municipal_registration AS "municipalRegistration",
              main_cnae AS "mainCnae", cnae_description AS "cnaeDescription", tax_regime AS "taxRegime",
              registration_status AS "registrationStatus"
         FROM stock_suppliers WHERE tenant_id = $1 ORDER BY name`,
      [tenantId],
    );
  }

  async saveSupplier(tenantId: string, actorUserId: string, input: SupplierInput) {
    const id = randomUUID();
    const profile = this.supplierProfile(input);
    await this.dataSource.query(
      `INSERT INTO stock_suppliers (
         id, tenant_id, name, phone, status, cnpj, trade_name, email, postal_code, street, address_number,
         complement, district, city, state, state_registration, municipal_registration, main_cnae,
         cnae_description, tax_regime, registration_status, created_by, updated_by
       ) VALUES ($1,$2,$3,$4,'active',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$21)`,
      [id, tenantId, profile.name, profile.phone, ...profile.values, actorUserId],
    );
    return { id, name: profile.name };
  }

  async updateSupplier(tenantId: string, actorUserId: string, id: string, input: SupplierInput) {
    const profile = this.supplierProfile(input);
    const status = input.status === 'inactive' ? 'inactive' : 'active';
    const rows = await this.dataSource.query(
      `UPDATE stock_suppliers
          SET name = $3, phone = $4, status = $5, cnpj = $6, trade_name = $7, email = $8, postal_code = $9,
              street = $10, address_number = $11, complement = $12, district = $13, city = $14, state = $15,
              state_registration = $16, municipal_registration = $17, main_cnae = $18, cnae_description = $19,
              tax_regime = $20, registration_status = $21, updated_at = now(), updated_by = $22
        WHERE tenant_id = $1 AND id = $2 RETURNING id`,
      [tenantId, id, profile.name, profile.phone, status, ...profile.values, actorUserId],
    );
    if (!rows[0]) throw new DomainValidationError('Fornecedor não encontrado.');
    return { id, name: profile.name, status };
  }

  async materials(tenantId: string) {
    return this.dataSource.query(
      `SELECT m.id, m.name, m.unit, m.status,
              s.supplier_id AS "supplierId", sup.name AS "supplierName", s.lead_time_days AS "leadTimeDays"
         FROM stock_materials m
         LEFT JOIN stock_material_suppliers s
           ON s.material_id = m.id AND s.tenant_id = m.tenant_id AND s.preferred = true
         LEFT JOIN stock_suppliers sup ON sup.id = s.supplier_id
        WHERE m.tenant_id = $1
        ORDER BY m.name`,
      [tenantId],
    );
  }

  async saveMaterial(tenantId: string, actorUserId: string, input: MaterialInput) {
    const id = randomUUID();
    const name = this.requiredName(input.name, 'Informe o nome da peça de reposição.');
    const unit = this.unit(input.unit);
    await this.dataSource.query(
      `INSERT INTO stock_materials (id, tenant_id, name, unit, status, created_by, updated_by)
       VALUES ($1,$2,$3,$4,'active',$5,$5)`,
      [id, tenantId, name, unit, actorUserId],
    );
    await this.preferSupplier(tenantId, id, input.supplierId, input.leadTimeDays);
    return { id, name, unit };
  }

  async updateMaterial(tenantId: string, actorUserId: string, id: string, input: MaterialInput) {
    const name = this.requiredName(input.name, 'Informe o nome da peça de reposição.');
    const unit = this.unit(input.unit);
    const status = input.status === 'inactive' ? 'inactive' : 'active';
    const rows = await this.dataSource.query(
      `UPDATE stock_materials SET name = $3, unit = $4, status = $5, updated_at = now(), updated_by = $6
        WHERE tenant_id = $1 AND id = $2 RETURNING id`,
      [tenantId, id, name, unit, status, actorUserId],
    );
    if (!rows[0]) throw new DomainValidationError('Peça de reposição não encontrada.');
    await this.preferSupplier(tenantId, id, input.supplierId, input.leadTimeDays);
    return { id, name, unit, status };
  }

  async balances(tenantId: string, branchId: string) {
    return this.dataSource.query(
      `SELECT m.id AS "materialId", m.name, m.unit,
              COALESCE(b.on_hand, 0) AS "onHand",
              COALESCE(b.reserved, 0) AS reserved,
              COALESCE(b.minimum_qty, 0) AS "minimumQty",
              b.informed_monthly AS "informedMonthly"
         FROM stock_materials m
         LEFT JOIN stock_balances b
           ON b.material_id = m.id AND b.tenant_id = m.tenant_id AND b.branch_id = $2
        WHERE m.tenant_id = $1 AND m.status = 'active'
        ORDER BY m.name`,
      [tenantId, branchId],
    );
  }

  async saveBalance(tenantId: string, actorUserId: string, input: BalanceInput) {
    await this.assertEnabled(tenantId);
    await this.requireMaterial(tenantId, input.materialId);
    await this.transaction(async (runner) => {
      await this.ensureBalance(runner, tenantId, input.branchId, input.materialId);
      const balance = await this.lockBalance(runner, tenantId, input.branchId, input.materialId);
      if (input.minimumQty !== undefined) {
        await runner.query(
          `UPDATE stock_balances SET minimum_qty = $4, updated_at = now()
            WHERE tenant_id = $1 AND branch_id = $2 AND material_id = $3`,
          [tenantId, input.branchId, input.materialId, input.minimumQty.toFixed(4)],
        );
      }
      if (input.clearInformedMonthly) {
        await runner.query(
          `UPDATE stock_balances SET informed_monthly = NULL, updated_at = now()
            WHERE tenant_id = $1 AND branch_id = $2 AND material_id = $3`,
          [tenantId, input.branchId, input.materialId],
        );
      } else if (input.informedMonthly !== undefined) {
        await runner.query(
          `UPDATE stock_balances SET informed_monthly = $4, updated_at = now()
            WHERE tenant_id = $1 AND branch_id = $2 AND material_id = $3`,
          [tenantId, input.branchId, input.materialId, input.informedMonthly.toFixed(4)],
        );
      }
      if (input.onHand !== undefined) {
        const diff = input.onHand - balance.onHand;
        if (diff !== 0) {
          await this.move(runner, tenantId, actorUserId, input.branchId, input.materialId, diff > 0 ? 'in' : 'out', Math.abs(diff), 'adjust', null, null);
          await runner.query(
            `UPDATE stock_balances SET on_hand = $4, updated_at = now()
              WHERE tenant_id = $1 AND branch_id = $2 AND material_id = $3`,
            [tenantId, input.branchId, input.materialId, input.onHand.toFixed(4)],
          );
        }
      }
    });
    return this.balances(tenantId, input.branchId);
  }

  async replenishment(tenantId: string, branchId: string) {
    const rows = await this.suggestionRows(tenantId, branchId);
    return rows.filter((row) => row.suggestion > 0);
  }

  async createPurchase(tenantId: string, actorUserId: string, branchId: string, supplierId: string, materialIds: string[]) {
    await this.assertEnabled(tenantId);
    await this.requireSupplier(tenantId, supplierId);
    const wanted = new Set(materialIds);
    const lines = (await this.suggestionRows(tenantId, branchId)).filter((row) => wanted.has(row.materialId) && row.suggestion > 0);
    if (lines.length === 0) throw new DomainValidationError('Nenhuma peça marcada precisa de compra.');
    const id = await this.transaction(async (runner) => {
      const open = await runner.query(
        `SELECT id FROM purchase_orders
          WHERE tenant_id = $1 AND branch_id = $2 AND supplier_id = $3 AND status = 'draft'
          ORDER BY created_at DESC LIMIT 1`,
        [tenantId, branchId, supplierId],
      );
      const orderId = open[0]?.id ?? randomUUID();
      if (!open[0]) {
        const orderNo = await this.nextPurchaseNo(runner, tenantId);
        await runner.query(
          `INSERT INTO purchase_orders (id, tenant_id, branch_id, supplier_id, status, created_by, order_no)
           VALUES ($1,$2,$3,$4,'draft',$5,$6)`,
          [orderId, tenantId, branchId, supplierId, actorUserId, orderNo],
        );
      }
      for (const line of lines) {
        await runner.query(
          `INSERT INTO purchase_order_lines (id, tenant_id, purchase_order_id, material_id, quantity, received_quantity)
           VALUES ($1,$2,$3,$4,$5,0)
           ON CONFLICT (purchase_order_id, material_id)
           DO UPDATE SET quantity = EXCLUDED.quantity, received_quantity = 0`,
          [randomUUID(), tenantId, orderId, line.materialId, line.suggestion.toFixed(4)],
        );
      }
      return orderId as string;
    });
    return this.purchase(tenantId, id);
  }

  async purchases(tenantId: string, branchId: string) {
    const orders = await this.dataSource.query(
      `SELECT o.id, o.order_no AS "orderNo", o.status, o.created_at AS "createdAt", o.public_token AS "publicToken",
              o.sent_by AS "sentBy", o.approved_by AS "approvedBy", o.fiscal_document_no AS "fiscalDocumentNo",
              s.name AS "supplierName", s.phone AS "supplierPhone"
         FROM purchase_orders o
         JOIN stock_suppliers s ON s.id = o.supplier_id
        WHERE o.tenant_id = $1 AND o.branch_id = $2
        ORDER BY o.created_at DESC`,
      [tenantId, branchId],
    );
    if (orders.length === 0) return [];
    const lines = await this.dataSource.query(
      `SELECT l.purchase_order_id AS "purchaseOrderId", l.material_id AS "materialId", m.name, m.unit,
              l.quantity, l.received_quantity AS "receivedQuantity", l.unit_price AS "unitPrice"
         FROM purchase_order_lines l
         JOIN stock_materials m ON m.id = l.material_id
        WHERE l.tenant_id = $1 AND l.purchase_order_id = ANY($2::uuid[])
        ORDER BY m.name`,
      [tenantId, orders.map((order: { id: string }) => order.id)],
    );
    return orders.map((order: { id: string }) => ({
      ...order,
      lines: lines.filter((line: { purchaseOrderId: string }) => line.purchaseOrderId === order.id),
    }));
  }

  async sendPurchase(tenantId: string, actorUserId: string, id: string, branches: string[], origin?: string) {
    const order = await this.purchase(tenantId, id);
    this.assertBranch(branches, order.branchId);
    if (order.status === 'cancelled' || order.status === 'received' || order.status === 'approved') {
      throw new DomainValidationError('Este pedido não pode mais ser enviado.');
    }
    const token = order.publicToken ?? randomUUID();
    await this.dataSource.query(
      `UPDATE purchase_orders
          SET status = CASE WHEN status = 'draft' THEN 'sent' ELSE status END,
              public_token = $3, sent_by = COALESCE(sent_by, $4), updated_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, token, actorUserId],
    );
    const quoteUrl = `${(origin ?? '').replace(/\/$/, '')}/cotacao/${token}`;
    const branch = await this.dataSource.query(`SELECT display_name AS name FROM branches WHERE tenant_id = $1 AND id = $2`, [tenantId, order.branchId]);
    const message = purchaseMessage({
      branchName: branch[0]?.name ?? 'Filial',
      supplierName: order.supplierName,
      lines: order.lines.map((line) => ({ name: line.name, quantity: Number(line.quantity), unit: line.unit })),
      quoteUrl,
    });
    return { id, status: order.status === 'draft' ? 'sent' : order.status, message, quoteUrl, whatsappUrl: whatsappPurchaseUrl(order.supplierPhone ?? '', message) };
  }

  async approvePurchase(tenantId: string, actorUserId: string, id: string, branches: string[]) {
    const order = await this.purchase(tenantId, id);
    this.assertBranch(branches, order.branchId);
    if (order.status !== 'answered') throw new DomainValidationError('Aprove somente depois que o fornecedor preencher o preço.');
    const ledger = new FinanceLedger(this.dataSource);
    await ledger.assertSegregation(tenantId, actorUserId, order.sentBy ?? null, 'Quem enviou a cotação não aprova este pedido.');
    const missing = order.lines.some((line) => line.unitPrice === null || line.unitPrice === undefined);
    if (missing) throw new DomainValidationError('A cotação ainda não preencheu o preço de todas as linhas.');
    await this.dataSource.query(
      `UPDATE purchase_orders SET status = 'approved', approved_by = $3, approved_at = now(), updated_at = now()
        WHERE tenant_id = $1 AND id = $2 AND status = 'answered'`,
      [tenantId, id, actorUserId],
    );
    await ledger.provisionPurchase(tenantId, actorUserId, id);
    return this.purchase(tenantId, id);
  }

  async receivePurchase(tenantId: string, actorUserId: string, id: string, branches: string[], fiscalDocumentNo?: string) {
    await this.assertEnabled(tenantId);
    const ledger = new FinanceLedger(this.dataSource);
    const financeOn = (await ledger.settings(tenantId)).enabled;
    const current = await this.purchase(tenantId, id);
    this.assertBranch(branches, current.branchId);
    if (financeOn) {
      if (current.status !== 'approved') throw new DomainValidationError('Atenda o pedido depois da aprovação.');
      if (!fiscalDocumentNo?.trim()) throw new DomainValidationError('Informe o número da nota de entrada.');
      await ledger.assertSegregation(tenantId, actorUserId, current.approvedBy ?? null, 'Quem aprovou o pedido não atende a nota.');
    }
    await this.transaction(async (runner) => {
      const orders = await runner.query(
        `SELECT id, branch_id AS "branchId", status, approved_by AS "approvedBy" FROM purchase_orders WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [tenantId, id],
      );
      const order = orders[0] as { branchId: string; status: string } | undefined;
      if (!order) throw new DomainValidationError('Pedido não encontrado.');
      this.assertBranch(branches, order.branchId);
      if (order.status === 'received' || order.status === 'cancelled' || (financeOn && order.status !== 'approved')) {
        throw new DomainValidationError('Este pedido não pode ser recebido.');
      }
      const lines = await runner.query(
        `SELECT id, material_id AS "materialId", quantity, received_quantity AS "receivedQuantity"
           FROM purchase_order_lines WHERE tenant_id = $1 AND purchase_order_id = $2`,
        [tenantId, id],
      );
      for (const line of lines as Array<{ id: string; materialId: string; quantity: string; receivedQuantity: string }>) {
        const remaining = Number(line.quantity) - Number(line.receivedQuantity);
        if (remaining <= 0) continue;
        await this.ensureBalance(runner, tenantId, order.branchId, line.materialId);
        const balance = await this.lockBalance(runner, tenantId, order.branchId, line.materialId);
        await this.move(runner, tenantId, actorUserId, order.branchId, line.materialId, 'in', remaining, 'receipt', null, line.id);
        await runner.query(
          `UPDATE stock_balances SET on_hand = $4, updated_at = now()
            WHERE tenant_id = $1 AND branch_id = $2 AND material_id = $3`,
          [tenantId, order.branchId, line.materialId, (balance.onHand + remaining).toFixed(4)],
        );
        await runner.query(
          `UPDATE purchase_order_lines SET received_quantity = quantity WHERE tenant_id = $1 AND id = $2`,
          [tenantId, line.id],
        );
      }
      await runner.query(`UPDATE purchase_orders SET status = 'received', updated_at = now() WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
    });
    if (financeOn && fiscalDocumentNo?.trim()) await ledger.stampPurchase(tenantId, id, fiscalDocumentNo.trim());
    return this.purchase(tenantId, id);
  }

  async cancelPurchase(tenantId: string, id: string, branches: string[]) {
    const current = await this.purchase(tenantId, id);
    this.assertBranch(branches, current.branchId);
    const rows = await this.dataSource.query(
      `UPDATE purchase_orders SET status = 'cancelled', updated_at = now()
        WHERE tenant_id = $1 AND id = $2 AND status IN ('draft', 'sent', 'answered') RETURNING id`,
      [tenantId, id],
    );
    if (!rows[0]) throw new DomainValidationError('Este pedido não pode ser cancelado.');
    return { id, status: 'cancelled' };
  }

  async parts(tenantId: string, serviceOrderId: string, branches: string[]) {
    const enabled = (await this.module(tenantId)).enabled;
    if (!enabled) return { enabled: false, parts: [] };
    const order = await this.requireOrder(tenantId, serviceOrderId);
    this.assertBranch(branches, order.branchId);
    const parts = await this.dataSource.query(
      `SELECT p.id, p.quantity, p.shortage, p.status, p.used_at AS "usedAt",
              m.name AS "materialName", m.unit
         FROM service_order_parts p
         JOIN stock_materials m ON m.id = p.material_id
        WHERE p.tenant_id = $1 AND p.service_order_id = $2
        ORDER BY p.created_at`,
      [tenantId, serviceOrderId],
    );
    return { enabled: true, parts };
  }

  async addPart(tenantId: string, actorUserId: string, serviceOrderId: string, materialId: string, quantity: number, branches: string[]) {
    await this.assertEnabled(tenantId);
    if (!(quantity > 0)) throw new DomainValidationError('Informe a quantidade da peça.');
    const order = await this.requireOrder(tenantId, serviceOrderId);
    this.assertBranch(branches, order.branchId);
    await this.requireMaterial(tenantId, materialId);
    const id = randomUUID();
    await this.transaction(async (runner) => {
      await this.ensureBalance(runner, tenantId, order.branchId, materialId);
      const balance = await this.lockBalance(runner, tenantId, order.branchId, materialId);
      const available = Math.max(0, balance.onHand - balance.reserved);
      const reservedQty = Math.min(quantity, available);
      const shortage = quantity - reservedQty;
      await runner.query(
        `UPDATE stock_balances SET reserved = $4, updated_at = now()
          WHERE tenant_id = $1 AND branch_id = $2 AND material_id = $3`,
        [tenantId, order.branchId, materialId, (balance.reserved + reservedQty).toFixed(4)],
      );
      await runner.query(
        `INSERT INTO service_order_parts (
           id, tenant_id, branch_id, service_order_id, material_id, quantity, reserved_qty, deducted_qty, shortage, status, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,0,$8,'planned',$9)`,
        [id, tenantId, order.branchId, serviceOrderId, materialId, quantity.toFixed(4), reservedQty.toFixed(4), shortage.toFixed(4), actorUserId],
      );
    });
    return this.parts(tenantId, serviceOrderId, branches);
  }

  async usePart(tenantId: string, actorUserId: string, serviceOrderId: string, partId: string, branches: string[]) {
    await this.assertEnabled(tenantId);
    await this.transaction(async (runner) => {
      const part = await this.lockPart(runner, tenantId, serviceOrderId, partId);
      this.assertBranch(branches, part.branchId);
      if (part.status !== 'planned') throw new DomainValidationError('Esta peça já foi usada ou cancelada.');
      await this.ensureBalance(runner, tenantId, part.branchId, part.materialId);
      const balance = await this.lockBalance(runner, tenantId, part.branchId, part.materialId);
      const reserved = Math.max(0, balance.reserved - part.reservedQty);
      const deducted = Math.min(part.quantity, balance.onHand);
      const shortage = part.quantity - deducted;
      await runner.query(
        `UPDATE stock_balances SET on_hand = $4, reserved = $5, updated_at = now()
          WHERE tenant_id = $1 AND branch_id = $2 AND material_id = $3`,
        [tenantId, part.branchId, part.materialId, (balance.onHand - deducted).toFixed(4), reserved.toFixed(4)],
      );
      if (deducted > 0) {
        await this.move(runner, tenantId, actorUserId, part.branchId, part.materialId, 'out', deducted, 'use', partId, null);
      }
      await runner.query(
        `UPDATE service_order_parts
            SET status = 'used', deducted_qty = $3, shortage = $4, reserved_qty = 0, used_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [tenantId, partId, deducted.toFixed(4), shortage.toFixed(4)],
      );
    });
    return this.parts(tenantId, serviceOrderId, branches);
  }

  async cancelPart(tenantId: string, actorUserId: string, serviceOrderId: string, partId: string, branches: string[]) {
    await this.assertEnabled(tenantId);
    await this.transaction(async (runner) => {
      const part = await this.lockPart(runner, tenantId, serviceOrderId, partId);
      this.assertBranch(branches, part.branchId);
      if (part.status === 'cancelled') throw new DomainValidationError('Esta peça já foi cancelada.');
      await this.ensureBalance(runner, tenantId, part.branchId, part.materialId);
      const balance = await this.lockBalance(runner, tenantId, part.branchId, part.materialId);
      if (part.status === 'planned') {
        const reserved = Math.max(0, balance.reserved - part.reservedQty);
        await runner.query(
          `UPDATE stock_balances SET reserved = $4, updated_at = now()
            WHERE tenant_id = $1 AND branch_id = $2 AND material_id = $3`,
          [tenantId, part.branchId, part.materialId, reserved.toFixed(4)],
        );
      } else if (part.deductedQty > 0) {
        await this.move(runner, tenantId, actorUserId, part.branchId, part.materialId, 'in', part.deductedQty, 'reversal', partId, null);
        await runner.query(
          `UPDATE stock_balances SET on_hand = $4, updated_at = now()
            WHERE tenant_id = $1 AND branch_id = $2 AND material_id = $3`,
          [tenantId, part.branchId, part.materialId, (balance.onHand + part.deductedQty).toFixed(4)],
        );
      }
      await runner.query(
        `UPDATE service_order_parts SET status = 'cancelled', reserved_qty = 0 WHERE tenant_id = $1 AND id = $2`,
        [tenantId, partId],
      );
    });
    return this.parts(tenantId, serviceOrderId, branches);
  }

  private async suggestionRows(tenantId: string, branchId: string): Promise<SuggestionRow[]> {
    const materials = await this.balances(tenantId, branchId);
    const movements = await this.dataSource.query(
      `SELECT material_id AS "materialId", SUM(quantity) AS qty
         FROM stock_movements
        WHERE tenant_id = $1 AND branch_id = $2 AND direction = 'out' AND reason = 'use'
          AND created_at >= date_trunc('month', now()) - interval '3 months'
          AND created_at < date_trunc('month', now())
        GROUP BY material_id, date_trunc('month', created_at)`,
      [tenantId, branchId],
    );
    const orders = await this.dataSource.query(
      `SELECT l.material_id AS "materialId", SUM(l.quantity - l.received_quantity) AS qty
         FROM purchase_order_lines l
         JOIN purchase_orders o ON o.id = l.purchase_order_id
        WHERE o.tenant_id = $1 AND o.branch_id = $2 AND o.status IN ('draft', 'sent')
        GROUP BY l.material_id`,
      [tenantId, branchId],
    );
    const links = await this.dataSource.query(
      `SELECT material_id AS "materialId", supplier_id AS "supplierId", lead_time_days AS "leadTimeDays", preferred,
              s.name AS "supplierName"
         FROM stock_material_suppliers link
         JOIN stock_suppliers s ON s.id = link.supplier_id AND s.status = 'active'
        WHERE link.tenant_id = $1`,
      [tenantId],
    );
    return materials.map((material: { materialId: string; name: string; unit: string; onHand: string; minimumQty: string; informedMonthly: string | null }) => {
      const months = movements
        .filter((row: { materialId: string }) => row.materialId === material.materialId)
        .map((row: { qty: string }) => Number(row.qty));
      const average = movementAverage(months);
      const monthly = average ?? (material.informedMonthly === null ? 0 : Number(material.informedMonthly));
      const supplier = this.preferredLink(links.filter((link: { materialId: string }) => link.materialId === material.materialId));
      const lead = supplier ? Number(supplier.leadTimeDays) : 7;
      const onHand = Number(material.onHand);
      const minimum = Number(material.minimumQty);
      const onOrder = Number(orders.find((row: { materialId: string }) => row.materialId === material.materialId)?.qty ?? 0);
      const point = reorderPoint(monthly, lead, minimum);
      return {
        materialId: material.materialId,
        name: material.name,
        unit: material.unit,
        onHand,
        minimumQty: minimum,
        monthly,
        monthlySource: average === null ? 'informed' : 'movement',
        leadTimeDays: lead,
        supplierId: supplier?.supplierId ?? null,
        supplierName: supplier?.supplierName ?? null,
        onOrder,
        reorderPoint: point,
        suggestion: purchaseSuggestion(point, onHand, onOrder),
      };
    });
  }

  private preferredLink(links: Array<{ supplierId: string; leadTimeDays: number; preferred: boolean; supplierName: string }>) {
    return links.find((link) => link.preferred) ?? links.slice().sort((a, b) => Number(a.leadTimeDays) - Number(b.leadTimeDays))[0] ?? null;
  }

  private async purchase(tenantId: string, id: string): Promise<{
    id: string; branchId: string; status: string; supplierName: string; supplierPhone: string | null;
    publicToken: string | null; sentBy: string | null; approvedBy: string | null; lines: PurchaseLine[];
  }> {
    const orders = await this.dataSource.query(
      `SELECT o.id, o.branch_id AS "branchId", o.status, o.public_token AS "publicToken",
              o.sent_by AS "sentBy", o.approved_by AS "approvedBy",
              s.name AS "supplierName", s.phone AS "supplierPhone"
         FROM purchase_orders o
         JOIN stock_suppliers s ON s.id = o.supplier_id
        WHERE o.tenant_id = $1 AND o.id = $2`,
      [tenantId, id],
    );
    if (!orders[0]) throw new DomainValidationError('Pedido não encontrado.');
    const lines = await this.dataSource.query(
      `SELECT m.name, m.unit, l.quantity, l.unit_price AS "unitPrice", l.received_quantity AS "receivedQuantity"
         FROM purchase_order_lines l
         JOIN stock_materials m ON m.id = l.material_id
        WHERE l.tenant_id = $1 AND l.purchase_order_id = $2
        ORDER BY m.name`,
      [tenantId, id],
    );
    return { ...orders[0], lines };
  }

  private async nextPurchaseNo(runner: QueryRunner, tenantId: string) {
    const rows = await runner.query(
      `SELECT COALESCE(MAX(substring(order_no from 4)::int), 0) AS max
         FROM purchase_orders WHERE tenant_id = $1 AND order_no ~ '^PC-[0-9]+$'`,
      [tenantId],
    );
    return `PC-${String(Number(rows[0]?.max ?? 0) + 1).padStart(6, '0')}`;
  }

  private async preferSupplier(tenantId: string, materialId: string, supplierId?: string, leadTimeDays?: number) {
    if (!supplierId) return;
    await this.requireSupplier(tenantId, supplierId);
    const lead = leadTimeDays === undefined ? 7 : Math.min(365, Math.max(0, Math.round(leadTimeDays)));
    await this.dataSource.query(
      `UPDATE stock_material_suppliers SET preferred = false WHERE tenant_id = $1 AND material_id = $2`,
      [tenantId, materialId],
    );
    await this.dataSource.query(
      `INSERT INTO stock_material_suppliers (id, tenant_id, material_id, supplier_id, lead_time_days, preferred)
       VALUES ($1,$2,$3,$4,$5,true)
       ON CONFLICT (tenant_id, material_id, supplier_id)
       DO UPDATE SET lead_time_days = EXCLUDED.lead_time_days, preferred = true`,
      [randomUUID(), tenantId, materialId, supplierId, lead],
    );
  }

  private assertBranch(branches: string[], branchId: string) {
    if (!branches.includes(branchId)) throw new ForbiddenException('Requested branch is outside the authenticated branch scope.');
  }

  private async assertEnabled(tenantId: string) {
    if (!(await this.module(tenantId)).enabled) {
      throw new DomainValidationError('O controle de estoque está desligado.');
    }
  }

  private async requireOrder(tenantId: string, serviceOrderId: string) {
    const rows = await this.dataSource.query(
      `SELECT id, branch_id AS "branchId", order_no AS "orderNo"
         FROM service_orders WHERE tenant_id = $1 AND id = $2 AND is_deleted = false`,
      [tenantId, serviceOrderId],
    );
    if (!rows[0]) throw new DomainValidationError('OS não encontrada.');
    return rows[0] as { branchId: string; orderNo: string };
  }

  private async requireMaterial(tenantId: string, materialId: string) {
    const rows = await this.dataSource.query(
      `SELECT id FROM stock_materials WHERE tenant_id = $1 AND id = $2 AND status = 'active'`,
      [tenantId, materialId],
    );
    if (!rows[0]) throw new DomainValidationError('Peça de reposição não encontrada.');
  }

  private async requireSupplier(tenantId: string, supplierId: string) {
    const rows = await this.dataSource.query(
      `SELECT id FROM stock_suppliers WHERE tenant_id = $1 AND id = $2 AND status = 'active'`,
      [tenantId, supplierId],
    );
    if (!rows[0]) throw new DomainValidationError('Fornecedor não encontrado.');
  }

  private async ensureBalance(runner: QueryRunner, tenantId: string, branchId: string, materialId: string) {
    await runner.query(
      `INSERT INTO stock_balances (id, tenant_id, branch_id, material_id, on_hand, reserved, minimum_qty)
       VALUES ($1,$2,$3,$4,0,0,0)
       ON CONFLICT (tenant_id, branch_id, material_id) DO NOTHING`,
      [randomUUID(), tenantId, branchId, materialId],
    );
  }

  private async lockBalance(runner: QueryRunner, tenantId: string, branchId: string, materialId: string) {
    const rows = await runner.query(
      `SELECT on_hand AS "onHand", reserved, minimum_qty AS "minimumQty"
         FROM stock_balances WHERE tenant_id = $1 AND branch_id = $2 AND material_id = $3 FOR UPDATE`,
      [tenantId, branchId, materialId],
    );
    const row = rows[0] as { onHand: string; reserved: string; minimumQty: string } | undefined;
    if (!row) throw new DomainValidationError('Saldo da filial não encontrado.');
    return { onHand: Number(row.onHand), reserved: Number(row.reserved), minimumQty: Number(row.minimumQty) };
  }

  private async lockPart(runner: QueryRunner, tenantId: string, serviceOrderId: string, partId: string) {
    const rows = await runner.query(
      `SELECT id, branch_id AS "branchId", material_id AS "materialId", quantity, reserved_qty AS "reservedQty",
              deducted_qty AS "deductedQty", status
         FROM service_order_parts
        WHERE tenant_id = $1 AND service_order_id = $2 AND id = $3
        FOR UPDATE`,
      [tenantId, serviceOrderId, partId],
    );
    const row = rows[0] as { branchId: string; materialId: string; quantity: string; reservedQty: string; deductedQty: string; status: string } | undefined;
    if (!row) throw new DomainValidationError('Peça da OS não encontrada.');
    return {
      branchId: row.branchId,
      materialId: row.materialId,
      quantity: Number(row.quantity),
      reservedQty: Number(row.reservedQty),
      deductedQty: Number(row.deductedQty),
      status: row.status,
    };
  }

  private async move(
    runner: QueryRunner,
    tenantId: string,
    actorUserId: string,
    branchId: string,
    materialId: string,
    direction: 'in' | 'out',
    quantity: number,
    reason: 'use' | 'reversal' | 'receipt' | 'adjust',
    partId: string | null,
    lineId: string | null,
  ) {
    await runner.query(
      `INSERT INTO stock_movements (
         id, tenant_id, branch_id, material_id, direction, quantity, reason, service_order_part_id, purchase_order_line_id, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [randomUUID(), tenantId, branchId, materialId, direction, quantity.toFixed(4), reason, partId, lineId, actorUserId],
    );
  }

  private async transaction<T>(work: (runner: QueryRunner) => Promise<T>): Promise<T> {
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const result = await work(runner);
      await runner.commitTransaction();
      return result;
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  }

  private supplierProfile(input: SupplierInput) {
    const cnpj = cnpjDigits(input.cnpj ?? '');
    if (cnpj && !isValidCnpj(cnpj)) throw new DomainValidationError('O CNPJ informado não é válido.');
    return {
      name: this.requiredName(input.name, 'Informe o nome do fornecedor.'),
      phone: this.phone(input.phone),
      values: [
        cnpj || null,
        this.clip(input.tradeName, 160),
        this.clip(input.email, 255)?.toLowerCase() ?? null,
        (input.postalCode ?? '').replace(/\D/g, '').slice(0, 8) || null,
        this.clip(input.street, 180),
        this.clip(input.number, 20),
        this.clip(input.complement, 80),
        this.clip(input.district, 80),
        this.clip(input.city, 80),
        this.clip(input.state, 2)?.toUpperCase() ?? null,
        this.clip(input.stateRegistration, 30),
        this.clip(input.municipalRegistration, 30),
        (input.mainCnae ?? '').replace(/\D/g, '').slice(0, 10) || null,
        this.clip(input.cnaeDescription, 180),
        this.clip(input.taxRegime, 40),
        this.clip(input.registrationStatus, 40),
      ],
    };
  }

  private clip(value: string | undefined, max: number) {
    const text = (value ?? '').trim();
    return text ? text.slice(0, max) : null;
  }

  private requiredName(value: string, message: string) {
    const name = (value ?? '').trim();
    if (!name) throw new DomainValidationError(message);
    return name.slice(0, 160);
  }

  private phone(value?: string) {
    const phone = (value ?? '').trim();
    return phone ? phone.slice(0, 30) : null;
  }

  private unit(value?: string) {
    const unit = (value ?? '').trim();
    return (unit || 'un').slice(0, 20);
  }
}
