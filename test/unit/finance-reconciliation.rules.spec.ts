import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decideCardMatches, decideStatementMatches, parseCardStatement, parseItauFebraban, sameBankAccount } from "src/modules/finance/application/finance/finance-reconciliation.rules";

function febrabanLine() {
  const line = Array.from({ length: 240 }, () => " ");
  const put = (start: number, value: string) => {
    value.split("").forEach((char, index) => { line[start + index] = char; });
  };
  put(0, "341");
  line[7] = "3";
  line[13] = "E";
  put(52, "01234");
  put(58, "000000123456");
  put(142, "06122026");
  put(150, "000000000000001234");
  line[168] = "C";
  put(172, "1234");
  put(176, "PIX RECEBIDO");
  return line.join("");
}

describe("Itaú Febraban reconciliation", () => {
  it("reads the statement segment and compares the account without leading zeros", () => {
    const [line] = parseItauFebraban(febrabanLine());
    assert.equal(line.cents, 1234);
    assert.equal(line.direction, "in");
    assert.equal(line.postedOn, "2026-12-06");
    assert.equal(line.historyCode, "1234");
    assert.equal(sameBankAccount(line.agency, line.account, "1234", "123456"), true);
    assert.equal(sameBankAccount(line.agency, line.account, "1234", "1234567", "", "7"), true);
    assert.equal(sameBankAccount(line.agency, line.account, "9999", "123456"), false);
  });

  it("matches one treasury movement to the cent and leaves an ambiguous pair open", () => {
    const lines = [
      { lineNo: 1, bankCode: "341", agency: "1", agencyDigit: "", account: "1", accountDigit: "", postedOn: "2026-12-06", direction: "out" as const, cents: 5000, historyCode: "0001", history: "PAGTO", documentNo: "" },
      { lineNo: 2, bankCode: "341", agency: "1", agencyDigit: "", account: "1", accountDigit: "", postedOn: "2026-12-06", direction: "out" as const, cents: 800, historyCode: "0099", history: "TARIFA", documentNo: "" },
    ];
    const decisions = decideStatementMatches({
      lines,
      movements: [
        { id: "a", cents: 5000, direction: "out", postedOn: "2026-12-06" },
        { id: "b", cents: 5000, direction: "out", postedOn: "2026-12-06" },
      ],
      rules: [{ historyCode: "0099", direction: "out", action: "generate", auto: true, toleranceDays: 0 }],
    });
    assert.equal(decisions[0].status, "ambiguous");
    assert.equal(decisions[1].status, "generated");
  });

  it("matches a card sale by NSU and the same cents", () => {
    const lines = parseCardStatement("data;nsu;autorizacao;valor;bandeira;operadora\n06/12/2026;123;ABC;12,34;VISA;cielo");
    const decisions = decideCardMatches(lines, [{ id: "sale", cents: 1234, postedOn: "2026-12-06", nsu: "123", authorization: "ABC", provider: "cielo" }], 0);
    assert.equal(decisions[0].status, "matched");
    assert.equal(decisions[0].candidateId, "sale");
  });
});
