import { Module } from '@nestjs/common';
import { CnpjLookupService } from './application/cnpj-lookup.service';
import { CnpjController } from './http/cnpj.controller';

@Module({
  controllers: [CnpjController],
  providers: [CnpjLookupService],
})
export class RegistryModule {}
