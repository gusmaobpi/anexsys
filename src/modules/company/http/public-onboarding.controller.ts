import { Body, Controller, Get, Header, Inject, Param, Post, Req } from '@nestjs/common';
import { Public } from 'src/platform/auth/public.decorator';
import { PublicOnboardingService } from '../application/company/public-onboarding.service';
import { SaasCheckoutService } from '../application/company/saas-checkout.service';

@Public()
@Controller('public/onboarding')
export class PublicOnboardingController {
  constructor(
    @Inject(PublicOnboardingService)
    private readonly onboardingService: PublicOnboardingService,
    @Inject(SaasCheckoutService)
    private readonly checkout: SaasCheckoutService,
  ) {}

  @Public()
  @Get('offer')
  offer() {
    return this.checkout.offer();
  }

  @Public()
  @Get('establishment/:code')
  establishment(@Param('code') code: string) {
    return this.checkout.establishment(code);
  }

  @Public()
  @Post('purchase')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  purchase(@Body() body: Record<string, unknown>, @Req() request: { ip?: string; headers: Record<string, string | string[] | undefined> }) {
    const forwarded = request.headers['x-forwarded-for'];
    const remoteIp = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim() || request.ip || '';
    return this.checkout.purchase({
      legalName: text(body.legalName),
      tradeName: text(body.tradeName),
      cnpj: text(body.cnpj),
      adminName: text(body.adminName),
      email: text(body.email),
      phone: text(body.phone),
      establishmentCode: text(body.establishmentCode),
      holderName: text(body.holderName),
      holderCpf: text(body.holderCpf),
      postalCode: text(body.postalCode),
      addressNumber: text(body.addressNumber),
      cardNumber: text(body.cardNumber),
      expiryMonth: text(body.expiryMonth),
      expiryYear: text(body.expiryYear),
      cvv: text(body.cvv),
      installments: Number(body.installments ?? 1),
      acceptedContract: body.acceptedContract === true,
    }, remoteIp);
  }

  @Public()
  @Post('pay')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  pay(@Body() body: Record<string, unknown>, @Req() request: { ip?: string; headers: Record<string, string | string[] | undefined> }) {
    const forwarded = request.headers['x-forwarded-for'];
    const remoteIp = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim() || request.ip || '';
    return this.checkout.pay({ email: text(body.email), password: text(body.password) }, remoteIp);
  }

  @Public()
  @Post('asaas-webhook')
  webhook(@Body() body: { event?: string; payment?: { id?: string } }, @Req() request: { headers: Record<string, string | string[] | undefined> }) {
    const event = body?.event ?? '';
    if (event !== 'PAYMENT_CONFIRMED' && event !== 'PAYMENT_RECEIVED') return { activated: false };
    const header = request.headers['asaas-access-token'];
    return this.checkout.confirmPayment(body.payment?.id ?? '', Array.isArray(header) ? header[0] : header);
  }

  @Public()
  @Post('request-token')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  async requestToken(
    @Body()
    body: {
      companyName?: string;
      cnpj?: string | null;
      adminName?: string;
      email?: string;
      phone?: string;
      password?: string;
    },
  ) {
    return this.onboardingService.requestToken({
      companyName: body?.companyName ?? '',
      cnpj: body?.cnpj ?? null,
      adminName: body?.adminName ?? '',
      email: body?.email ?? '',
      phone: body?.phone ?? '',
      password: body?.password ?? '',
    });
  }

  @Public()
  @Post('verify-token')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  async verifyToken(
    @Body()
    body: {
      registrationId?: string;
      code?: string;
    },
  ) {
    return this.onboardingService.verifyTokenAndProvision({
      registrationId: body?.registrationId ?? '',
      code: body?.code ?? '',
    });
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
