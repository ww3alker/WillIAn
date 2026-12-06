const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

function decodificarEntidadesHtml(texto = "") {
  return String(texto)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCharCode(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : "";
    });
}

function limparTextoHtml(html = "") {
  return decodificarEntidadesHtml(String(html).replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function extrairDominio(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

const LOJAS_SHOPPING = [
  { id: "mercadolivre", nome: "Mercado Livre", dominio: "mercadolivre.com.br", busca: "site:mercadolivre.com.br" },
  { id: "amazon", nome: "Amazon Brasil", dominio: "amazon.com.br", busca: "site:amazon.com.br" },
  { id: "americanas", nome: "Americanas", dominio: "americanas.com.br", busca: "site:americanas.com.br" },
  { id: "magalu", nome: "Magazine Luiza", dominio: "magazineluiza.com.br", busca: "site:magazineluiza.com.br" }
];

function desempacotarUrlBing(link = "") {
  const bruto = decodificarEntidadesHtml(String(link || "").trim());
  if (!bruto) return "";
  try {
    const parsed = new URL(bruto);
    if (parsed.hostname.includes("bing.com") && parsed.searchParams.has("url")) {
      return parsed.searchParams.get("url") || bruto;
    }
    return bruto;
  } catch {
    return bruto;
  }
}

function extrairTagXml(bloco, tag) {
  const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const match = bloco.match(regex);
  return match ? match[1].trim() : "";
}

function parsearRssItens(xml = "", tipo = "web") {
  const itens = [];
  const matches = String(xml).matchAll(/<item>([\s\S]*?)<\/item>/gi);
  for (const match of matches) {
    const bloco = match[1];
    const titulo = limparTextoHtml(extrairTagXml(bloco, "title"));
    const urlBruta = extrairTagXml(bloco, "link");
    const url = desempacotarUrlBing(urlBruta);
    const trecho = limparTextoHtml(extrairTagXml(bloco, "description"));
    const data = limparTextoHtml(extrairTagXml(bloco, "pubDate"));
    const fonteNome = limparTextoHtml(extrairTagXml(bloco, "News:Source") || extrairTagXml(bloco, "source"));
    if (!url || !url.startsWith("http")) continue;
    itens.push({
      titulo: titulo || extrairDominio(url) || "Resultado",
      url,
      dominio: extrairDominio(url),
      trecho,
      data,
      fonteNome,
      tipo
    });
  }
  return itens;
}

async function buscarBingWeb(query, limite = 10) {
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss&setlang=pt-BR&cc=BR`;
  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(3000)
    });
    if (!resp.ok) return [];
    const xml = await resp.text();
    return parsearRssItens(xml, "web").slice(0, limite);
  } catch {
    return [];
  }
}

async function buscarBingNoticias(query, limite = 8) {
  const url = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&mkt=pt-BR`;
  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(3000)
    });
    if (!resp.ok) return [];
    const xml = await resp.text();
    return parsearRssItens(xml, "noticia").slice(0, limite);
  } catch {
    return [];
  }
}

async function buscarWikipedia(query, lang = "pt") {
  try {
    const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      query
    )}&format=json&srlimit=2`;
    const resp = await fetch(searchUrl, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(2500)
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const first = data?.query?.search?.[0];
    if (!first?.title) return null;

    const extractUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts|info&inprop=url&explaintext=true&exchars=2000&titles=${encodeURIComponent(
      first.title
    )}&format=json`;
    const respExt = await fetch(extractUrl, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(2500)
    });
    if (!respExt.ok) return null;
    const extData = await respExt.json();
    const pages = extData?.query?.pages || {};
    const page = Object.values(pages)[0];
    const texto = String(page?.extract || "").trim();
    if (!texto) return null;
    return {
      titulo: `${page.title} — Wikipedia (${lang.toUpperCase()})`,
      url: page.fullurl || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/\s+/g, "_"))}`,
      dominio: `${lang}.wikipedia.org`,
      trecho: texto.slice(0, 500),
      conteudoCompleto: texto.slice(0, 2800),
      tipo: "enciclopedia"
    };
  } catch {
    return null;
  }
}

function extrairTextoPagina(html = "") {
  let corpo = String(html);
  const articleMatch = corpo.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = corpo.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (articleMatch && articleMatch[1].length > 400) {
    corpo = articleMatch[1];
  } else if (mainMatch && mainMatch[1].length > 400) {
    corpo = mainMatch[1];
  }

  corpo = corpo
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, " ")
    .replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, " ")
    .replace(/<\/(p|div|h1|h2|h3|h4|li|tr|section|blockquote)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  return decodificarEntidadesHtml(corpo)
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function lerConteudoPagina(url) {
  try {
    const resp = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7"
      },
      redirect: "follow",
      signal: AbortSignal.timeout(2800)
    });
    if (!resp.ok) return "";
    const contentType = resp.headers.get("content-type") || "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
      return "";
    }
    const html = await resp.text();
    const texto = extrairTextoPagina(html);
    if (texto.length < 120) return "";
    return texto.slice(0, 2400);
  } catch {
    return "";
  }
}

function gerarConsultas(prompt = "") {
  const limpo = String(prompt || "")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(
      /^(pesquise na web|busque na web|procure na internet|me fale sobre|fale sobre|explique|quais são|quais as novidades d[eoa]|quais os detalhes d[eoa]|novidades d[eoa]|o que é|como funciona)\s+/gi,
      ""
    )
    .replace(/[?!.]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const base = (limpo || String(prompt || "")).slice(0, 140);
  const consultas = [base];
  const anoAtual = new Date().getFullYear();

  if (!new RegExp(`\\b(${anoAtual}|${anoAtual - 1})\\b`).test(base) && base.length < 100) {
    consultas.push(`${base} ${anoAtual}`);
  }

  return [...new Set(consultas.filter(Boolean))];
}

export function gerarConsultasShopping(prompt = "", loja = "todas") {
  const termo = String(prompt || "")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
  if (!termo) return [];

  const lojas = loja === "todas" ? LOJAS_SHOPPING : LOJAS_SHOPPING.filter((item) => item.id === loja);
  return lojas.map((item) => `${termo} comprar preço ${item.busca}`);
}

function dominioEhLojaShopping(dominio = "", loja = "todas") {
  const lojas = loja === "todas" ? LOJAS_SHOPPING : LOJAS_SHOPPING.filter((item) => item.id === loja);
  return lojas.some((item) => dominio === item.dominio || dominio.endsWith(`.${item.dominio}`));
}

async function pesquisarProdutosWeb(prompt, shopping = {}, maxPaginas = 6) {
  const loja = LOJAS_SHOPPING.some((item) => item.id === shopping.loja) ? shopping.loja : "todas";
  const consultas = gerarConsultasShopping(prompt, loja);
  const resultados = await Promise.all(consultas.map((consulta) => buscarBingWeb(consulta, 8)));
  const vistos = new Set();
  const porDominio = new Map();
  const fontes = [];

  for (const resultado of resultados.flat()) {
    if (!resultado?.url || vistos.has(resultado.url) || !dominioEhLojaShopping(resultado.dominio, loja)) continue;
    const quantidadeDominio = porDominio.get(resultado.dominio) || 0;
    if (quantidadeDominio >= 4) continue;
    vistos.add(resultado.url);
    porDominio.set(resultado.dominio, quantidadeDominio + 1);
    fontes.push(resultado);
    if (fontes.length >= 12) break;
  }

  await Promise.all(
    fontes.slice(0, maxPaginas).map(async (fonte) => {
      const conteudo = await lerConteudoPagina(fonte.url);
      if (conteudo) fonte.conteudoCompleto = conteudo;
    })
  );

  const hoje = new Date().toISOString().slice(0, 10);
  const contextoFontes = fontes.map((fonte, indice) => {
    const linhas = [
      `[${indice + 1}] ${fonte.titulo}`,
      `URL: ${fonte.url}`,
      `Loja: ${fonte.dominio}${fonte.data ? ` | Data: ${fonte.data}` : ""}`
    ];
    if (fonte.trecho) linhas.push(`Resumo do resultado: ${fonte.trecho}`);
    if (fonte.conteudoCompleto) linhas.push(`Conteúdo extraído:\n${fonte.conteudoCompleto}`);
    return linhas.join("\n");
  });

  return {
    buscasWeb: consultas,
    fontes: fontes.map(({ titulo, url, dominio, data, trecho }) => ({
      titulo,
      url,
      dominio,
      data: data || "",
      trecho: trecho || ""
    })),
    contextoWeb: [
      `Data atual do servidor: ${hoje}`,
      `Consultas de produtos executadas: ${consultas.join(" | ") || "nenhuma"}`,
      contextoFontes.length
        ? `\n=== RESULTADOS DE LOJAS CONSULTADOS (${contextoFontes.length}) ===\n\n${contextoFontes.join("\n\n---\n\n")}`
        : "\n(Nenhuma página de produto verificável foi encontrada nas lojas selecionadas.)"
    ].join("\n")
  };
}

export async function pesquisarWebProfunda(prompt, opcoes = {}) {
  const maxPaginas = Math.min(8, Math.max(3, Number(opcoes.maxPaginas) || 6));
  if (opcoes.shopping) return pesquisarProdutosWeb(prompt, opcoes.shopping, maxPaginas);

  const consultas = gerarConsultas(prompt);
  const consultaPrincipal = consultas[0] || String(prompt || "").slice(0, 140);
  const consultaSecundaria = consultas[1] || "";

  const tarefasBusca = [
    buscarBingWeb(consultaPrincipal, 10),
    buscarBingNoticias(consultaPrincipal, 8),
    buscarWikipedia(consultaPrincipal, "pt")
  ];
  if (consultaSecundaria) {
    tarefasBusca.push(buscarBingWeb(consultaSecundaria, 6));
  }

  const resultadosBrutos = await Promise.all(tarefasBusca);
  const webPrincipal = resultadosBrutos[0] || [];
  const noticias = resultadosBrutos[1] || [];
  const wikiPt = resultadosBrutos[2] || null;
  const webSecundaria = resultadosBrutos[3] || [];

  const combinados = [...webPrincipal, ...noticias, ...webSecundaria];
  const vistosUrl = new Set();
  const contagemDominio = new Map();
  const fontesSelecionadas = [];

  for (const item of combinados) {
    if (!item?.url || vistosUrl.has(item.url)) continue;
    const domCount = contagemDominio.get(item.dominio) || 0;
    if (domCount >= 2) continue;
    vistosUrl.add(item.url);
    contagemDominio.set(item.dominio, domCount + 1);
    fontesSelecionadas.push(item);
    if (fontesSelecionadas.length >= 12) break;
  }

  if (wikiPt && !vistosUrl.has(wikiPt.url)) {
    vistosUrl.add(wikiPt.url);
    fontesSelecionadas.push(wikiPt);
  }

  // Lê o conteúdo completo das principais páginas em paralelo para dar contexto profundo ao modelo
  const paginasParaLer = fontesSelecionadas
    .filter((f) => !f.conteudoCompleto)
    .slice(0, maxPaginas);

  await Promise.all(
    paginasParaLer.map(async (fonte) => {
      const conteudo = await lerConteudoPagina(fonte.url);
      if (conteudo) {
        fonte.conteudoCompleto = conteudo;
      }
    })
  );

  const hoje = new Date().toISOString().slice(0, 10);
  const blocosContexto = fontesSelecionadas.map((f, idx) => {
    const linhas = [
      `[${idx + 1}] ${f.titulo}`,
      `URL: ${f.url}`,
      `Domínio: ${f.dominio}${f.data ? ` | Data: ${f.data}` : ""}${f.fonteNome ? ` | Veículo: ${f.fonteNome}` : ""}`
    ];
    if (f.trecho) linhas.push(`Resumo: ${f.trecho}`);
    if (f.conteudoCompleto) linhas.push(`Conteúdo extraído:\n${f.conteudoCompleto}`);
    return linhas.join("\n");
  });

  const contextoWeb = [
    `Data atual do servidor: ${hoje}`,
    `Consultas executadas: ${consultas.join(" | ")}`,
    blocosContexto.length
      ? `\n=== FONTES COLETADAS NA WEB (${blocosContexto.length}) ===\n\n${blocosContexto.join("\n\n---\n\n")}`
      : "\n(Nenhuma fonte externa retornou resultados nesta tentativa.)"
  ].join("\n");

  return {
    buscasWeb: consultas,
    fontes: fontesSelecionadas.map(({ titulo, url, dominio, data, trecho }) => ({
      titulo,
      url,
      dominio,
      data: data || "",
      trecho: trecho || ""
    })),
    contextoWeb
  };
}

export function montarInstrucaoPesquisaWeb(contextoWeb = "", instrucaoBase = "") {
  const instrucaoPesquisa = [
    "Você está no modo **Pesquisa na Web Profunda** da WillIAn.",
    "Abaixo estão fontes reais coletadas agora na web (incluindo notícias recentes, resultados de busca, enciclopédia e conteúdo completo extraído das páginas).",
    "Sua tarefa é produzir a resposta mais completa, detalhada, precisa e bem organizada possível em Markdown:",
    "1. **Resumo Executivo**: comece com uma síntese clara e direta respondendo à pergunta principal.",
    "2. **Análise Aprofundada**: desenvolva seções e subseções detalhadas cobrindo contexto, detalhes técnicos, causas, impactos, cronologia e nuances encontradas nas fontes.",
    "3. **Dados, Números e Comparações**: inclua datas exatas, valores, versões, estatísticas e tabelas Markdown comparativas sempre que houver dados para comparar.",
    "4. **Citações Inline**: ao usar fatos, números ou afirmações de uma fonte, cite o número dela entre colchetes, por exemplo `[1]`, `[2]`.",
    "5. **Limitações ou Divergências**: se as fontes divergirem ou se algum dado não estiver disponível nas fontes coletadas, informe com transparência — nunca invente URLs, datas ou números.",
    "6. **Conclusão / Próximos Passos**: finalize com recomendações práticas ou síntese final.",
    "",
    contextoWeb
  ].join("\n");

  return [String(instrucaoBase || "").trim(), instrucaoPesquisa].filter(Boolean).join("\n\n");
}

export function montarInstrucaoPesquisaShopping(contextoWeb = "", instrucaoBase = "", shopping = {}) {
  const foco = {
    custo: "custo-benefício e equilíbrio entre preço, recursos e adequação ao pedido",
    menor: "menor preço explicitamente informado pelas fontes",
    melhor: "avaliação e qualidade somente quando houver evidência nas fontes"
  }[shopping.foco] || "custo-benefício e adequação ao pedido";
  const instrucaoShopping = [
    "Você está no modo Shopping da WillIAn e deve ajudar a comparar produtos com pesquisa atual na Web.",
    `Critério de comparação solicitado: ${foco}.`,
    "Use exclusivamente as páginas e trechos de lojas fornecidos abaixo. Não invente produtos, valores, descontos, frete, avaliações, disponibilidade ou links.",
    "Responda em português do Brasil. Comece com uma síntese curta e apresente uma tabela Markdown com produto/modelo, loja, preço encontrado (ou 'não informado'), pontos relevantes e citação da fonte no formato [1].",
    "Só compare características que apareçam nas fontes; explique quando os resultados forem insuficientes para uma comparação justa. Termine com uma recomendação alinhada ao pedido e uma nota breve para conferir preço, estoque, frete e condições diretamente na loja.",
    "Se nenhuma fonte de loja trouxer uma oferta verificável, informe isso com clareza e não estime preços."
  ].join("\n");

  return [String(instrucaoBase || "").trim(), instrucaoShopping, contextoWeb].filter(Boolean).join("\n\n");
}
