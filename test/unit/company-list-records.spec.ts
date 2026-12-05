import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  normalizeCompanyListRecords,
  normalizeCompanyRecord,
  resolveActiveCompanyId,
} from '../../frontend/src/components/admin/company-list-records';

describe('company list response normalization', () => {
  it('keeps valid tenant list fields for grid rendering', () => {
    const [record] = normalizeCompanyListRecords([
      {
        id: 'tenant-1',
        code: 'ANXDEV',
        legalName: 'ANEXSYS DEV LTDA',
        displayName: 'ANEXSYS DEV',
        status: 'active',
        warrantyAdjustmentPeriodDays: 5,
        warrantyExecutionPeriodDays: 9,
        blockDeliveryWithOutstandingBalance: true,
      },
    ]);

    assert.deepEqual(record, {
      id: 'tenant-1',
      code: 'ANXDEV',
      legalName: 'ANEXSYS DEV LTDA',
      displayName: 'ANEXSYS DEV',
      status: 'active',
      warrantyAdjustmentPeriodDays: 5,
      warrantyExecutionPeriodDays: 9,
      blockDeliveryWithOutstandingBalance: true,
      delayAlertLeadHours: 2,
      grade1Minutes: 30,
      grade2Minutes: 60,
      grade3Minutes: 90,
      grade4Minutes: 180,
      maxPiecesPerBag: 5,
      showItemModel: false,
      showItemSerial: false,
    });
  });

  it('fills grid-safe defaults when the list response is partial', () => {
    const record = normalizeCompanyRecord(
      {
        code: 'ANXDEV',
        legalName: 'ANEXSYS DEV LTDA',
        displayName: 'ANEXSYS DEV',
      },
      0,
    );

    assert.deepEqual(record, {
      id: 'ANXDEV',
      code: 'ANXDEV',
      legalName: 'ANEXSYS DEV LTDA',
      displayName: 'ANEXSYS DEV',
      status: 'active',
      warrantyAdjustmentPeriodDays: 7,
      warrantyExecutionPeriodDays: 90,
      blockDeliveryWithOutstandingBalance: true,
      delayAlertLeadHours: 2,
      grade1Minutes: 30,
      grade2Minutes: 60,
      grade3Minutes: 90,
      grade4Minutes: 180,
      maxPiecesPerBag: 5,
      showItemModel: false,
      showItemSerial: false,
    });
  });

  it('fills missing identity and naming fields with stable fallbacks', () => {
    const record = normalizeCompanyRecord({}, 1);

    assert.deepEqual(record, {
      id: 'TENANT-2',
      code: 'TENANT-2',
      legalName: 'TENANT-2',
      displayName: 'TENANT-2',
      status: 'active',
      warrantyAdjustmentPeriodDays: 7,
      warrantyExecutionPeriodDays: 90,
      blockDeliveryWithOutstandingBalance: true,
      delayAlertLeadHours: 2,
      grade1Minutes: 30,
      grade2Minutes: 60,
      grade3Minutes: 90,
      grade4Minutes: 180,
      maxPiecesPerBag: 5,
      showItemModel: false,
      showItemSerial: false,
    });
  });

  it('preserves the current active company when the normalized list still contains it', () => {
    const records = normalizeCompanyListRecords([
      { id: 'tenant-1', code: 'ANXDEV', legalName: 'ANEXSYS DEV LTDA', displayName: 'ANEXSYS DEV' },
      { id: 'tenant-2', code: 'ANXHQ', legalName: 'ANEXSYS HQ LTDA', displayName: 'ANEXSYS HQ' },
    ]);

    assert.equal(resolveActiveCompanyId(records, 'tenant-2', 'ANXHQ'), 'tenant-2');
  });

  it('preserves the active company by code when a later response omits the original id', () => {
    const records = normalizeCompanyListRecords([
      { code: 'ANXDEV', legalName: 'ANEXSYS DEV LTDA', displayName: 'ANEXSYS DEV' },
      { code: 'ANXHQ', legalName: 'ANEXSYS HQ LTDA', displayName: 'ANEXSYS HQ' },
    ]);

    assert.equal(resolveActiveCompanyId(records, 'tenant-2', 'ANXHQ'), 'ANXHQ');
  });

  it('uses a provided fallback id when a partial mutation response omits id', () => {
    const record = normalizeCompanyRecord(
      {
        code: 'ANXDEV',
        legalName: 'ANEXSYS DEV LTDA',
        displayName: 'ANEXSYS DEV',
      },
      0,
      { fallbackId: 'tenant-1' },
    );

    assert.equal(record.id, 'tenant-1');
  });
});
