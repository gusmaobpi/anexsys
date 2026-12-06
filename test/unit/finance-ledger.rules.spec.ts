import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addMonths, installmentDates, retentionAmount } from "src/modules/finance/application/finance/finance-ledger.rules";

describe("finance ledger rules", () => {
  it("soma as retenções sobre o valor bruto", () => {
    assert.equal(retentionAmount(1000, { irrf: 1.5, csrf: 4.65, iss: 0, inss: 0 }), 61.5);
    assert.equal(retentionAmount(0, { irrf: 1.5, csrf: 0, iss: 0, inss: 0 }), 0);
  });

  it("mantém o dia do mês e cobre doze parcelas sem vigência", () => {
    assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
    const dates = installmentDates("2026-03-10", null, "2026-03-01");
    assert.equal(dates.length, 12);
    assert.equal(dates[0], "2026-03-10");
    assert.equal(dates[11], "2027-02-10");
  });

  it("para na data final do contrato", () => {
    assert.deepEqual(installmentDates("2026-01-05", "2026-03-05", "2026-01-01"), ["2026-01-05", "2026-02-05", "2026-03-05"]);
  });
});
