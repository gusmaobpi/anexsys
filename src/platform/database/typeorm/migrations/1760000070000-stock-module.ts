import { MigrationInterface, QueryRunner } from 'typeorm';

const RLS = (table: string) => `
  DO $$
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anexsys_app') THEN
      GRANT SELECT, INSERT, UPDATE, DELETE ON ${table} TO anexsys_app;
      ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS tenant_isolation ON ${table};
      CREATE POLICY tenant_isolation ON ${table}
        USING (
          current_setting('app.rls_bypass', true) = 'on'
          OR tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')
        )
        WITH CHECK (
          current_setting('app.rls_bypass', true) = 'on'
          OR tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')
        );
    END IF;
  END
  $$
`;

export class StockModule1760000070000 implements MigrationInterface {
  name = 'StockModule1760000070000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS stock_settings (
        tenant_id uuid PRIMARY KEY,
        enabled boolean NOT NULL DEFAULT false,
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by uuid NULL
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS stock_suppliers (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        name text NOT NULL,
        phone varchar(30) NULL,
        status varchar(20) NOT NULL DEFAULT 'active',
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by uuid NOT NULL,
        CONSTRAINT chk_stock_suppliers_status CHECK (status IN ('active', 'inactive'))
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS stock_materials (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        name text NOT NULL,
        unit varchar(20) NOT NULL DEFAULT 'un',
        status varchar(20) NOT NULL DEFAULT 'active',
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by uuid NOT NULL,
        CONSTRAINT chk_stock_materials_status CHECK (status IN ('active', 'inactive'))
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS stock_material_suppliers (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        material_id uuid NOT NULL,
        supplier_id uuid NOT NULL,
        lead_time_days integer NOT NULL DEFAULT 7,
        preferred boolean NOT NULL DEFAULT false,
        UNIQUE (tenant_id, material_id, supplier_id)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS stock_balances (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        branch_id uuid NOT NULL,
        material_id uuid NOT NULL,
        on_hand numeric(18,4) NOT NULL DEFAULT 0,
        reserved numeric(18,4) NOT NULL DEFAULT 0,
        minimum_qty numeric(18,4) NOT NULL DEFAULT 0,
        informed_monthly numeric(18,4) NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, branch_id, material_id)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS stock_movements (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        branch_id uuid NOT NULL,
        material_id uuid NOT NULL,
        direction varchar(3) NOT NULL,
        quantity numeric(18,4) NOT NULL,
        reason varchar(20) NOT NULL,
        service_order_part_id uuid NULL,
        purchase_order_line_id uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        CONSTRAINT chk_stock_movements_direction CHECK (direction IN ('in', 'out')),
        CONSTRAINT chk_stock_movements_reason CHECK (reason IN ('use', 'reversal', 'receipt', 'adjust'))
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS service_order_parts (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        branch_id uuid NOT NULL,
        service_order_id uuid NOT NULL,
        material_id uuid NOT NULL,
        quantity numeric(18,4) NOT NULL,
        reserved_qty numeric(18,4) NOT NULL DEFAULT 0,
        deducted_qty numeric(18,4) NOT NULL DEFAULT 0,
        shortage numeric(18,4) NOT NULL DEFAULT 0,
        status varchar(20) NOT NULL DEFAULT 'planned',
        used_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        CONSTRAINT chk_service_order_parts_status CHECK (status IN ('planned', 'used', 'cancelled'))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_service_order_parts_order
        ON service_order_parts (tenant_id, service_order_id, created_at)
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS purchase_orders (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        branch_id uuid NOT NULL,
        supplier_id uuid NOT NULL,
        status varchar(20) NOT NULL DEFAULT 'draft',
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_purchase_orders_status CHECK (status IN ('draft', 'sent', 'received', 'cancelled'))
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS purchase_order_lines (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        purchase_order_id uuid NOT NULL,
        material_id uuid NOT NULL,
        quantity numeric(18,4) NOT NULL,
        received_quantity numeric(18,4) NOT NULL DEFAULT 0,
        UNIQUE (purchase_order_id, material_id)
      )
    `);
    for (const table of [
      'stock_settings',
      'stock_suppliers',
      'stock_materials',
      'stock_material_suppliers',
      'stock_balances',
      'stock_movements',
      'service_order_parts',
      'purchase_orders',
      'purchase_order_lines',
    ]) {
      await queryRunner.query(RLS(table));
    }
    await queryRunner.query(`
      INSERT INTO permissions (id, tenant_id, code, display_name, description, created_by, updated_by)
      SELECT gen_random_uuid(), sample.tenant_id, needed.code, needed.display_name, needed.description,
             sample.created_by, sample.created_by
      FROM (
        SELECT DISTINCT ON (tenant_id) tenant_id, created_by FROM permissions ORDER BY tenant_id, created_at
      ) sample
      CROSS JOIN (
        VALUES
          ('stock.read', 'Consultar estoque', 'Vê materiais, saldo e sugestão de compra'),
          ('stock.write', 'Operar estoque', 'Ativa o módulo, lança peças e recebe compra')
      ) AS needed(code, display_name, description)
      WHERE NOT EXISTS (
        SELECT 1 FROM permissions existing
        WHERE existing.tenant_id = sample.tenant_id AND existing.code = needed.code
      )
    `);
    await queryRunner.query(`
      INSERT INTO role_permissions (id, tenant_id, role_id, permission_id, created_by, updated_by)
      SELECT gen_random_uuid(), r.tenant_id, r.id, p.id, r.created_by, r.created_by
      FROM roles r
      JOIN (
        VALUES
          ('MASTER_ADMINISTRATOR', 'stock.read'),
          ('MASTER_ADMINISTRATOR', 'stock.write'),
          ('GERENTE', 'stock.read'),
          ('GERENTE', 'stock.write')
      ) AS needed(role_code, code) ON upper(r.code) = needed.role_code
      JOIN permissions p ON p.tenant_id = r.tenant_id AND p.code = needed.code
      WHERE NOT EXISTS (
        SELECT 1 FROM role_permissions existing
        WHERE existing.role_id = r.id AND existing.permission_id = p.id
      )
    `);
    await queryRunner.query(`
      INSERT INTO role_permissions (id, tenant_id, role_id, permission_id, created_by, updated_by)
      SELECT gen_random_uuid(), r.tenant_id, r.id, p.id, r.created_by, r.created_by
      FROM roles r
      JOIN role_permissions link ON link.role_id = r.id
      JOIN permissions held ON held.id = link.permission_id AND held.code = 'service_orders.write'
      JOIN permissions p ON p.tenant_id = r.tenant_id AND p.code IN ('stock.read', 'stock.write')
      WHERE NOT EXISTS (
        SELECT 1 FROM role_permissions existing
        WHERE existing.role_id = r.id AND existing.permission_id = p.id
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS purchase_order_lines');
    await queryRunner.query('DROP TABLE IF EXISTS purchase_orders');
    await queryRunner.query('DROP TABLE IF EXISTS service_order_parts');
    await queryRunner.query('DROP TABLE IF EXISTS stock_movements');
    await queryRunner.query('DROP TABLE IF EXISTS stock_balances');
    await queryRunner.query('DROP TABLE IF EXISTS stock_material_suppliers');
    await queryRunner.query('DROP TABLE IF EXISTS stock_materials');
    await queryRunner.query('DROP TABLE IF EXISTS stock_suppliers');
    await queryRunner.query('DROP TABLE IF EXISTS stock_settings');
  }
}
