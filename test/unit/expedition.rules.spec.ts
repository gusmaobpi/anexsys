import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  expeditionLane,
  familyNotice,
  pendingFamilyOrderNos,
  shelfCoordinate,
  shelfLabel,
} from 'src/modules/dashboard/application/expedition.rules';

describe('expedition room rules', () => {
  it('moves a bag to não veio buscar only after the promised instant', () => {
    const promised = new Date('2026-12-05T18:00:00-03:00');
    assert.equal(expeditionLane(promised, new Date('2026-12-05T17:59:00-03:00')), 'ready');
    assert.equal(expeditionLane(promised, new Date('2026-12-05T18:00:00-03:00')), 'ready');
    assert.equal(expeditionLane(promised, new Date('2026-12-05T18:00:01-03:00')), 'overdue');
  });

  it('warns only about bags that are still on the belt', () => {
    const pending = pendingFamilyOrderNos([
      { orderNo: 'AAA000016-1', status: 'in_production' },
      { orderNo: 'AAA000016-2', status: 'ready_for_pickup' },
      { orderNo: 'AAA000016-3', status: 'picked_up' },
      { orderNo: 'AAA000016-4', status: 'cancelled' },
    ]);
    assert.deepEqual(pending, ['AAA000016-1']);
    assert.equal(familyNotice(pending), 'Ainda existe a sacola AAA000016-1 em produção.');
    assert.equal(familyNotice([]), null);
    assert.equal(
      familyNotice(['AAA000016-1', 'AAA000016-5']),
      'Ainda existem as sacolas AAA000016-1 e AAA000016-5 em produção.',
    );
  });

  it('names the shelf and the row the way the floor speaks', () => {
    assert.equal(shelfLabel('3', 'B'), 'Prateleira 3 · Fila B');
    assert.equal(shelfLabel(null, null), 'Sem lugar');
    assert.equal(shelfCoordinate('  12   A  '), '12 A');
    assert.equal(shelfCoordinate('   '), null);
  });
});
