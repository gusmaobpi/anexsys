import { Injectable } from '@nestjs/common';
import { DomainValidationError } from 'src/shared/errors/domain-validation.error';
import { cnpjDigits, isValidCnpj, mapCnpjPayload, type CnpjCard } from './cnpj.rules';

@Injectable()
export class CnpjLookupService {
  async lookup(value: string): Promise<CnpjCard> {
    const cnpj = cnpjDigits(value);
    if (!isValidCnpj(cnpj)) throw new DomainValidationError('O CNPJ informado não é válido.');
    let response: Response;
    try {
      response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, { signal: AbortSignal.timeout(8000) });
    } catch {
      throw new DomainValidationError('A consulta do CNPJ não respondeu. Preencha o cadastro manualmente.');
    }
    if (response.status === 404) throw new DomainValidationError('CNPJ não encontrado na ficha pública.');
    if (!response.ok) throw new DomainValidationError('A consulta do CNPJ não respondeu. Preencha o cadastro manualmente.');
    const payload = (await response.json()) as Record<string, unknown>;
    try {
      return mapCnpjPayload(payload);
    } catch {
      throw new DomainValidationError('A ficha pública do CNPJ veio incompleta.');
    }
  }
}
