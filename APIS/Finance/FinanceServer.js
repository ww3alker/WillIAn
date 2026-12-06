const URL_SELIC = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/10?formato=json";
const URL_CDI_DIARIO = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados/ultimos/10?formato=json";
const DURACAO_CACHE_MS = 6 * 60 * 60 * 1000;

let cacheTaxas = null;
let cacheAtualizadoEm = 0;

function numeroSerie(item) {
  const bruto = String(item?.valor ?? "").trim();
  if (!bruto) return NaN;
  const valor = Number(bruto.replace(",", "."));
  return Number.isFinite(valor) ? valor : NaN;
}

function dataIsoBCB(data) {
  const resultado = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(data || ""));
  if (!resultado) return "";
  const [, dia, mes, ano] = resultado;
  const valor = new Date(Date.UTC(Number(ano), Number(mes) - 1, Number(dia)));
  if (
    valor.getUTCFullYear() !== Number(ano) ||
    valor.getUTCMonth() !== Number(mes) - 1 ||
    valor.getUTCDate() !== Number(dia)
  ) return "";
  return `${ano}-${mes}-${dia}`;
}

function hojeEmSaoPaulo() {
  const partes = new Intl.DateTimeFormat("en", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const valor = Object.fromEntries(partes.map((parte) => [parte.type, parte.value]));
  return `${valor.year}-${valor.month}-${valor.day}`;
}

function ultimaObservacaoValida(serie, hoje) {
  if (!Array.isArray(serie)) return null;
  return serie
    .map((item) => ({ item, data: dataIsoBCB(item?.data), valor: numeroSerie(item) }))
    .filter((registro) => registro.data && registro.data <= hoje && Number.isFinite(registro.valor))
    .sort((a, b) => b.data.localeCompare(a.data))[0] || null;
}

export function interpretarTaxasBCB(serieSelic, serieCdi, hoje = hojeEmSaoPaulo()) {
  const selicValida = ultimaObservacaoValida(serieSelic, hoje);
  const cdiValido = ultimaObservacaoValida(serieCdi, hoje);
  const itemSelic = selicValida?.item;
  const itemCdi = cdiValido?.item;
  const selicAnual = numeroSerie(itemSelic);
  const cdiDiario = numeroSerie(itemCdi);

  if (!itemSelic || !itemCdi || selicAnual < 0 || cdiDiario < 0) {
    throw new Error("O Banco Central não retornou taxas Selic e CDI válidas.");
  }

  return {
    selicAnual,
    cdiDiario,
    cdiAnual: (Math.pow(1 + cdiDiario / 100, 252) - 1) * 100,
    dataSelic: String(itemSelic.data || ""),
    dataCdi: String(itemCdi.data || ""),
    atualizadoEm: new Date().toISOString(),
    fonte: "Banco Central do Brasil · SGS 432 e SGS 12"
  };
}

export async function buscarTaxasBCB({ forcar = false, fetcher = globalThis.fetch } = {}) {
  if (!forcar && cacheTaxas && Date.now() - cacheAtualizadoEm < DURACAO_CACHE_MS) {
    return { ...cacheTaxas };
  }

  const respostas = await Promise.all([
    fetcher(URL_SELIC, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) }),
    fetcher(URL_CDI_DIARIO, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) })
  ]);
  if (respostas.some((resposta) => !resposta.ok)) {
    throw new Error("Não foi possível consultar as séries de taxas do Banco Central.");
  }

  const [serieSelic, serieCdi] = await Promise.all(respostas.map((resposta) => resposta.json()));
  const taxas = interpretarTaxasBCB(serieSelic, serieCdi);
  cacheTaxas = taxas;
  cacheAtualizadoEm = Date.now();
  return { ...taxas };
}
