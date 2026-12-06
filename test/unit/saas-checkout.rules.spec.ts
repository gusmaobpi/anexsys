import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { accumulatedPercent, addCalendarDays, installmentPlan, normalizeEstablishmentCode, renewalCents, validCnpj, validCpf } from "src/modules/company/application/company/saas-checkout.rules";

describe("AnexSys SaaS checkout", () => {
  it("keeps the annual amount in cents across twelve installments", () => {
    const plan = installmentPlan(100000, 12);
    const total = plan.installmentCents * (plan.count - 1) + plan.lastInstallmentCents;
    assert.equal(total, 100000);
    assert.equal(plan.lastInstallmentCents >= plan.installmentCents, true);
  });

  it("renews by the smaller accumulated index", () => {
    assert.equal(renewalCents(120000, 4.5, 3.2), 123840);
    assert.equal(accumulatedPercent([1, 1]), 2.01);
  });

  it("ends the free period thirty days after the start date", () => {
    assert.equal(addCalendarDays("2026-12-06", 30), "2027-01-05");
  });

  it("accepts an establishment code and a real document", () => {
    assert.equal(normalizeEstablishmentCode("Ateliê Alta"), "ATELIEALTA");
    assert.equal(validCpf("529.982.247-25"), true);
    assert.equal(validCnpj("11.444.777/0001-61"), true);
  });
});
