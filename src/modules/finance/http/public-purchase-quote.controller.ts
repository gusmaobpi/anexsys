import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsArray, IsNumber, IsUUID, ValidateNested } from 'class-validator';
import { Public } from 'src/platform/auth/public.decorator';
import { FinanceLedger } from '../application/finance/finance-ledger';

class QuoteLineBody {
  @IsUUID()
  materialId!: string;

  @Type(() => Number)
  @IsNumber()
  unitPrice!: number;
}

class QuoteAnswerBody {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => QuoteLineBody)
  lines!: QuoteLineBody[];
}

@Public()
@Controller('public/purchase-quotes')
export class PublicPurchaseQuoteController {
  constructor(@Inject(FinanceLedger) private readonly ledger: FinanceLedger) {}

  @Get(':token')
  quote(@Param('token') token: string) {
    return this.ledger.publicQuote(token);
  }

  @Post(':token')
  answer(@Param('token') token: string, @Body() body: QuoteAnswerBody) {
    return this.ledger.answerQuote(token, body.lines);
  }
}
