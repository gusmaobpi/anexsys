import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  movementAverage,
  purchaseMessage,
  purchaseSuggestion,
  reorderPoint,
  whatsappPurchaseUrl,
} from 'src/modules/stock/application/stock.rules';

describe('stock replenishment', () => {
  it('builds the reorder point from monthly use, supplier lead time and minimum stock', () => {
    assert.equal(reorderPoint(30, 10, 5), 15);
    assert.equal(purchaseSuggestion(15, 4, 0), 11);
    assert.equal(purchaseSuggestion(15, 4, 12), 0);
  });

  it('suggests a repurchase when the balance reaches the minimum before any history exists', () => {
    assert.equal(reorderPoint(0, 10, 5), 5);
    assert.equal(purchaseSuggestion(5, 5, 0), 0);
    assert.equal(purchaseSuggestion(5, 4, 0), 1);
  });

  it('averages only the months that had outbound use', () => {
    assert.equal(movementAverage([]), null);
    assert.equal(movementAverage([0, 0]), null);
    assert.equal(movementAverage([10, 20]), 15);
  });

  it('opens WhatsApp with the purchase text and a Brazilian number', () => {
    const message = purchaseMessage({
      branchName: 'Centro',
      supplierName: 'Aviamentos',
      lines: [{ name: 'Zíper', quantity: 12, unit: 'un' }],
    });
    assert.match(message, /Pedido de compra/);
    assert.match(message, /Zíper: 12 un/);
    const url = whatsappPurchaseUrl('(11) 98888-7777', message);
    assert.equal(url?.startsWith('https://wa.me/5511988887777?text='), true);
    assert.equal(whatsappPurchaseUrl('123', message), null);
  });
});
