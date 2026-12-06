import { MigrationInterface, QueryRunner } from 'typeorm';

export class MachinePartnership1760000069000 implements MigrationInterface {
  name = 'MachinePartnership1760000069000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE payment_provider_configs
        ADD COLUMN IF NOT EXISTS partnership_active boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(`
      ALTER TABLE payment_terminals
        ADD COLUMN IF NOT EXISTS serial_no varchar(80) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE payment_terminals
        ADD COLUMN IF NOT EXISTS identification_mime varchar(40) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE payment_terminals
        ADD COLUMN IF NOT EXISTS identification_base64 text NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE payment_terminals DROP COLUMN IF EXISTS identification_base64`);
    await queryRunner.query(`ALTER TABLE payment_terminals DROP COLUMN IF EXISTS identification_mime`);
    await queryRunner.query(`ALTER TABLE payment_terminals DROP COLUMN IF EXISTS serial_no`);
    await queryRunner.query(`ALTER TABLE payment_provider_configs DROP COLUMN IF EXISTS partnership_active`);
  }
}
