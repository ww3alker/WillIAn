const IOF_POR_DIA = [100, 96, 93, 90, 86, 83, 80, 76, 73, 70, 66, 63, 60, 56, 53, 50, 46, 43, 40, 36, 33, 30, 26, 23, 20, 16, 13, 10, 6, 3, 0];

function aliquotaIR(dias) {
  if (dias <= 180) return 0.225;
  if (dias <= 360) return 0.2;
  if (dias <= 720) return 0.175;
  return 0.15;
}

function aliquotaIOF(dias) {
  if (dias >= 30) return 0;
  return IOF_POR_DIA[Math.max(0, Math.floor(dias))] / 100;
}

export function simularRendaFixa({
  capitalInicial,
  aporteMensal,
  meses,
  taxaAnual,
  tributacao = "regressiva"
}) {
  const capital = Number(capitalInicial);
  const aporte = Number(aporteMensal);
  const prazo = Number(meses);
  const taxa = Number(taxaAnual);

  if (![capital, aporte, prazo, taxa].every(Number.isFinite) || capital < 0 || aporte < 0 || taxa < 0) {
    throw new RangeError("Informe valores válidos e não negativos para a simulação.");
  }
  if (!Number.isInteger(prazo) || prazo < 1 || prazo > 600 || taxa > 1000) {
    throw new RangeError("O prazo deve ser de 1 a 600 meses e a taxa anual deve ser realista.");
  }
  if (!["regressiva", "isenta"].includes(tributacao)) {
    throw new RangeError("Selecione uma regra tributária válida.");
  }

  const taxaMensal = Math.pow(1 + taxa / 100, 1 / 12) - 1;
  let saldoBruto = 0;
  let rendimentoLiquido = 0;
  let impostoIR = 0;
  let impostoIOF = 0;

  for (let mesDoAporte = 0; mesDoAporte <= prazo; mesDoAporte += 1) {
    const valorAportado = mesDoAporte === 0 ? capital : aporte;
    if (mesDoAporte > 0 && aporte === 0) continue;

    const mesesAplicados = prazo - mesDoAporte;
    const valorBruto = valorAportado * Math.pow(1 + taxaMensal, mesesAplicados);
    const rendimentoBruto = Math.max(0, valorBruto - valorAportado);
    const diasAplicados = Math.floor(mesesAplicados * (365 / 12));
    const iof = tributacao === "regressiva" ? rendimentoBruto * aliquotaIOF(diasAplicados) : 0;
    const baseIR = Math.max(0, rendimentoBruto - iof);
    const ir = tributacao === "regressiva" ? baseIR * aliquotaIR(diasAplicados) : 0;

    saldoBruto += valorBruto;
    impostoIOF += iof;
    impostoIR += ir;
    rendimentoLiquido += rendimentoBruto - iof - ir;
  }

  const totalInvestido = capital + aporte * prazo;
  return {
    totalInvestido,
    saldoBruto,
    rendimentoBruto: saldoBruto - totalInvestido,
    saldoLiquido: totalInvestido + rendimentoLiquido,
    rendimentoLiquido,
    impostoIR,
    impostoIOF,
    taxaAnual: taxa,
    tributacao
  };
}
