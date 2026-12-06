import test from "node:test";
import assert from "node:assert/strict";
import { simularRendaFixa } from "../APIS/Finance/FinanceCalculator.js";
import { interpretarTaxasBCB } from "../APIS/Finance/FinanceServer.js";

test("BCB Selic/CDI parsing annualizes the official daily CDI series", () => {
  const taxas = interpretarTaxasBCB(
    [
      { data: "09/12/2026", valor: "14.00" },
      { data: "05/12/2026", valor: "13.75" }
    ],
    [{ data: "03/12/2026", valor: "0.050788" }],
    "2026-12-05"
  );

  assert.equal(taxas.selicAnual, 13.75);
  assert.ok(taxas.cdiAnual > 13 && taxas.cdiAnual < 14);
  assert.equal(taxas.dataSelic, "05/12/2026");
});

test("BCB parser refuses future-only observations instead of presenting them as current", () => {
  assert.throws(
    () => interpretarTaxasBCB(
      [{ data: "09/12/2026", valor: "13.75" }],
      [{ data: "09/12/2026", valor: "0.050788" }],
      "2026-12-05"
    ),
    /não retornou taxas Selic e CDI válidas/
  );
});

test("fixed-income simulation applies tax to taxable products but not LCI/LCA", () => {
  const base = { capitalInicial: 10000, aporteMensal: 500, meses: 24, taxaAnual: 12 };
  const cdb = simularRendaFixa({ ...base, tributacao: "regressiva" });
  const lci = simularRendaFixa({ ...base, tributacao: "isenta" });

  assert.equal(cdb.totalInvestido, 22000);
  assert.ok(cdb.saldoLiquido < lci.saldoLiquido);
  assert.ok(cdb.impostoIR > 0);
  assert.equal(lci.impostoIR, 0);
});

test("fixed-income simulation rejects invalid duration and negative values", () => {
  assert.throws(() => simularRendaFixa({ capitalInicial: 1, aporteMensal: 0, meses: 0, taxaAnual: 5 }), RangeError);
  assert.throws(() => simularRendaFixa({ capitalInicial: -1, aporteMensal: 0, meses: 12, taxaAnual: 5 }), RangeError);
});
