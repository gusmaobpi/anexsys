import { MigrationInterface, QueryRunner } from 'typeorm';

export class CnpjProfile1760000071000 implements MigrationInterface {
  name = 'CnpjProfile1760000071000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const supplierColumns = [
      'ADD COLUMN IF NOT EXISTS cnpj varchar(14) NULL',
      'ADD COLUMN IF NOT EXISTS trade_name text NULL',
      'ADD COLUMN IF NOT EXISTS email varchar(255) NULL',
      'ADD COLUMN IF NOT EXISTS postal_code varchar(8) NULL',
      'ADD COLUMN IF NOT EXISTS street text NULL',
      'ADD COLUMN IF NOT EXISTS address_number text NULL',
      'ADD COLUMN IF NOT EXISTS complement text NULL',
      'ADD COLUMN IF NOT EXISTS district text NULL',
      'ADD COLUMN IF NOT EXISTS city text NULL',
      'ADD COLUMN IF NOT EXISTS state varchar(2) NULL',
      'ADD COLUMN IF NOT EXISTS state_registration varchar(30) NULL',
      'ADD COLUMN IF NOT EXISTS municipal_registration varchar(30) NULL',
      'ADD COLUMN IF NOT EXISTS main_cnae varchar(10) NULL',
      'ADD COLUMN IF NOT EXISTS cnae_description text NULL',
      'ADD COLUMN IF NOT EXISTS tax_regime varchar(40) NULL',
      'ADD COLUMN IF NOT EXISTS registration_status varchar(40) NULL',
    ];
    for (const column of supplierColumns) {
      await queryRunner.query(`ALTER TABLE stock_suppliers ${column}`);
    }
    const customerColumns = [
      'ADD COLUMN IF NOT EXISTS state_registration varchar(30) NULL',
      'ADD COLUMN IF NOT EXISTS municipal_registration varchar(30) NULL',
      'ADD COLUMN IF NOT EXISTS main_cnae varchar(10) NULL',
      'ADD COLUMN IF NOT EXISTS cnae_description text NULL',
      'ADD COLUMN IF NOT EXISTS tax_regime varchar(40) NULL',
      'ADD COLUMN IF NOT EXISTS registration_status varchar(40) NULL',
    ];
    for (const column of customerColumns) {
      await queryRunner.query(`ALTER TABLE customers ${column}`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const column of ['cnpj', 'trade_name', 'email', 'postal_code', 'street', 'address_number', 'complement', 'district', 'city', 'state', 'state_registration', 'municipal_registration', 'main_cnae', 'cnae_description', 'tax_regime', 'registration_status']) {
      await queryRunner.query(`ALTER TABLE stock_suppliers DROP COLUMN IF EXISTS ${column}`);
    }
    for (const column of ['state_registration', 'municipal_registration', 'main_cnae', 'cnae_description', 'tax_regime', 'registration_status']) {
      await queryRunner.query(`ALTER TABLE customers DROP COLUMN IF EXISTS ${column}`);
    }
  }
}
