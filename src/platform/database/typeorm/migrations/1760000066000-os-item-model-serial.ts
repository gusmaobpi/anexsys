import { MigrationInterface, QueryRunner } from 'typeorm';

export class OsItemModelSerial1760000066000 implements MigrationInterface {
  name = 'OsItemModelSerial1760000066000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS show_item_model boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS show_item_serial boolean NOT NULL DEFAULT false`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE tenants DROP COLUMN IF EXISTS show_item_serial`);
    await queryRunner.query(`ALTER TABLE tenants DROP COLUMN IF EXISTS show_item_model`);
  }
}
