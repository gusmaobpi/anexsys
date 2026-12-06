import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isValidCnpj, mapCnpjPayload } from 'src/modules/registry/application/cnpj.rules';

describe('cnpj public card', () => {
  it('rejects a repeated CNPJ and accepts a valid check digit', () => {
    assert.equal(isValidCnpj('11111111111111'), false);
    assert.equal(isValidCnpj('11444777000161'), true);
  });

  it('maps the public company card and names the tax regime', () => {
    const card = mapCnpjPayload({
      cnpj: '11444777000161',
      razao_social: 'Aviamentos Centro Ltda',
      nome_fantasia: 'Aviamentos Centro',
      email: 'COMPRAS@AVIAMENTOS.COM',
      ddd_telefone_1: '11988887777',
      cep: '01310-100',
      logradouro: 'Avenida Paulista',
      numero: '1000',
      complemento: 'Sala 2',
      bairro: 'Bela Vista',
      municipio: 'São Paulo',
      uf: 'sp',
      cnae_fiscal: 4755501,
      cnae_fiscal_descricao: 'Comércio varejista de tecidos',
      opcao_pelo_simples: true,
      opcao_pelo_mei: false,
      descricao_situacao_cadastral: 'Ativa',
    });
    assert.equal(card.legalName, 'Aviamentos Centro Ltda');
    assert.equal(card.tradeName, 'Aviamentos Centro');
    assert.equal(card.email, 'compras@aviamentos.com');
    assert.equal(card.postalCode, '01310100');
    assert.equal(card.state, 'SP');
    assert.equal(card.mainCnae, '4755501');
    assert.equal(card.taxRegime, 'Simples Nacional');
    assert.equal(card.registrationStatus, 'Ativa');
  });

  it('prefers MEI when both regime flags come filled', () => {
    const card = mapCnpjPayload({
      cnpj: '11444777000161',
      razao_social: 'Maria Aviamentos',
      opcao_pelo_mei: true,
      opcao_pelo_simples: true,
    });
    assert.equal(card.taxRegime, 'MEI');
  });
});
