import { MigrationInterface, QueryRunner } from 'typeorm';

export class FloorDisplayCodes1760000067000 implements MigrationInterface {
  name = 'FloorDisplayCodes1760000067000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS floor_display_codes (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        branch_id uuid NOT NULL,
        code_value uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        created_by uuid NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by uuid NULL,
        CONSTRAINT uq_floor_display_codes_branch UNIQUE (branch_id),
        CONSTRAINT uq_floor_display_codes_value UNIQUE (code_value)
      )
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anexsys_app') THEN
          GRANT SELECT, INSERT, UPDATE, DELETE ON floor_display_codes TO anexsys_app;
          ALTER TABLE floor_display_codes ENABLE ROW LEVEL SECURITY;
          ALTER TABLE floor_display_codes FORCE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS tenant_isolation ON floor_display_codes;
          CREATE POLICY tenant_isolation ON floor_display_codes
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
    await queryRunner.query('DROP TABLE IF EXISTS floor_display_codes');
  }
}
