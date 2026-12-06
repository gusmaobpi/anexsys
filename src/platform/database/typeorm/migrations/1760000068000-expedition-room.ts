import { MigrationInterface, QueryRunner } from 'typeorm';

export class ExpeditionRoom1760000068000 implements MigrationInterface {
  name = 'ExpeditionRoom1760000068000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE floor_display_codes
        ADD COLUMN IF NOT EXISTS purpose varchar(20) NOT NULL DEFAULT 'sewing'
    `);
    await queryRunner.query(`
      ALTER TABLE floor_display_codes DROP CONSTRAINT IF EXISTS uq_floor_display_codes_branch
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_floor_display_codes_branch_purpose
        ON floor_display_codes (branch_id, purpose)
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'chk_floor_display_codes_purpose'
        ) THEN
          ALTER TABLE floor_display_codes
            ADD CONSTRAINT chk_floor_display_codes_purpose
            CHECK (purpose IN ('sewing', 'expedition'));
        END IF;
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS expedition_calls (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        branch_id uuid NOT NULL,
        service_order_id uuid NOT NULL,
        called_at timestamptz NOT NULL DEFAULT now(),
        called_by uuid NULL,
        closed_at timestamptz NULL,
        close_reason varchar(20) NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_expedition_calls_reason CHECK (close_reason IS NULL OR close_reason IN ('delivered', 'cancelled'))
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_expedition_calls_open
        ON expedition_calls (service_order_id)
        WHERE closed_at IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_expedition_calls_branch_open
        ON expedition_calls (tenant_id, branch_id, called_at DESC)
        WHERE closed_at IS NULL
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anexsys_app') THEN
          GRANT SELECT, INSERT, UPDATE, DELETE ON expedition_calls TO anexsys_app;
          ALTER TABLE expedition_calls ENABLE ROW LEVEL SECURITY;
          ALTER TABLE expedition_calls FORCE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS tenant_isolation ON expedition_calls;
          CREATE POLICY tenant_isolation ON expedition_calls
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
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS expedition_calls');
    await queryRunner.query('ALTER TABLE floor_display_codes DROP CONSTRAINT IF EXISTS chk_floor_display_codes_purpose');
    await queryRunner.query('DROP INDEX IF EXISTS uq_floor_display_codes_branch_purpose');
  }
}
