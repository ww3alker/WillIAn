function normalizarCabecalho(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function interpretarValor(valor) {
  let texto = String(valor ?? "").trim().replace(/[^\d,.\-+()]/g, "");
  if (!texto) return null;

  const negativo = texto.startsWith("(") && texto.endsWith(")");
  texto = texto.replace(/[()]/g, "");
  const virgula = texto.lastIndexOf(",");
  const ponto = texto.lastIndexOf(".");
  if (virgula >= 0 && ponto >= 0) {
    texto = virgula > ponto
      ? texto.replace(/\./g, "").replace(",", ".")
      : texto.replace(/,/g, "");
  } else if (virgula >= 0) {
    texto = texto.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d{1,3}(?:\.\d{3})+$/.test(texto)) {
    texto = texto.replace(/\./g, "");
  }

  const numero = Number(texto);
  return Number.isFinite(numero) ? (negativo ? -Math.abs(numero) : numero) : null;
}

function lerCampoOfx(texto, campo) {
  const expressao = new RegExp(`<${campo}\\b[^>]*>\\s*([^<\\r\\n]+)`, "i");
  return expressao.exec(texto)?.[1]?.trim() || "";
}

function interpretarOfx(texto, nomeArquivo) {
  const ledger = /<LEDGERBAL\b[^>]*>([\s\S]*?)(?:<\/LEDGERBAL>|(?=<(?:AVAILBAL|LEDGERBAL)\b)|$)/i.exec(texto)?.[1];
  const valorSaldo = ledger ? lerCampoOfx(ledger, "BALAMT") : "";
  const saldo = interpretarValor(valorSaldo);
  if (saldo === null) throw new Error("O OFX não contém um saldo válido em LEDGERBAL/BALAMT.");

  const codigoBanco = lerCampoOfx(texto, "BANKID");
  const instituicao = lerCampoOfx(texto, "ORG") || (codigoBanco ? `Banco ${codigoBanco}` : nomeArquivo);
  const tiposConta = {
    CHECKING: "Conta corrente",
    SAVINGS: "Poupança",
    MONEYMRKT: "Conta investimento",
    CREDITLINE: "Linha de crédito"
  };
  const tipoConta = lerCampoOfx(texto, "ACCTTYPE").toUpperCase();
  const moeda = lerCampoOfx(texto, "CURDEF").toUpperCase();
  const dataSaldo = lerCampoOfx(ledger, "DTASOF");
  return [{
    institution: instituicao.slice(0, 100),
    name: tiposConta[tipoConta] || "Conta",
    balance: saldo,
    currencyCode: /^[A-Z]{3}$/.test(moeda) ? moeda : "BRL",
    statementDate: dataSaldo || ""
  }];
}

function detectarDelimitador(linha) {
  let aspas = false;
  const contagens = { ";": 0, ",": 0, "\t": 0 };
  for (let indice = 0; indice < linha.length; indice += 1) {
    const caractere = linha[indice];
    if (caractere === '"') {
      if (aspas && linha[indice + 1] === '"') indice += 1;
      else aspas = !aspas;
    } else if (!aspas && Object.hasOwn(contagens, caractere)) {
      contagens[caractere] += 1;
    }
  }
  return Object.entries(contagens).sort((a, b) => b[1] - a[1])[0][0];
}

function lerLinhasCsv(texto, delimitador) {
  const linhas = [];
  let linha = [];
  let campo = "";
  let aspas = false;
  for (let indice = 0; indice < texto.length; indice += 1) {
    const caractere = texto[indice];
    if (caractere === '"') {
      if (aspas && texto[indice + 1] === '"') {
        campo += '"';
        indice += 1;
      } else {
        aspas = !aspas;
      }
    } else if (caractere === delimitador && !aspas) {
      linha.push(campo.trim());
      campo = "";
    } else if ((caractere === "\n" || caractere === "\r") && !aspas) {
      if (caractere === "\r" && texto[indice + 1] === "\n") indice += 1;
      linha.push(campo.trim());
      if (linha.some((valor) => valor)) linhas.push(linha);
      linha = [];
      campo = "";
    } else {
      campo += caractere;
    }
  }
  linha.push(campo.trim());
  if (linha.some((valor) => valor)) linhas.push(linha);
  if (aspas) throw new Error("O CSV contém um campo entre aspas que não foi fechado.");
  return linhas;
}

function interpretarCsv(texto, nomeArquivo) {
  const primeiraLinha = texto.split(/\r?\n/).find((linha) => linha.trim());
  if (!primeiraLinha) throw new Error("O CSV está vazio.");
  const linhas = lerLinhasCsv(texto, detectarDelimitador(primeiraLinha));
  if (linhas.length < 2) throw new Error("O CSV precisa ter cabeçalho e pelo menos uma linha de dados.");

  const cabecalhos = linhas[0].map(normalizarCabecalho);
  const indiceSaldo = cabecalhos.findIndex((cabecalho) =>
    cabecalho.includes("saldo") || cabecalho.includes("balance")
  );
  if (indiceSaldo < 0) throw new Error("Não encontrei uma coluna de saldo no CSV (ex.: Saldo ou Balance).");

  const indiceInstituicao = cabecalhos.findIndex((cabecalho) =>
    ["banco", "bank", "instituicao", "institution", "bankname"].includes(cabecalho)
  );
  const indiceConta = cabecalhos.findIndex((cabecalho) =>
    ["conta", "account", "accountname", "nomeconta"].includes(cabecalho)
  );
  const indiceMoeda = cabecalhos.findIndex((cabecalho) =>
    ["moeda", "currency", "currencycode"].includes(cabecalho)
  );
  const indiceTipo = cabecalhos.findIndex((cabecalho) =>
    ["tipo", "type", "subtipo", "subtype"].includes(cabecalho)
  );
  const fallbackInstituicao = String(nomeArquivo || "Extrato importado")
    .replace(/\.[^.]+$/, "")
    .slice(0, 100);

  const contas = linhas.slice(1).map((linha, indice) => {
    const saldo = interpretarValor(linha[indiceSaldo]);
    if (saldo === null) return null;
    const moeda = indiceMoeda >= 0 ? String(linha[indiceMoeda] || "").trim().toUpperCase() : "";
    return {
      institution: String(linha[indiceInstituicao] || fallbackInstituicao).trim().slice(0, 100),
      name: String(linha[indiceConta] || `Conta ${indice + 1}`).trim().slice(0, 100),
      type: indiceTipo >= 0 ? String(linha[indiceTipo] || "").trim().slice(0, 40) : "",
      balance: saldo,
      currencyCode: /^[A-Z]{3}$/.test(moeda) ? moeda : "BRL",
      statementDate: ""
    };
  }).filter(Boolean);

  if (!contas.length) throw new Error("O CSV não contém nenhum saldo numérico válido.");
  if (contas.length > 100) throw new Error("O CSV tem mais de 100 contas; divida o extrato antes de importar.");
  return contas;
}

export function interpretarExtratoFinanceiro(texto, nomeArquivo = "") {
  if (typeof texto !== "string" || !texto.trim()) throw new Error("O arquivo está vazio.");
  if (texto.length > 5 * 1024 * 1024) throw new Error("O arquivo excede o limite de 5 MB.");
  texto = texto.replace(/^\uFEFF/, "");
  const arquivo = String(nomeArquivo).toLowerCase();
  if (arquivo.endsWith(".ofx") || /<OFX\b|OFXHEADER:/i.test(texto)) {
    return interpretarOfx(texto, arquivo.replace(/\.ofx$/, "").slice(0, 100) || "Extrato OFX");
  }
  return interpretarCsv(texto, nomeArquivo);
}
