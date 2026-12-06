import test from "node:test";
import assert from "node:assert/strict";
import { gerarConsultasShopping, montarInstrucaoPesquisaShopping, pesquisarWebProfunda } from "../APIS/WebSearch/WebSearchServer.js";

test("shopping limits a selected store to that retailer's product search", () => {
  const consultas = gerarConsultasShopping("Notebook 16 GB", "amazon");

  assert.equal(consultas.length, 1);
  assert.match(consultas[0], /site:amazon\.com\.br/);
  assert.doesNotMatch(consultas[0], /mercadolivre|americanas|magazineluiza/);

  const todasAsLojas = gerarConsultasShopping("Notebook 16 GB", "todas");
  assert.equal(todasAsLojas.length, 4);
  assert.ok(todasAsLojas.some((consulta) => consulta.includes("site:mercadolivre.com.br")));
  assert.ok(todasAsLojas.some((consulta) => consulta.includes("site:magazineluiza.com.br")));
});

test("shopping searches only store pages and excludes unrelated search results", async () => {
  const fetchOriginal = globalThis.fetch;
  const paginasSolicitadas = [];
  globalThis.fetch = async (url, opcoes = {}) => {
    const endereco = String(url);
    if (endereco.includes("bing.com/search")) {
      return {
        ok: true,
        text: async () => `<rss><channel>
          <item><title>Notebook em oferta</title><link>https://www.amazon.com.br/dp/ABC123</link><description>Notebook por R$ 3.299</description></item>
          <item><title>Análise de notebooks</title><link>https://exemplo.com/notebooks</link><description>Comparativo editorial</description></item>
        </channel></rss>`
      };
    }

    paginasSolicitadas.push(endereco);
    return {
      ok: true,
      headers: { get: () => "text/html; charset=utf-8" },
      text: async () =>
        `<main>${"Notebook com processador e memória. ".repeat(20)} Modelo ABC123. Preço informado R$ 3.299.</main>`
    };
  };

  try {
    const resultado = await pesquisarWebProfunda("Notebook ABC123", {
      shopping: { loja: "amazon", foco: "menor" },
      maxPaginas: 3
    });

    assert.equal(resultado.fontes.length, 1);
    assert.equal(resultado.fontes[0].dominio, "amazon.com.br");
    assert.match(resultado.contextoWeb, /R\$ 3\.299/);
    assert.equal(paginasSolicitadas.length, 1);
    assert.equal(resultado.buscasWeb.length, 1);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("shopping instructions require evidence and disclose missing prices", () => {
  const instrucao = montarInstrucaoPesquisaShopping("Fontes", "Comparar produtos", { foco: "menor" });

  assert.match(instrucao, /menor preço explicitamente informado/);
  assert.match(instrucao, /Não invente produtos, valores/);
  assert.match(instrucao, /Se nenhuma fonte de loja trouxer uma oferta verificável/);
});
