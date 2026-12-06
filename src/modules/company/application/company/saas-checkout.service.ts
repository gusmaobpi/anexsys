import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { sendSmtpMessage, type SmtpSecurity } from 'src/modules/email/application/smtp-mail';
import { TenantContext } from 'src/platform/tenancy/tenant-context';
import { DomainValidationError } from 'src/shared/errors/domain-validation.error';
import { PasswordHasherService } from 'src/platform/auth/password-hasher.service';
import { PublicOnboardingService } from './public-onboarding.service';
import {
  SAAS_LOGIN_HOST,
  SAAS_MONTHS,
  SAAS_RESOURCES,
  SAAS_SELLER,
  SAAS_TRIAL_DAYS,
  installmentPlan,
  normalizeEstablishmentCode,
  temporaryPassword,
  validCnpj,
  validCpf,
} from './saas-checkout.rules';

type PurchaseInput = {
  legalName?: string;
  tradeName?: string;
  cnpj?: string;
  adminName?: string;
  email?: string;
  phone?: string;
  establishmentCode?: string;
  holderName?: string;
  holderCpf?: string;
  postalCode?: string;
  addressNumber?: string;
  cardNumber?: string;
  expiryMonth?: string;
  expiryYear?: string;
  cvv?: string;
  installments?: number;
  acceptedContract?: boolean;
};

type AsaasPayload = {
  id?: string;
  status?: string;
  installment?: string;
  customer?: string;
  creditCardToken?: string;
  creditCardBrand?: string;
  creditCardNumber?: string;
  creditCard?: { creditCardToken?: string; creditCardBrand?: string; creditCardNumber?: string };
  errors?: Array<{ description?: string }>;
};

type SaasOrderRow = {
  id: string;
  status: string;
  tenantId: string | null;
  legalName: string;
  tradeName: string;
  cnpj: string;
  adminName: string;
  email: string;
  phone: string;
  establishmentCode: string;
  installments: number;
  annualAmount: string;
  asaasCustomerId: string | null;
  asaasPaymentId: string | null;
  cardToken: string | null;
};

@Injectable()
export class SaasCheckoutService {
  private readonly passwords = new PasswordHasherService();

  constructor(
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(PublicOnboardingService) private readonly onboarding: PublicOnboardingService,
  ) {}

  offer() {
    const annualCents = annualAmountCents();
    const plans = annualCents
      ? Array.from({ length: SAAS_MONTHS }, (_, index) => installmentPlan(annualCents, index + 1))
      : [];
    return {
      seller: SAAS_SELLER,
      processor: 'ASAAS',
      months: SAAS_MONTHS,
      trialDays: SAAS_TRIAL_DAYS,
      loginHost: SAAS_LOGIN_HOST,
      resources: SAAS_RESOURCES,
      annualCents,
      plans,
      ready: Boolean(annualCents && process.env.ASAAS_API_KEY),
      renewal: 'No vencimento, o contrato renova por mais 12 meses pelo menor índice acumulado entre IPCA e IGP-M.',
      card: 'O cartão é obrigatório e fica vinculado. Nos 30 dias grátis não há cobrança. Depois disso o acesso para, e o botão Pagar cobra os 12 meses e devolve a mesma conta, com os dados já cadastrados.',
    };
  }

  async establishment(code: string) {
    const normalized = safeCode(code);
    return TenantContext.run({ tenantId: null, bypass: true }, async () => {
      const rows = await this.rows<{ displayName: string; code: string }>(
        `SELECT display_name AS "displayName", code FROM tenants WHERE upper(code) = $1 AND is_deleted = false LIMIT 1`,
        [normalized],
      );
      return rows[0] ?? { displayName: 'AnexSys', code: normalized };
    });
  }

  async purchase(input: PurchaseInput, remoteIp: string) {
    const offer = this.offer();
    const annualCents = offer.annualCents;
    if (!annualCents || !process.env.ASAAS_API_KEY) {
      throw new DomainValidationError('A cobrança da BPI Governança no ASAAS ainda não está ligada neste ambiente.');
    }
    if (input.acceptedContract !== true) {
      throw new DomainValidationError('Aceite os 30 dias grátis e o contrato de 12 meses para abrir a conta.');
    }
    const legalName = required(input.legalName, 'Informe a razão social.');
    const tradeName = required(input.tradeName, 'Informe o nome que o estabelecimento usa com o cliente.');
    const adminName = required(input.adminName, 'Informe o nome do responsável.');
    const email = required(input.email, 'Informe o e-mail de acesso.').toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new DomainValidationError('Informe um e-mail válido.');
    const cnpj = (input.cnpj ?? '').replace(/\D/g, '');
    if (!validCnpj(cnpj)) throw new DomainValidationError('Informe um CNPJ válido.');
    const holderCpf = (input.holderCpf ?? '').replace(/\D/g, '');
    if (!validCpf(holderCpf)) throw new DomainValidationError('Informe o CPF do titular do cartão.');
    const phone = (input.phone ?? '').replace(/\D/g, '');
    if (phone.length < 10 || phone.length > 11) throw new DomainValidationError('Informe o celular com DDD.');
    const postalCode = (input.postalCode ?? '').replace(/\D/g, '');
    if (postalCode.length !== 8) throw new DomainValidationError('Informe o CEP do titular do cartão.');
    const addressNumber = required(input.addressNumber, 'Informe o número do endereço do titular.');
    const holderName = required(input.holderName, 'Informe o nome impresso no cartão.');
    const cardNumber = (input.cardNumber ?? '').replace(/\D/g, '');
    const expiryMonth = (input.expiryMonth ?? '').replace(/\D/g, '').padStart(2, '0');
    const expiryYear = (input.expiryYear ?? '').replace(/\D/g, '');
    const cvv = (input.cvv ?? '').replace(/\D/g, '');
    if (cardNumber.length < 13 || cardNumber.length > 19 || cvv.length < 3 || cvv.length > 4 || expiryYear.length !== 4) {
      throw new DomainValidationError('Confira o número, a validade e o código do cartão.');
    }
    const code = normalizeCode(input.establishmentCode ?? '');
    const plan = installmentPlan(annualCents, Number(input.installments ?? 1));
    const orderId = randomUUID();

    return TenantContext.run({ tenantId: null, bypass: true }, async () => {
      await this.assertAvailable(code, email);
      await this.dataSource.query(
        `INSERT INTO saas_orders (
           id, establishment_code, legal_name, trade_name, cnpj, admin_name, email, phone,
           holder_cpf, postal_code, address_number, installments, annual_amount, status, accepted_at, renews_on, trial_ends_on
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'pending',now(), current_date + $14::int, current_date + $14::int)`,
        [orderId, code, legalName, tradeName, cnpj, adminName, email, phone, holderCpf, postalCode, addressNumber, plan.count, (annualCents / 100).toFixed(2), SAAS_TRIAL_DAYS],
      );
      let customerId: string | null = null;
      let token: AsaasPayload;
      try {
        const customer = await this.asaas('/customers', {
          name: legalName,
          cpfCnpj: cnpj,
          email,
          mobilePhone: phone,
          postalCode,
          addressNumber,
          externalReference: orderId,
        });
        customerId = customer.id ?? null;
        token = await this.asaas('/creditCard/tokenizeCreditCard', {
          customer: customerId,
          creditCard: { holderName, number: cardNumber, expiryMonth, expiryYear, ccv: cvv },
          creditCardHolderInfo: { name: holderName, email, cpfCnpj: holderCpf, postalCode, addressNumber, phone },
          remoteIp: remoteIp || '127.0.0.1',
        });
      } catch (error) {
        await this.dataSource.query(`UPDATE saas_orders SET status = 'failed' WHERE id = $1 AND status = 'pending'`, [orderId]);
        throw error instanceof DomainValidationError ? error : new DomainValidationError('O ASAAS não vinculou o cartão.');
      }
      const cardToken = token.creditCardToken ?? token.creditCard?.creditCardToken ?? null;
      if (!cardToken) {
        await this.dataSource.query(`UPDATE saas_orders SET status = 'failed' WHERE id = $1 AND status = 'pending'`, [orderId]);
        throw new DomainValidationError('O ASAAS não devolveu o vínculo do cartão. A conta não foi aberta.');
      }
      await this.dataSource.query(
        `UPDATE saas_orders
            SET asaas_customer_id = $2, card_token = $3, card_brand = $4, card_last4 = $5
          WHERE id = $1`,
        [
          orderId,
          customerId,
          cardToken,
          token.creditCardBrand ?? token.creditCard?.creditCardBrand ?? null,
          (token.creditCardNumber ?? token.creditCard?.creditCardNumber ?? cardNumber.slice(-4)).slice(-4),
        ],
      );
      return this.activate(orderId, { legalName, tradeName, cnpj, adminName, email, phone, establishmentCode: code });
    });
  }

  async pay(input: { email?: string; password?: string }, remoteIp: string) {
    const email = required(input.email, 'Informe o e-mail de acesso.').toLowerCase();
    const password = input.password ?? '';
    if (password.length < 8) throw new DomainValidationError('Informe a senha da conta para pagar.');
    return TenantContext.run({ tenantId: null, bypass: true }, async () => {
      const rows = await this.rows<SaasOrderRow>(
        `SELECT id, status, tenant_id AS "tenantId", legal_name AS "legalName", trade_name AS "tradeName", cnpj,
                admin_name AS "adminName", email, phone, establishment_code AS "establishmentCode",
                installments, annual_amount AS "annualAmount", asaas_customer_id AS "asaasCustomerId",
                asaas_payment_id AS "asaasPaymentId", card_token AS "cardToken"
           FROM saas_orders
          WHERE lower(email) = $1 AND status IN ('blocked', 'trial', 'active')
          ORDER BY CASE status WHEN 'blocked' THEN 0 WHEN 'trial' THEN 1 ELSE 2 END, created_at DESC
          LIMIT 1`,
        [email],
      );
      const order = rows[0];
      if (!order?.tenantId) throw new DomainValidationError('Não encontrei uma conta com 30 dias grátis neste e-mail.');
      const hashes = await this.rows<{ passwordHash: string }>(
        `SELECT c.password_hash AS "passwordHash"
           FROM user_credentials c
           JOIN user_identities u ON u.id = c.user_id AND u.tenant_id = c.tenant_id
          WHERE u.tenant_id = $1 AND lower(u.email) = $2 AND u.is_deleted = false
          LIMIT 1`,
        [order.tenantId, email],
      );
      const valid = hashes[0] ? await this.passwords.verify(password, hashes[0].passwordHash) : false;
      if (!valid) throw new DomainValidationError('E-mail ou senha não conferem.');
      if (order.status === 'active') {
        return { status: 'active', establishmentCode: order.establishmentCode, loginUrl: loginUrl(order.establishmentCode), email, message: 'Esta conta já está paga. Entre com a mesma senha.' };
      }
      if (!order.cardToken || !order.asaasCustomerId) {
        throw new DomainValidationError('O cartão vinculado não está disponível para a cobrança.');
      }
      const existing = await this.settleExisting(order);
      if (existing === 'confirmed') return this.resume(order);
      if (existing === 'pending') {
        return { status: 'analysis', establishmentCode: order.establishmentCode, loginUrl: loginUrl(order.establishmentCode), email, message: 'O pagamento está em análise. A mesma conta volta quando o ASAAS confirmar.' };
      }
      const amount = Number(order.annualAmount);
      const count = Number(order.installments);
      const payment = await this.asaas('/payments', {
        customer: order.asaasCustomerId,
        billingType: 'CREDIT_CARD',
        dueDate: new Date().toISOString().slice(0, 10),
        description: `AnexSys 12 meses - ${order.tradeName}`,
        externalReference: order.id,
        creditCardToken: order.cardToken,
        remoteIp: remoteIp || '127.0.0.1',
        ...(count <= 1 ? { value: amount } : { installmentCount: count, totalValue: amount }),
      });
      await this.dataSource.query(
        `UPDATE saas_orders SET asaas_payment_id = $2, asaas_installment_id = $3 WHERE id = $1`,
        [order.id, payment.id ?? null, payment.installment ?? null],
      );
      if (payment.status === 'CONFIRMED' || payment.status === 'RECEIVED') return this.resume(order);
      return { status: 'analysis', establishmentCode: order.establishmentCode, loginUrl: loginUrl(order.establishmentCode), email, message: 'O pagamento está em análise. A mesma conta volta quando o ASAAS confirmar.' };
    });
  }

  async confirmPayment(paymentId: string, token: string | undefined) {
    const expected = process.env.ASAAS_WEBHOOK_TOKEN ?? '';
    if (!expected || token !== expected) throw new DomainValidationError('Aviso do ASAAS não reconhecido.');
    return TenantContext.run({ tenantId: null, bypass: true }, async () => {
      const rows = await this.rows<SaasOrderRow>(
        `SELECT id, status, tenant_id AS "tenantId", legal_name AS "legalName", trade_name AS "tradeName", cnpj,
                admin_name AS "adminName", email, phone, establishment_code AS "establishmentCode",
                installments, annual_amount AS "annualAmount", asaas_customer_id AS "asaasCustomerId",
                asaas_payment_id AS "asaasPaymentId", card_token AS "cardToken"
           FROM saas_orders WHERE asaas_payment_id = $1 LIMIT 1`,
        [paymentId],
      );
      const order = rows[0];
      if (!order || order.status === 'active') return { activated: false };
      if (order.tenantId) return this.resume(order);
      return this.activate(order.id, order);
    });
  }

  private async activate(orderId: string, input: { legalName: string; tradeName: string; cnpj: string; adminName: string; email: string; phone: string; establishmentCode: string }) {
    const password = temporaryPassword();
    const account = await this.onboarding.openPurchasedAccount({ ...input, temporaryPassword: password });
    await this.dataSource.query(`UPDATE saas_orders SET status = 'trial', tenant_id = $2 WHERE id = $1`, [orderId, account.tenantId]);
    const emailed = await this.sendActivation({ to: input.email, adminName: input.adminName, tradeName: input.tradeName, password, code: account.tenantCode });
    return {
      status: 'trial',
      establishmentCode: account.tenantCode,
      loginUrl: loginUrl(account.tenantCode),
      email: input.email,
      emailSent: emailed,
      temporaryPassword: emailed ? null : password,
    };
  }

  private async resume(order: SaasOrderRow) {
    await this.dataSource.query(
      `UPDATE saas_orders
          SET status = 'active', paid_at = COALESCE(paid_at, now()), renews_on = (current_date + interval '12 months')::date
        WHERE id = $1`,
      [order.id],
    );
    if (order.tenantId) {
      await this.dataSource.query(
        `UPDATE tenants SET status = 'active', updated_at = now() WHERE id = $1 AND is_deleted = false`,
        [order.tenantId],
      );
    }
    return {
      status: 'active',
      establishmentCode: order.establishmentCode,
      loginUrl: loginUrl(order.establishmentCode),
      email: order.email,
      message: 'Pagamento confirmado. Entre com a mesma senha para continuar na conta.',
    };
  }

  private async settleExisting(order: SaasOrderRow): Promise<'confirmed' | 'pending' | 'failed'> {
    if (!order.asaasPaymentId) return 'failed';
    const payment = await this.asaasGet(`/payments/${order.asaasPaymentId}`);
    if (!payment) {
      await this.dataSource.query(`UPDATE saas_orders SET asaas_payment_id = NULL, asaas_installment_id = NULL WHERE id = $1`, [order.id]);
      return 'failed';
    }
    if (payment.status === 'CONFIRMED' || payment.status === 'RECEIVED') return 'confirmed';
    if (payment.status === 'PENDING' || payment.status === 'AWAITING_RISK_ANALYSIS') return 'pending';
    await this.dataSource.query(`UPDATE saas_orders SET asaas_payment_id = NULL, asaas_installment_id = NULL WHERE id = $1`, [order.id]);
    return 'failed';
  }

  private async assertAvailable(code: string, email: string) {
    const tenants = await this.rows(`SELECT id FROM tenants WHERE upper(code) = $1 AND is_deleted = false LIMIT 1`, [code]);
    if (tenants[0]) throw new DomainValidationError('Este código de estabelecimento já está em uso.');
    const people = await this.rows(`SELECT id FROM user_identities WHERE lower(email) = $1 AND is_deleted = false LIMIT 1`, [email]);
    if (people[0]) throw new DomainValidationError('Este e-mail já acessa uma conta do AnexSys.');
    const orders = await this.rows(`SELECT id FROM saas_orders WHERE establishment_code = $1 AND status IN ('analysis', 'trial', 'blocked', 'active') LIMIT 1`, [code]);
    if (orders[0]) throw new DomainValidationError('Este código de estabelecimento já está em uma compra.');
  }

  private async asaas(path: string, body: unknown): Promise<AsaasPayload> {
    const payload = await this.asaasRequest('POST', path, body);
    if (!payload.ok) {
      throw new DomainValidationError(payload.body?.errors?.[0]?.description || 'O ASAAS não aceitou o cartão.');
    }
    return payload.body ?? {};
  }

  private async asaasGet(path: string): Promise<AsaasPayload | null> {
    const payload = await this.asaasRequest('GET', path);
    if (payload.status === 404) return null;
    if (!payload.ok) {
      throw new DomainValidationError(payload.body?.errors?.[0]?.description || 'O ASAAS não informou o pagamento.');
    }
    return payload.body ?? {};
  }

  private async asaasRequest(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ ok: boolean; status: number; body: AsaasPayload | null }> {
    const key = process.env.ASAAS_API_KEY ?? '';
    const base = (process.env.ASAAS_ENV ?? 'sandbox').toLowerCase() === 'production' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', access_token: key, 'User-Agent': 'AnexSys' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => null)) as AsaasPayload | null;
    return { ok: response.ok, status: response.status, body: payload };
  }

  private async sendActivation(input: { to: string; adminName: string; tradeName: string; password: string; code: string }) {
    try {
      const rows = await this.rows<{ host: string; port: number; security: SmtpSecurity; username: string; password: string; from_name: string; from_address: string }>(
        `SELECT host, port, security, username, password, from_name, from_address
           FROM email_settings
          WHERE host <> '' AND username <> '' AND password <> '' AND from_address <> ''
          ORDER BY updated_at DESC LIMIT 1`,
      );
      const smtp = rows[0];
      if (!smtp) return false;
      await sendSmtpMessage({
        host: smtp.host,
        port: Number(smtp.port || 587),
        security: smtp.security || 'starttls',
        username: smtp.username,
        password: smtp.password,
        fromName: smtp.from_name || 'ANEXSYS',
        fromAddress: smtp.from_address,
        to: input.to,
        subject: 'Seu acesso ao AnexSys está aberto por 30 dias',
        text: [
          `Olá, ${input.adminName}!`,
          '',
          `A conta ${input.tradeName} está aberta por 30 dias grátis.`,
          `Usuário: ${input.to}`,
          `Senha: ${input.password}`,
          `Entrada: ${loginUrl(input.code)}`,
          '',
          'O cartão ficou vinculado na ASAAS da BPI Governança e ainda não foi cobrado.',
          'No fim dos 30 dias o acesso para. Clique em Pagar para continuar na mesma conta, com os dados que você já cadastrou.',
        ].join('\n'),
      });
      return true;
    } catch {
      return false;
    }
  }

  private async rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.dataSource.query(sql, params)) as T[];
  }
}

function annualAmountCents(): number | null {
  const amount = Number(process.env.ANEXSYS_ANNUAL_AMOUNT ?? '');
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

function required(value: string | undefined, message: string): string {
  const text = (value ?? '').trim();
  if (text.length < 2) throw new DomainValidationError(message);
  return text;
}

function normalizeCode(value: string): string {
  try {
    return normalizeEstablishmentCode(value);
  } catch (error) {
    throw new DomainValidationError(error instanceof Error ? error.message : 'Informe o código do estabelecimento.');
  }
}

function safeCode(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 20);
}

function loginUrl(code: string): string {
  return `https://${SAAS_LOGIN_HOST}/${code.toLowerCase()}`;
}
