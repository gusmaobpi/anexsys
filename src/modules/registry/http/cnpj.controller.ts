import { Controller, Get, Inject, Param } from '@nestjs/common';
import { CnpjLookupService } from '../application/cnpj-lookup.service';

@Controller('registry')
export class CnpjController {
  constructor(@Inject(CnpjLookupService) private readonly cnpjLookupService: CnpjLookupService) {}

  @Get('cnpj/:cnpj')
  lookup(@Param('cnpj') cnpj: string) {
    return this.cnpjLookupService.lookup(cnpj);
  }
}
