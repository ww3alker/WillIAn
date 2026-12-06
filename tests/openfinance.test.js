import test from "node:test";
import assert from "node:assert/strict";
import { interpretarExtratoFinanceiro } from "../APIS/Finance/StatementParser.js";

test("OFX import reads ledger balance without retaining account identifiers", () => {
  const contas = interpretarExtratoFinanceiro(
    "OFXHEADER:100\n<OFX><FI><ORG>Banco Exemplo</ORG></FI><BANKACCTFROM><BANKID>123</BANKID><ACCTID>987654</ACCTID><ACCTTYPE>CHECKING</ACCTTYPE></BANKACCTFROM><LEDGERBAL><BALAMT>1234.56</BALAMT><DTASOF>20261205120000</DTASOF></LEDGERBAL></OFX>",
    "extrato.ofx"
  );

  assert.deepEqual(contas, [{
    institution: "Banco Exemplo",
    name: "Conta corrente",
    balance: 1234.56,
    currencyCode: "BRL",
    statementDate: "20261205120000"
  }]);
  assert.equal(JSON.stringify(contas).includes("987654"), false);
});

test("CSV import parses Brazilian currency, quoted separators, and multiple account rows", () => {
  const contas = interpretarExtratoFinanceiro(
    'Instituição;Conta;Saldo;Moeda\n"Banco; do Brasil";Corrente;"R$ 1.234,56";BRL\nBanco Exemplo;Poupança;"-50,25";BRL',
    "saldos.csv"
  );

  assert.deepEqual(contas.map(({ institution, name, balance, currencyCode }) =>
    ({ institution, name, balance, currencyCode })
  ), [
    { institution: "Banco; do Brasil", name: "Corrente", balance: 1234.56, currencyCode: "BRL" },
    { institution: "Banco Exemplo", name: "Poupança", balance: -50.25, currencyCode: "BRL" }
  ]);
});

test("CSV import supports decimal-dot values and reports missing balance columns", () => {
  const contas = interpretarExtratoFinanceiro("Account,Balance\nChecking,1234.56", "balances.csv");
  assert.equal(contas[0].balance, 1234.56);
  assert.throws(
    () => interpretarExtratoFinanceiro("Conta;Data\nCorrente;2026-12-05", "extrato.csv"),
    /Não encontrei uma coluna de saldo/
  );
});
