import { MigrationInterface, QueryRunner } from 'typeorm';

export class SaasCheckout1760000074000 implements MigrationInterface {
  name = 'SaasCheckout1760000074000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS saas_orders (
        id uuid PRIMARY KEY,
        establishment_code varchar(20) NOT NULL,
        legal_name varchar(160) NOT NULL,
        trade_name varchar(160) NOT NULL,
        cnpj varchar(14) NOT NULL,
        admin_name varchar(160) NOT NULL,
        email varchar(180) NOT NULL,
        phone varchar(20) NOT NULL,
        holder_cpf varchar(11) NOT NULL,
        postal_code varchar(8) NOT NULL,
        address_number varchar(20) NOT NULL,
        installments integer NOT NULL,
        annual_amount numeric(18,2) NOT NULL,
        asaas_customer_id varchar(50) NULL,
        asaas_payment_id varchar(50) NULL,
        asaas_installment_id varchar(50) NULL,
        card_token text NULL,
        card_brand varchar(20) NULL,
        card_last4 varchar(4) NULL,
        status varchar(30) NOT NULL,
        tenant_id uuid NULL,
        accepted_at timestamptz NOT NULL,
        renews_on date NOT NULL,
        trial_ends_on date NULL,
        paid_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_saas_orders_status CHECK (status IN ('pending', 'analysis', 'trial', 'blocked', 'active', 'failed')),
        CONSTRAINT chk_saas_orders_installments CHECK (installments BETWEEN 1 AND 12)
      )
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anexsys_app') THEN
          GRANT SELECT, INSERT, UPDATE, DELETE ON saas_orders TO anexsys_app;
        END IF;
      END
      $$
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS saas_orders');
  }
}
