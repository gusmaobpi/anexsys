import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readMachineIdentification } from '../../frontend/src/components/settings/machine-identification';

describe('machine identification reading', () => {
  it('reads a Cielo summary into the terminal fields', () => {
    const reading = readMachineIdentification(`
      CIELO LIO
      Número lógico: 12345678
      Número de série: ABC998877
      EC: 1098765432
    `);
    assert.equal(reading.provider, 'cielo');
    assert.equal(reading.terminalCode, '12345678');
    assert.equal(reading.serialNo, 'ABC998877');
    assert.equal(reading.merchantId, '1098765432');
    assert.equal(reading.name, 'Cielo 12345678');
  });

  it('recognizes Stone and PagBank without inventing a token', () => {
    assert.equal(readMachineIdentification('STONE\nNumero logico 554433').provider, 'stone');
    assert.equal(readMachineIdentification('MODERNINHA PAGBANK\nterminal 99887766').provider, 'pagbank');
    const reading = readMachineIdentification('STONE\nNumero logico 554433');
    assert.equal(reading.terminalCode, '554433');
    assert.equal('clientId' in reading, false);
  });

  it('leaves the fields empty when the photo has no identification', () => {
    const reading = readMachineIdentification('foto fora de foco');
    assert.equal(reading.provider, null);
    assert.equal(reading.terminalCode, null);
    assert.equal(reading.serialNo, null);
    assert.equal(reading.merchantId, null);
    assert.equal(reading.name, null);
  });
});
