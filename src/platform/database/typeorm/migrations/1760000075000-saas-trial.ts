import { MigrationInterface, QueryRunner } from 'typeorm';

export class SaasTrial1760000075000 implements MigrationInterface {
  name = 'SaasTrial1760000075000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE saas_orders ADD COLUMN IF NOT EXISTS trial_ends_on date NULL`);
    await queryRunner.query(`ALTER TABLE saas_orders ADD COLUMN IF NOT EXISTS paid_at timestamptz NULL`);
    await queryRunner.query(`ALTER TABLE saas_orders DROP CONSTRAINT IF EXISTS chk_saas_orders_status`);
    await queryRunner.query(`
      ALTER TABLE saas_orders
        ADD CONSTRAINT chk_saas_orders_status
        CHECK (status IN ('pending', 'analysis', 'trial', 'blocked', 'active', 'failed'))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE saas_orders DROP CONSTRAINT IF EXISTS chk_saas_orders_status`);
    await queryRunner.query(`
      ALTER TABLE saas_orders
        ADD CONSTRAINT chk_saas_orders_status
        CHECK (status IN ('pending', 'analysis', 'active', 'failed'))
    `);
    await queryRunner.query(`ALTER TABLE saas_orders DROP COLUMN IF EXISTS paid_at`);
    await queryRunner.query(`ALTER TABLE saas_orders DROP COLUMN IF EXISTS trial_ends_on`);
  }
}
