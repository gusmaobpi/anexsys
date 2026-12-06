import { DataSource } from 'typeorm';
import { TenantContext } from 'src/platform/tenancy/tenant-context';

export class SubscriptionPausedError extends Error {
  readonly code = 'subscription_paused';

  constructor(readonly establishmentCode: string) {
    super('Os 30 dias grátis terminaram. Clique em Pagar para continuar na mesma conta, com os dados que você já cadastrou.');
    this.name = 'SubscriptionPausedError';
  }
}

export async function assertSaasTenantOpen(dataSource: DataSource | undefined, tenantId: string): Promise<void> {
  if (!dataSource || !tenantId) return;
  try {
    await pauseExpiredTrials(dataSource);
    const code = await pausedEstablishmentCode(dataSource, tenantId);
    if (code) throw new SubscriptionPausedError(code);
  } catch (error) {
    if (error instanceof SubscriptionPausedError) throw error;
    const message = error instanceof Error ? error.message : '';
    if (/saas_orders|trial_ends_on|chk_saas_orders_status/i.test(message)) return;
    throw error;
  }
}

async function pauseExpiredTrials(dataSource: DataSource): Promise<void> {
  await TenantContext.run({ tenantId: null, bypass: true }, async () => {
    const rows = (await dataSource.query(
      `UPDATE saas_orders
          SET status = 'blocked'
        WHERE status = 'trial'
          AND trial_ends_on IS NOT NULL
          AND trial_ends_on <= current_date
          AND tenant_id IS NOT NULL
        RETURNING tenant_id`,
    )) as Array<{ tenant_id: string }>;
    if (!rows.length) return;
    await dataSource.query(
      `UPDATE tenants
          SET status = 'inactive', updated_at = now()
        WHERE id = ANY($1::uuid[])
          AND status = 'active'
          AND is_deleted = false`,
      [rows.map((row) => row.tenant_id)],
    );
  });
}

async function pausedEstablishmentCode(dataSource: DataSource, tenantId: string): Promise<string | null> {
  return TenantContext.run({ tenantId: null, bypass: true }, async () => {
    const rows = (await dataSource.query(
      `SELECT establishment_code
         FROM saas_orders
        WHERE tenant_id = $1 AND status = 'blocked'
        LIMIT 1`,
      [tenantId],
    )) as Array<{ establishment_code: string }>;
    return rows[0]?.establishment_code ?? null;
  });
}
