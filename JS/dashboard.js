// =========================================================================
// WillIAn — Dashboard
// Firebase (sessão) · UnoRouter (chat) · ESPN (VarzIA) · Open-Meteo (Agro)
// Gemini Live (voz) · histórico em localStorage + Firestore
// =========================================================================

import {
  buscarEscalacaoPartida,
  buscarPlacarLiga,
  coletarContextoEsportivoParaIA,
  formatarDataHoraBrasil
} from "../APIS/ESPN/espnapi.js";
import { buscarPluviometriaOpenMeteo } from "../APIS/OpenMeteo/openmeteo.js";
import { simularRendaFixa } from "../APIS/Finance/FinanceCalculator.js";
import { interpretarExtratoFinanceiro } from "../APIS/Finance/StatementParser.js";
import { iniciarVozAoVivo, vozDisponivelNoNavegador } from "../JS/gemini-live.js";

let firebase = null;
try {
  firebase = await import("../APIS/Firebase/FirebaseClient.js");
} catch (erro) {
  console.warn("[WillIAn] Firebase indisponível:", erro?.message || erro);
}

let unoRouter = null;
try {
  unoRouter = await import("../APIS/Unorouter/UnoRouter.js");
} catch (erro) {
  console.warn("[WillIAn] UnoRouter indisponível, usando rota direta:", erro?.message || erro);
}

const $ = (id) => document.getElementById(id);

const estado = {
  usuario: null,
  local: false,
  conversas: [],
  conversaAtualId: null,
  modelos: [],
  modelo: localStorage.getItem("willian_modelo") || "gpt-5.4:free",
  nivelPensamento: ["baixo", "medio", "alto"].includes(localStorage.getItem("willian_nivel_pensamento"))
    ? localStorage.getItem("willian_nivel_pensamento")
    : "medio",
  modeloImagem: localStorage.getItem("willian_modelo_imagem") || "agnes-image-2.5-flash:free",
  defaultModel: "",
  gerando: false,
  abort: null,
  view: "chat",
  liga: "bra.1",
  espnCache: {},
  eventosEspn: {},
  escalacaoCache: {},
  escalacaoAtual: null,
  anexos: [],
  anexosSeq: 0,
  canvasAberto: false,
  agro: null,
  agroFerramenta: null,
  agroRevisaoTipo: "Trator",
  status: null,
  voz: null,
  vozIniciando: false,
  appIniciado: false,
  estudioTool: "imagens",
  estudioOpcoes: {},
  estudioGerando: false,
  estudioAbort: null,
  estudioUltimo: null,
  biblioteca: [],
  bibFiltro: "tudo",
  notas: [],
  notaEditandoId: null,
  pomodoro: {
    running: false,
    remaining: 1500,
    mode: "foco",
    intervalo: null,
    endsAt: null,
    focusMinutes: 25,
    breakMinutes: 5,
    cycles: 0,
    hydrated: false
  },
  financas: { taxas: null, carregando: false, erro: "", taxasUsuario: {} },
  openFinance: { carregando: false, erro: "" }
};

const LIGAS = [
  { liga: "bra.1", nome: "Brasileirão", sigla: "BRA" },
  { liga: "conmebol.libertadores", nome: "Libertadores", sigla: "LIB" },
  { liga: "conmebol.sudamericana", nome: "Sul-Americana", sigla: "SUL" },
  { liga: "uefa.champions", nome: "Champions", sigla: "UCL" }
];

const ICONE_TEMA_ESCURO = "#i-sol";
const ICONE_TEMA_CLARO = "#i-lua";

/* ========================= Utilitários ========================= */

function escaparHtml(texto) {
  return String(texto ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

function iniciais(nome) {
  const partes = String(nome || "W").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return "W";
  return (partes[0][0] + (partes[1]?.[0] || "")).toUpperCase();
}

function idUnico() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

let temporizadorToast = null;
function toast(texto) {
  const caixa = $("toast");
  caixa.textContent = texto;
  caixa.hidden = false;
  clearTimeout(temporizadorToast);
  temporizadorToast = setTimeout(() => {
    caixa.hidden = true;
  }, 3200);
}

async function copiarTexto(texto, botao) {
  try {
    await navigator.clipboard.writeText(texto);
  } catch {
    const area = document.createElement("textarea");
    area.value = texto;
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  if (botao) {
    const original = botao.textContent;
    botao.textContent = "Copiado!";
    setTimeout(() => {
      botao.textContent = original;
    }, 1400);
  }
}

/* ========================= Tema ========================= */

const CORES_TEMA = ["vermelho", "laranja", "amarelo", "lima", "verde", "ciano", "azul", "roxo", "rosa"];

function atualizarMetaTema() {
  const cor = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", cor || "#171717");
}

function aplicarCor(cor, persistir = true) {
  const escolhida = CORES_TEMA.includes(cor) ? cor : "azul";
  document.documentElement.dataset.cor = escolhida;
  if (persistir) localStorage.setItem("willian_cor", escolhida);
  document.querySelectorAll("[data-cor-tema]").forEach((botao) => {
    botao.setAttribute("aria-checked", String(botao.dataset.corTema === escolhida));
  });
  atualizarMetaTema();
}

function aplicarTema(tema, persistir = true) {
  document.documentElement.dataset.theme = tema;
  if (persistir) localStorage.setItem("willian_tema", tema);

  const uso = $("uso-tema");
  if (uso) uso.setAttribute("href", tema === "dark" ? ICONE_TEMA_ESCURO : ICONE_TEMA_CLARO);

  const select = $("select-tema");
  if (select) select.value = tema;

  atualizarMetaTema();
}

/* ========================= Markdown ========================= */

function formatarInline(texto) {
  let s = escaparHtml(texto);
  s = s.replace(/`([^`\n]+)`/g, "<code>$1</code>");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  s = s.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
  );
  s = s.replace(
    /\[([^\]]+)\]\(#estudo-([a-z0-9-]+)\)/g,
    '<button type="button" class="study-sugestao" data-estudo="$2">$1</button>'
  );
  return s;
}

function destacarCodigo(code, lang) {
  const idioma = String(lang || "").toLowerCase();
  const aliases = {
    js: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    ts: "javascript",
    tsx: "javascript",
    jsx: "javascript",
    py: "python",
    sh: "shell",
    bash: "shell",
    xml: "html",
    svg: "html",
    yml: "yaml",
  };
  const linguagem = aliases[idioma] || idioma;
  const palavras = {
    javascript: "async await break case catch class const continue debugger default delete do else export extends false finally for from function get if import in instanceof let new null of return set static super switch this throw true try typeof undefined var void while yield",
    python: "and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield",
    json: "false null true",
    css: "important",
    sql: "all alter and as asc begin by case commit create cross delete desc distinct drop else end except exists from full group having in inner insert into is join left like limit not null offset on or order outer right rollback select set table then union update values when where with",
    shell: "case do done elif else esac fi for function if in then until while",
    yaml: "false null true",
  };
  const tipoComentario = {
    javascript: "slash",
    python: "hash",
    css: "slash",
    sql: "slash",
    shell: "hash",
    yaml: "hash",
  }[linguagem];
  const comentario = tipoComentario === "slash"
    ? String.raw`\/\*[\s\S]*?\*\/|\/\/[^\r\n]*`
    : tipoComentario === "hash"
      ? String.raw`#[^\r\n]*`
      : "";
  const padraoTag = linguagem === "html" ? String.raw`|<\/?[A-Za-z][^>\r\n]*>` : "";
  const padraoPalavras = palavras[linguagem]
    ? `|\\b(?:${palavras[linguagem].split(" ").join("|")})\\b`
    : "";
  const padrao = new RegExp(
    `${comentario ? `(${comentario})|` : ""}("(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|\`(?:\\\\.|[^\`\\\\])*\`|\\b\\d+(?:\\.\\d+)?\\b${padraoPalavras}|[A-Za-z_$][\\w$]*${padraoTag}|\\s+|.)`,
    "gs"
  );
  const tokens = [];
  let correspondencia;

  while ((correspondencia = padrao.exec(code))) {
    const texto = correspondencia[0];
    let classe = "";
    if (comentario && correspondencia[1]) {
      classe = "comment";
    } else if (linguagem === "html" && texto.startsWith("<")) {
      classe = "tag";
    } else if (/^(["'`])/.test(texto)) {
      classe = linguagem === "json" && /^\s*:/.test(code.slice(padrao.lastIndex))
        ? "property"
        : "string";
    } else if (/^\d/.test(texto)) {
      classe = "number";
    } else if (palavras[linguagem] && new RegExp(`^(?:${palavras[linguagem].split(" ").join("|")})$`, "i").test(texto)) {
      classe = "keyword";
    } else if (/^[A-Za-z_$][\w$]*$/.test(texto) && /^\s*\(/.test(code.slice(padrao.lastIndex))) {
      classe = "function";
    } else if (linguagem === "css" && /^[A-Za-z-]+$/.test(texto) && /^\s*:/.test(code.slice(padrao.lastIndex))) {
      classe = "property";
    }

    const escapado = escaparHtml(texto);
    tokens.push(classe ? `<span class="code-token-${classe}">${escapado}</span>` : escapado);
  }
  return tokens.join("");
}

function renderizarBlocoCodigo({ lang, code }) {
  const linhas = code.split(/\r?\n/);
  const conteudo = linhas
    .map(
      (linha, indice) =>
        `<span class="code-line"><span class="code-line-number" aria-hidden="true">${indice + 1}</span><span class="code-line-content">${destacarCodigo(linha, lang)}</span></span>`
    )
    .join("");
  return `<div class="code-block"><div class="code-head"><span class="code-language"><i aria-hidden="true"></i>${escaparHtml(lang || "código")}</span><button type="button" data-codigo="${encodeURIComponent(code)}">Copiar</button></div><pre><code>${conteudo}</code></pre></div>`;
}

function renderizarMarkdown(texto) {
  const codigos = [];
  const preparado = String(texto ?? "").replace(/```([\w+#.\-]*)[ \t]*\r?\n([\s\S]*?)```/g, (_, lang, code) => {
    codigos.push({ lang: lang || "", code: code.replace(/\r?\n$/, "") });
    return `\n%%CODIGO_${codigos.length - 1}%%\n`;
  });

  const linhas = preparado.split(/\r?\n/);
  const html = [];
  let lista = null;
  let paragrafo = [];

  const fecharParagrafo = () => {
    if (paragrafo.length) {
      html.push(`<p>${paragrafo.join("<br>")}</p>`);
      paragrafo = [];
    }
  };
  const fecharLista = () => {
    if (lista) {
      html.push(`</${lista}>`);
      lista = null;
    }
  };

  for (let indiceLinha = 0; indiceLinha < linhas.length; indiceLinha++) {
    const linha = linhas[indiceLinha].trim();
    const bloco = linha.match(/^%%CODIGO_(\d+)%%$/);
    if (bloco) {
      fecharParagrafo();
      fecharLista();
      html.push(renderizarBlocoCodigo(codigos[Number(bloco[1])]));
      continue;
    }
    if (!linha) {
      fecharParagrafo();
      fecharLista();
      continue;
    }

    if (linha.includes("|")) {
      const separador = (linhas[indiceLinha + 1] || "").trim();
      if (separador.includes("-") && /^\|?[\s:|-]+\|[\s:|-]*$/.test(separador)) {
        fecharParagrafo();
        fecharLista();
        const dividirCelulas = (textoLinha) =>
          textoLinha
            .trim()
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((celula) => celula.trim());
        const cabecalho = dividirCelulas(linha);
        const corpo = [];
        let cursor = indiceLinha + 2;
        while (cursor < linhas.length && linhas[cursor].trim() && linhas[cursor].trim().includes("|")) {
          corpo.push(dividirCelulas(linhas[cursor]));
          cursor += 1;
        }
        html.push(
          `<table><thead><tr>${cabecalho
            .map((celula) => `<th>${formatarInline(celula)}</th>`)
            .join("")}</tr></thead><tbody>${corpo
            .map((linhaTabela) => `<tr>${linhaTabela.map((celula) => `<td>${formatarInline(celula)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>`
        );
        indiceLinha = cursor - 1;
        continue;
      }
    }
    const titulo = linha.match(/^(#{1,3})\s+(.*)$/);
    if (titulo) {
      fecharParagrafo();
      fecharLista();
      const nivel = titulo[1].length;
      html.push(`<h${nivel}>${formatarInline(titulo[2])}</h${nivel}>`);
      continue;
    }
    const itemUl = linha.match(/^[-*•]\s+(.*)$/);
    if (itemUl) {
      fecharParagrafo();
      if (lista !== "ul") {
        fecharLista();
        html.push("<ul>");
        lista = "ul";
      }
      html.push(`<li>${formatarInline(itemUl[1])}</li>`);
      continue;
    }
    const itemOl = linha.match(/^\d+[.)]\s+(.*)$/);
    if (itemOl) {
      fecharParagrafo();
      if (lista !== "ol") {
        fecharLista();
        html.push("<ol>");
        lista = "ol";
      }
      html.push(`<li>${formatarInline(itemOl[1])}</li>`);
      continue;
    }
    const citacao = linha.match(/^>\s?(.*)$/);
    if (citacao) {
      fecharParagrafo();
      fecharLista();
      html.push(`<blockquote>${formatarInline(citacao[1])}</blockquote>`);
      continue;
    }
    if (/^-{3,}$/.test(linha)) {
      fecharParagrafo();
      fecharLista();
      html.push("<hr>");
      continue;
    }
    fecharLista();
    paragrafo.push(formatarInline(linha));
  }

  fecharParagrafo();
  fecharLista();
  return html.join("");
}

/* ========================= Conversas ========================= */

function chaveConversas() {
  return `willian_conversas_${estado.usuario?.uid || "local"}`;
}

function carregarConversas() {
  try {
    const bruto = JSON.parse(localStorage.getItem(chaveConversas()) || "[]");
    estado.conversas = Array.isArray(bruto) ? bruto : [];
  } catch {
    estado.conversas = [];
  }
}

function salvarConversas() {
  try {
    const enxutas = estado.conversas.slice(0, 50).map((c) => ({
      ...c,
      mensagens: c.mensagens.map(({ streaming, pendente, anexos, ...m }) => ({
        ...m,
        anexos: (anexos || []).map(({ dataUrl, conteudo, ...resto }) => resto)
      }))
    }));
    localStorage.setItem(chaveConversas(), JSON.stringify(enxutas));
  } catch {
    /* armazenamento cheio: ignora */
  }
}

function conversaAtual() {
  return estado.conversas.find((c) => c.id === estado.conversaAtualId) || null;
}

function criarConversa(modo) {
  const conversa = {
    id: idUnico(),
    titulo: "Nova conversa",
    modo,
    atualizadoEm: Date.now(),
    mensagens: []
  };
  estado.conversas.unshift(conversa);
  estado.conversaAtualId = conversa.id;
  salvarConversas();
  return conversa;
}

function renderHistorico() {
  const lista = $("lista-conversas");
  const vazio = $("historico-vazio");
  const ordenadas = [...estado.conversas].sort((a, b) => b.atualizadoEm - a.atualizadoEm);

  vazio.hidden = ordenadas.length > 0;
  vazio.textContent = "Nenhuma conversa salva ainda.";

  lista.innerHTML = ordenadas
    .map(
      (c) => `<li class="history-item ${c.id === estado.conversaAtualId ? "ativa" : ""}" data-id="${c.id}">
        <button type="button" class="hist-open" data-abrir="${c.id}">
          <svg class="ico"><use href="#i-chat" /></svg>
          <span>${escaparHtml(c.titulo || "Nova conversa")}</span>
        </button>
        <button type="button" class="hist-del" data-apagar="${c.id}" title="Apagar conversa" aria-label="Apagar conversa">
          <svg class="ico"><use href="#i-lixeira" /></svg>
        </button>
      </li>`
    )
    .join("");
}

function abrirConversa(id) {
  const conversa = estado.conversas.find((c) => c.id === id);
  if (!conversa) return;
  if (estado.gerando) pararGeracao();
  estado.conversaAtualId = id;
  estado.view = conversa.modo === "sports" || conversa.modo === "agro" ? conversa.modo : "chat";
  atualizarNav();
  renderFeed(true);
  atualizarVisibilidade();
  renderHistorico();
  fecharSidebarMobile();
}

function apagarConversa(id) {
  const conversa = estado.conversas.find((c) => c.id === id);
  if (!conversa) return;
  if (!window.confirm(`Apagar a conversa "${conversa.titulo}"?`)) return;
  estado.conversas = estado.conversas.filter((c) => c.id !== id);
  if (estado.conversaAtualId === id) {
    estado.conversaAtualId = null;
    $("feed-inner").innerHTML = "";
  }
  salvarConversas();
  renderHistorico();
  atualizarVisibilidade();
}

function novaConversa() {
  estado.conversaAtualId = null;
  mudarView("chat");
  $("input-prompt").value = "";
  ajustarAlturaInput();
  atualizarBotaoEnviar();
  $("input-prompt").focus();
}

/* ========================= Feed ========================= */

function faviconUrl(dominio) {
  if (!dominio) return "";
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(dominio)}&sz=64`;
}

const FRASES_PESQUISA_WEB = [
  "Entendendo sua pergunta",
  "Buscando fontes confiáveis",
  "Lendo páginas relevantes",
  "Comparando informações",
  "Conferindo datas e detalhes",
  "Preparando a síntese e as fontes"
];
let intervaloPesquisaWeb = null;

function pararAnimacaoPesquisaWeb() {
  if (intervaloPesquisaWeb) clearInterval(intervaloPesquisaWeb);
  intervaloPesquisaWeb = null;
}

function iniciarAnimacaoPesquisaWeb(mensagem, indice) {
  pararAnimacaoPesquisaWeb();
  mensagem.frasePesquisaWeb = FRASES_PESQUISA_WEB[0];

  intervaloPesquisaWeb = setInterval(() => {
    if (!mensagem.pendente || !mensagem.webSearch) {
      pararAnimacaoPesquisaWeb();
      return;
    }

    const indiceAtual = FRASES_PESQUISA_WEB.indexOf(mensagem.frasePesquisaWeb);
    mensagem.frasePesquisaWeb =
      FRASES_PESQUISA_WEB[(indiceAtual + 1) % FRASES_PESQUISA_WEB.length];
    const texto = document.querySelector(
      `#feed-inner .msg-ai[data-idx="${indice}"] .web-searching-text`
    );
    if (!texto) return;
    texto.classList.remove("web-searching-text-atualizando");
    void texto.offsetWidth;
    texto.textContent = mensagem.frasePesquisaWeb;
    texto.classList.add("web-searching-text-atualizando");
  }, 2400);
}

function renderizarPilulaPesquisando(mensagem) {
  const fontes = Array.isArray(mensagem.fontes) ? mensagem.fontes.filter((f) => f && f.dominio) : [];
  const icones = fontes.length
    ? fontes
        .slice(0, 4)
        .map(
          (f, i) =>
            `<span class="web-pill-ico" style="--idx:${i}"><img src="${escaparHtml(
              faviconUrl(f.dominio)
            )}" alt="" loading="lazy" /></span>`
        )
        .join("")
    : `<span class="web-pill-ico web-pill-placeholder" style="--idx:0"></span>
       <span class="web-pill-ico web-pill-placeholder" style="--idx:1"></span>
       <span class="web-pill-ico web-pill-placeholder" style="--idx:2"></span>`;

  return `<div class="web-searching-pill" role="status" aria-live="polite" aria-atomic="true">
    <span class="web-searching-inner">
      <span class="web-searching-spinner" aria-hidden="true"></span>
      <span class="web-searching-text">${escaparHtml(mensagem.frasePesquisaWeb || FRASES_PESQUISA_WEB[0])}</span>
      <span class="web-searching-icons">${icones}</span>
    </span>
  </div>`;
}

function aplicarCitacoesInline(html, fontes) {
  if (!html || !Array.isArray(fontes) || !fontes.length) return html;
  const partes = String(html).split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>|<[^>]+>)/gi);
  return partes
    .map((parte, idx) => {
      if (idx % 2 === 1) return parte;
      return parte.replace(/\[(\d{1,2})\]/g, (match, numStr) => {
        const fonte = fontes[Number(numStr) - 1];
        if (!fonte || !fonte.url) return match;
        const nome = (fonte.dominio || "Fonte").replace(/\.(com|org|net|br|io|dev|gov).*$/i, "");
        const fav = faviconUrl(fonte.dominio);
        return `<a class="inline-source-pill" href="${escaparHtml(fonte.url)}" target="_blank" rel="noopener noreferrer" title="${escaparHtml(fonte.titulo || fonte.url)}">${
          fav ? `<img src="${escaparHtml(fav)}" alt="" loading="lazy" />` : ""
        }<span>${escaparHtml(nome || fonte.dominio)}</span></a>`;
      });
    })
    .join("");
}

function renderizarCorpoMensagem(mensagem) {
  if (mensagem.pendente) {
    if (mensagem.webSearch) return renderizarPilulaPesquisando(mensagem);
    return `<p class="pendente">${escaparHtml(mensagem.pendente)}</p>`;
  }
  const html = renderizarMarkdown(mensagem.text || "");
  return aplicarCitacoesInline(html, mensagem.fontes);
}

function renderizarResultadosWeb(mensagem, opcoes = {}) {
  const buscasWeb = Array.isArray(mensagem.buscasWeb) ? mensagem.buscasWeb.filter(Boolean) : [];
  const fontes = Array.isArray(mensagem.fontes) ? mensagem.fontes.filter((f) => f && f.url) : [];
  if (mensagem.streaming || (!buscasWeb.length && !fontes.length)) return "";

  return `<div class="web-grounding${opcoes.shopping ? " studio-shopping-grounding" : ""}">
    ${
      fontes.length
        ? `<div class="web-results-header">${opcoes.shopping ? "Lojas e páginas de produtos encontradas:" : "Fontes consultadas na pesquisa profunda:"}</div>
           <div class="web-cards-row">${fontes
             .slice(0, 8)
             .map((f) => {
               const fav = faviconUrl(f.dominio);
               const titulo = f.titulo || f.dominio || "Fonte da Web";
               const trecho = f.trecho || f.url;
               const urlCurta = f.url.replace(/^https?:\/\//i, "").slice(0, 44);
               return `<a class="web-card" href="${escaparHtml(f.url)}" target="_blank" rel="noopener noreferrer" title="${escaparHtml(f.url)}">
                 <div class="web-card-title">${escaparHtml(titulo)}</div>
                 <div class="web-card-snippet">${escaparHtml(trecho)}</div>
                 <div class="web-card-footer">
                   ${fav ? `<img class="web-card-fav" src="${escaparHtml(fav)}" alt="" loading="lazy" />` : ""}
                   <span class="web-card-domain">${escaparHtml(f.dominio || "web")}</span>
                   <span class="web-card-sep">·</span>
                   <span class="web-card-url">${escaparHtml(urlCurta)}</span>
                 </div>
               </a>`;
             })
             .join("")}</div>`
        : ""
    }
    ${
      buscasWeb.length
        ? `<div class="web-queries">
            <span class="web-grounding-label">${opcoes.shopping ? "Buscas realizadas" : "Consultas na web"}</span>
            <div class="web-query-list">${buscasWeb
              .map((q) => `<span class="web-query-chip">${escaparHtml(q)}</span>`)
              .join("")}</div>
          </div>`
        : ""
    }
  </div>`;
}

function mensagemHtml(mensagem, indice) {
  const anexos = (mensagem.anexos || [])
    .map((anexo) => {
      const rotulo = anexo.tipo === "imagem" ? "Imagem" : anexo.tipo === "codigo" ? "Código" : "Arquivo";
      return `<span class="msg-anexo">${rotulo} · ${escaparHtml(anexo.nome)}</span>`;
    })
    .join("");

  if (mensagem.role === "user") {
    return `<div class="msg msg-user" data-idx="${indice}"><div class="bubble">${escaparHtml(mensagem.text)}${
      anexos ? `<div class="msg-anexos">${anexos}</div>` : ""
    }</div></div>`;
  }

  const modeloNome =
    mensagem.modelo ||
    estado.modelos.find((m) => m.id === estado.modelo)?.nome ||
    "";
  const metaTags = [modeloNome, mensagem.provedor, mensagem.webSearch ? "Pesquisa Web" : ""]
    .filter(Boolean)
    .map((t) => `<span>${escaparHtml(t)}</span>`)
    .join("");

  const corpo = renderizarCorpoMensagem(mensagem);
  const blocoWeb = renderizarResultadosWeb(mensagem);
  const fontes = Array.isArray(mensagem.fontes) ? mensagem.fontes.filter((f) => f && f.url) : [];
  const stackFontes =
    !mensagem.streaming && fontes.length
      ? `<span class="web-sources-stack" title="${fontes.length} fontes consultadas">
          ${fontes
            .slice(0, 3)
            .map(
              (f) =>
                `<img class="web-stack-fav" src="${escaparHtml(faviconUrl(f.dominio))}" alt="${escaparHtml(
                  f.dominio || ""
                )}" loading="lazy" />`
            )
            .join("")}
          ${fontes.length > 3 ? `<span class="web-stack-more">+${fontes.length - 3}</span>` : ""}
        </span>`
      : "";

  const acoes =
    !mensagem.streaming && mensagem.text
      ? `<div class="msg-actions">
          <button type="button" class="msg-action" data-copiar="${indice}">Copiar</button>
          <button type="button" class="msg-action" data-canvas="${indice}">Abrir no canvas</button>
          ${stackFontes}
        </div>`
      : "";

  return `<div class="msg msg-ai ${mensagem.erro ? "msg-error" : ""}" data-idx="${indice}">
    <div class="ai-avatar"><img src="/ASSETS/WILLIAN-logo.png" alt="" /></div>
    <div class="msg-body">
      <div class="msg-meta"><strong>WillIAn</strong>${metaTags}</div>
      <div class="md ${mensagem.streaming ? "streaming" : ""}">${corpo}</div>
      ${blocoWeb}
      ${acoes}
    </div>
  </div>`;
}

function renderFeed(forcarScroll = false) {
  const conversa = conversaAtual();
  const inner = $("feed-inner");
  if (!conversa || !conversa.mensagens.length) {
    inner.innerHTML = "";
    return;
  }
  inner.innerHTML = conversa.mensagens.map((m, i) => mensagemHtml(m, i)).join("");
  if (forcarScroll) rolarParaFim(true);
  else rolarParaFim();
}

function rolarParaFim(forcar = false) {
  const area = $("content");
  const perto = area.scrollHeight - area.scrollTop - area.clientHeight < 180;
  if (forcar || perto) area.scrollTop = area.scrollHeight;
}

let ultimoFrameBolha = 0;
function atualizarBolhaStreaming(indice) {
  const conversa = conversaAtual();
  const mensagem = conversa?.mensagens[indice];
  if (!mensagem) return;
  const agora = performance.now();
  if (agora - ultimoFrameBolha < 70) return;
  ultimoFrameBolha = agora;

  const alvo = document.querySelector(`#feed-inner .msg-ai[data-idx="${indice}"] .md`);
  if (!alvo) return;
  alvo.classList.toggle("streaming", Boolean(mensagem.streaming));
  alvo.innerHTML = renderizarCorpoMensagem(mensagem);
  rolarParaFim();
}

/* ========================= Chat ========================= */

function sessaoPersistivel() {
  return !estado.local && Boolean(estado.usuario?.uid) && Boolean(firebase);
}

function persistirMensagem(conversa, papel, texto) {
  if (!sessaoPersistivel() || !texto) return;
  firebase
    .salvarMensagemFirestore(estado.usuario.uid, conversa.id, conversa.titulo, papel, texto)
    .catch(() => {});
}

function resumoAgro() {
  const a = estado.agro;
  if (!a) return "";
  const solo =
    a.umidadeSoloSuperficial === null || a.umidadeSoloSuperficial === undefined
      ? "não informada"
      : `${(a.umidadeSoloSuperficial * 100).toFixed(0)}%`;
  return [
    `Local: ${a.localizacao?.nome || "—"} (Open-Meteo)`,
    `Chuva hoje: ${a.chuvaHojeMm} mm | ontem: ${a.chuvaOntemMm} mm`,
    `Acumulado 7 dias: ${a.acumuladoUltimos7DiasMm} mm | previsão 7 dias: ${a.previsaoProximos7DiasMm} mm`,
    `Umidade do solo (0–1 cm): ${solo}`
  ].join("\n");
}

function formatarTamanho(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extensaoTexto(nome) {
  return /\.(txt|md|markdown|js|mjs|cjs|ts|tsx|jsx|json|css|scss|html?|csv|tsv|py|java|c|cpp|h|cs|go|rs|php|rb|sql|yml|yaml|xml|sh|env|ini|toml)$/i.test(
    String(nome || "")
  );
}

function linguagemPorArquivo(nome) {
  const extensao = String(nome || "").match(/\.([^.]+)$/)?.[1]?.toLowerCase();
  const linguagens = {
    js: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    ts: "typescript",
    tsx: "tsx",
    jsx: "jsx",
    json: "json",
    css: "css",
    scss: "scss",
    html: "html",
    htm: "html",
    py: "python",
    java: "java",
    c: "c",
    cpp: "cpp",
    h: "c",
    cs: "csharp",
    go: "go",
    rs: "rust",
    php: "php",
    rb: "ruby",
    sql: "sql"
  };
  return linguagens[extensao] || "";
}

function lerArquivoComoAnexo(arquivo) {
  return new Promise((resolve, reject) => {
    const ehImagem = /^image\//i.test(arquivo.type || "");
    const leitor = new FileReader();

    if (ehImagem) {
      if (arquivo.size > 2 * 1024 * 1024) {
        reject(new Error(`${arquivo.name}: imagem acima de 2 MB.`));
        return;
      }
      leitor.onload = () =>
        resolve({
          nome: arquivo.name,
          tipo: "imagem",
          mime: arquivo.type,
          dataUrl: String(leitor.result),
          tamanho: arquivo.size
        });
    } else if (/^text\//i.test(arquivo.type || "") || extensaoTexto(arquivo.name)) {
      if (arquivo.size > 1024 * 1024) {
        reject(new Error(`${arquivo.name}: arquivo de texto acima de 1 MB.`));
        return;
      }
      const linguagem = linguagemPorArquivo(arquivo.name);
      leitor.onload = () =>
        resolve({
          nome: arquivo.name,
          tipo: linguagem ? "codigo" : "texto",
          mime: arquivo.type || "text/plain",
          conteudo: String(leitor.result).slice(0, 30000),
          lang: linguagem,
          tamanho: arquivo.size
        });
    } else {
      reject(new Error(`${arquivo.name}: formato não suportado.`));
      return;
    }

    leitor.onerror = () => reject(new Error(`${arquivo.name}: falha ao ler o arquivo.`));
    if (ehImagem) leitor.readAsDataURL(arquivo);
    else leitor.readAsText(arquivo);
  });
}

function adicionarAnexo(anexo) {
  if (estado.anexos.length >= 6) {
    toast("Limite de 6 anexos por mensagem.");
    return;
  }
  if (anexo.tipo === "imagem") {
    const totalBytes =
      estado.anexos.reduce((soma, item) => soma + (item.dataUrl?.length || 0), 0) +
      (anexo.dataUrl?.length || 0);
    if (totalBytes > 3600000) {
      toast("As imagens somam mais de 3,5 MB. Envie menos fotos por mensagem.");
      return;
    }
  } else {
    const totalTexto =
      estado.anexos.reduce((soma, item) => soma + (item.conteudo?.length || 0), 0) +
      (anexo.conteudo?.length || 0);
    if (totalTexto > 60000) {
      toast("Os textos somam mais de 60 mil caracteres. Reduza os anexos.");
      return;
    }
  }
  estado.anexosSeq += 1;
  estado.anexos.push({ id: estado.anexosSeq, ...anexo });
  renderAnexos();
  atualizarBotaoEnviar();
  atualizarStudioEnviar();
}

function renderAnexos() {
  const conteudo = estado.anexos
    .map(
      (anexo) => `<span class="anexo-chip" data-anexo="${anexo.id}" title="${escaparHtml(anexo.nome)}">
        ${anexo.tipo === "imagem" && anexo.dataUrl ? `<img src="${escaparHtml(anexo.dataUrl)}" alt="" />` : ""}
        <span class="nome">${escaparHtml(anexo.tipo === "codigo" ? `código · ${anexo.nome}` : anexo.nome)}</span>
        <span>${escaparHtml(formatarTamanho(anexo.tamanho))}</span>
        <button type="button" data-remover-anexo="${anexo.id}" aria-label="Remover ${escaparHtml(anexo.nome)}">×</button>
      </span>`
    )
    .join("");
  for (const id of ["anexos", "studio-anexos"]) {
    const caixa = $(id);
    if (!caixa) continue;
    caixa.hidden = estado.anexos.length === 0;
    caixa.innerHTML = conteudo;
  }
}

function limparAnexos() {
  estado.anexos = [];
  renderAnexos();
  atualizarBotaoEnviar();
  atualizarStudioEnviar();
}

function montarPromptComAnexos(texto, anexos = estado.anexos) {
  const blocos = anexos
    .filter((anexo) => anexo.tipo !== "imagem" && typeof anexo.conteudo === "string" && anexo.conteudo.trim())
    .map((anexo) => {
      const rotulo = anexo.tipo === "codigo" ? "Código" : "Arquivo";
      return `\n\n[${rotulo}: ${anexo.nome}]\n\`\`\`${anexo.lang || ""}\n${anexo.conteudo}\n\`\`\``;
    })
    .join("");
  return `${texto}${blocos}`.trim();
}

async function processarArquivos(listaArquivos) {
  const arquivos = Array.from(listaArquivos || []);
  for (const arquivo of arquivos) {
    try {
      const anexo = await lerArquivoComoAnexo(arquivo);
      adicionarAnexo(anexo);
    } catch (erro) {
      toast(erro?.message || "Não foi possível anexar o arquivo.");
    }
  }
}

/* ========================= Canvas ========================= */

function atualizarPreviewCanvas() {
  const texto = $("canvas-editor").value;
  $("canvas-preview").innerHTML =
    renderizarMarkdown(texto) || '<p class="empty-note">A pré-visualização do markdown aparece aqui.</p>';
}

function abrirCanvas(textoInicial = "") {
  $("canvas-editor").value = textoInicial;
  atualizarPreviewCanvas();
  $("canvas-panel").hidden = false;
  estado.canvasAberto = true;
  atualizarVisibilidade();
  $("canvas-editor").focus();
}

function fecharCanvas() {
  $("canvas-panel").hidden = true;
  estado.canvasAberto = false;
  atualizarVisibilidade();
}

function usarCanvasNoChat() {
  const texto = $("canvas-editor").value.trim();
  fecharCanvas();
  if (!texto) return;
  $("input-prompt").value = texto;
  ajustarAlturaInput();
  atualizarBotaoEnviar();
  $("input-prompt").focus();
}

function abrirCriadorCodigo() {
  estado.estudioTool = "codigo";
  mudarView("estudio");
  $("studio-input").focus();
}

async function montarInstrucaoSistema(pergunta) {
  const base = [
    "Você é o WillIAn, assistente de IA da W3Labs.",
    "Responda em português do Brasil, de forma clara e objetiva.",
    "Responda SEMPRE em Markdown bem formatado: títulos curtos, listas, tabelas quando fizer sentido e blocos de código com linguagem.",
    "Nunca invente dados atuais. Se faltar informação, diga o que sabe e o que não sabe.",
    `Data e hora atuais: ${new Date().toLocaleString("pt-BR")}.`
  ].join(" ");

  if (estado.view === "sports") {
    let contexto = "";
    try {
      const dados = await coletarContextoEsportivoParaIA({ pergunta });
      contexto = dados?.textoContexto || "";
    } catch {
      contexto = "";
    }
    return [
      base,
      "Você atua como VarzIA, analista esportivo da WillIAn.",
      "Priorize os dados reais da ESPN Brasil fornecidos abaixo (placares, horários de Brasília, tabela e notícias).",
      "Cite a fonte como ESPN Brasil quando usar esses dados. Se o contexto vier vazio, avise que o feed não respondeu.",
      "Quando falar de escalação, use uma tabela Markdown com Posição, Número e Jogador e descreva a formação linha por linha, como um quadro tático de TV.",
      contexto ? `\n--- CONTEXTO ESPN ---\n${contexto}\n--- FIM ---` : "\n(Contexto ESPN indisponível nesta consulta.)"
    ].join("\n");
  }

  if (estado.view === "agro") {
    const resumo = resumoAgro();
    return [
      base,
      "Você atua como assistente agronômico: interprete chuva, evapotranspiração e umidade do solo.",
      "Seja prático e sugira janelas de plantio, colheita, pulverização e irrigação com base nos números.",
      "Responda com uma tabela Markdown curta (manejo, janela recomendada e motivo) seguida de recomendações objetivas.",
      resumo ? `\n--- DADOS OPEN-METEO ---\n${resumo}\n--- FIM ---` : ""
    ].join("\n");
  }

  return base;
}

async function enviarChatLegado(prompt, historico, onChunk, signal, opcoes = {}) {
  const resposta = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      prompt,
      model: estado.modelo,
      history: historico,
      systemInstruction: opcoes?.systemInstruction || "",
      webSearch: Boolean(opcoes?.webSearch),
      shopping: opcoes?.shopping || null,
      stream: true
    })
  });
  if (!resposta.ok || !resposta.body) {
    const detalhe = await resposta.json().catch(() => ({}));
    throw new Error(detalhe.erro || `Falha na requisição (HTTP ${resposta.status}).`);
  }

  const leitor = resposta.body.getReader();
  const decodificador = new TextDecoder("utf-8");
  let buffer = "";
  let texto = "";
  let modelo = estado.modelo;
  let provedor = "UnoRouter";
  let fontes = [];
  let buscasWeb = [];

  while (true) {
    const { done, value } = await leitor.read();
    if (done) break;
    buffer += decodificador.decode(value, { stream: true });
    const linhas = buffer.split("\n");
    buffer = linhas.pop() || "";
    for (const linha of linhas) {
      const limpa = linha.trim();
      if (!limpa.startsWith("data:")) continue;
      const payload = limpa.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      let evento;
      try {
        evento = JSON.parse(payload);
      } catch {
        continue;
      }
      if (evento.error) throw new Error(evento.error);
      if (evento.modelo) modelo = evento.modelo;
      if (evento.provedor) provedor = evento.provedor;
      if (Array.isArray(evento.fontes)) fontes = evento.fontes;
      if (Array.isArray(evento.buscasWeb)) buscasWeb = evento.buscasWeb;
      if (evento.delta) {
        texto += evento.delta;
        onChunk(evento.delta, texto, { modelo, provedor });
      }
    }
  }
  return { texto, modelo, provedor, fontes, buscasWeb };
}

async function enviarChatComImagens(prompt, historico, anexos, onChunk, opcoes) {
  const resposta = await fetch("/api/gemini/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opcoes.signal,
    body: JSON.stringify({
      prompt,
      history: historico,
      attachments: anexos,
      systemInstruction: opcoes.systemInstruction,
      reasoningLevel: opcoes.reasoningLevel,
      shopping: opcoes.shopping || null,
      webSearch: Boolean(opcoes.webSearch || estado.webSearch)
    })
  });
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(dados.erro || `Falha na requisição (HTTP ${resposta.status}).`);
  const texto = dados.resposta || "";
  onChunk(texto, texto);
  return {
    texto,
    modelo: dados.modelo,
    provedor: dados.provedor || "Gemini",
    fontes: Array.isArray(dados.fontes) ? dados.fontes : [],
    buscasWeb: Array.isArray(dados.buscasWeb) ? dados.buscasWeb : []
  };
}

async function enviarMensagem(textoForcado) {
  if (estado.gerando) return;
  const texto = (textoForcado ?? $("input-prompt").value).trim();
  if (!texto && estado.anexos.length === 0) return;

  const anexosMensagem = estado.anexos.map(({ id, ...anexo }) => anexo);
  const promptEnviado = montarPromptComAnexos(texto) || "Analise os anexos enviados.";
  const modo = estado.view === "sports" ? "sports" : estado.view === "agro" ? "agro" : "chat";
  const conversa = conversaAtual() || criarConversa(modo);
  const historico = conversa.mensagens
    .filter((m) => m.text && !m.erro && !m.streaming)
    .map((m) => ({ papel: m.role === "user" ? "user" : "model", texto: m.text }));

  const usarWebSearch = Boolean(estado.webSearch || estado.estudioChatModo === "shopping");
  conversa.mensagens.push({ role: "user", text: texto, anexos: anexosMensagem });
  const bolha = {
    role: "assistant",
    text: "",
    streaming: true,
    webSearch: usarWebSearch,
    pendente:
      estado.view === "sports"
        ? "Consultando a ESPN Brasil…"
        : usarWebSearch
          ? "Pesquisando na web e analisando fontes…"
          : ""
  };
  conversa.mensagens.push(bolha);
  const indiceBolha = conversa.mensagens.length - 1;

  conversa.atualizadoEm = Date.now();
  if (conversa.mensagens.length <= 2) {
    conversa.titulo =
      texto.replace(/\s+/g, " ").slice(0, 62) ||
      `Anexos · ${anexosMensagem.map((a) => a.nome).join(", ")}`.slice(0, 62);
  }

  $("input-prompt").value = "";
  ajustarAlturaInput();
  limparAnexos();
  estado.gerando = true;
  estado.abort = new AbortController();
  atualizarBotaoEnviar();

  salvarConversas();
  renderHistorico();
  renderFeed(true);
  if (usarWebSearch) iniciarAnimacaoPesquisaWeb(bolha, indiceBolha);
  atualizarVisibilidade();
  persistirMensagem(
    conversa,
    "user",
    texto || `Anexos: ${anexosMensagem.map((a) => a.nome).join(", ")}`
  );

  try {
    const systemInstruction = await montarInstrucaoSistema(texto || "análise dos anexos");
    if (!usarWebSearch) {
      bolha.pendente = "";
      atualizarBolhaStreaming(indiceBolha);
    }

    const onChunk = (delta, completo, meta) => {
      if (meta?.fontes?.length) bolha.fontes = meta.fontes;
      if (meta?.buscasWeb?.length) bolha.buscasWeb = meta.buscasWeb;
      const proximoTexto = completo || bolha.text + delta;
      if (proximoTexto) {
        bolha.pendente = "";
        bolha.text = proximoTexto;
        pararAnimacaoPesquisaWeb();
      }
      ultimoFrameBolha = 0;
      atualizarBolhaStreaming(indiceBolha);
    };
    const opcoes = {
      systemInstruction,
      signal: estado.abort.signal,
      reasoningLevel: { baixo: "Baixo", medio: "Médio", alto: "Alto" }[estado.nivelPensamento],
      pensamentoProfundo: { ativo: true, nivel: estado.nivelPensamento },
      webSearch: usarWebSearch,
      shopping:
        estado.estudioChatModo === "shopping"
          ? {
              loja: estado.estudioOpcoes.loja || "todas",
              foco: estado.estudioOpcoes.ordenar || "custo"
            }
          : null,
      attachments: anexosMensagem
        .filter((anexo) => anexo.tipo === "imagem" && anexo.dataUrl)
        .map((anexo) => ({ nome: anexo.nome, tipo: "imagem", mime: anexo.mime, dataUrl: anexo.dataUrl }))
    };

    if (estado.estudioChatModo) {
      opcoes.systemInstruction = instrucaoEstudio(estado.estudioChatModo);
    }

    const resultado = opcoes.attachments.length
      ? await enviarChatComImagens(promptEnviado, historico, opcoes.attachments, onChunk, opcoes)
      : unoRouter
        ? await unoRouter.enviarChatUnoRouterStream(promptEnviado, estado.modelo, historico, onChunk, opcoes)
        : await enviarChatLegado(promptEnviado, historico, onChunk, estado.abort.signal, opcoes);

    bolha.text = resultado?.texto || bolha.text || "Sem resposta textual retornada.";
    bolha.modelo = resultado?.modelo || estado.modelo;
    bolha.provedor = resultado?.provedor || "";
    bolha.fontes = resultado?.fontes || [];
    bolha.buscasWeb = resultado?.buscasWeb || [];
    bolha.streaming = false;
  } catch (erro) {
    bolha.streaming = false;
    bolha.pendente = "";
    if (erro?.name === "AbortError") {
      bolha.text = bolha.text || "Geração interrompida.";
    } else {
      bolha.erro = true;
      bolha.text = `Não foi possível gerar a resposta. ${erro?.message || "Tente novamente."}`;
    }
  } finally {
    pararAnimacaoPesquisaWeb();
    delete bolha.frasePesquisaWeb;
    estado.gerando = false;
    estado.abort = null;
    conversa.atualizadoEm = Date.now();
    salvarConversas();
    renderFeed();
    renderHistorico();
    atualizarBotaoEnviar();
    if (!bolha.erro && bolha.text) persistirMensagem(conversa, "model", bolha.text);
  }
}

function pararGeracao() {
  estado.abort?.abort();
}

function ajustarAlturaInput() {
  const area = $("input-prompt");
  area.style.height = "auto";
  area.style.height = `${Math.min(area.scrollHeight, 190)}px`;
}

function atualizarBotaoEnviar() {
  const vazio = !$("input-prompt").value.trim() && estado.anexos.length === 0;
  $("btn-enviar").disabled = vazio || estado.gerando;
  $("btn-parar").hidden = !estado.gerando;
}

/* ========================= Modelos ========================= */

function nomeModelo(id) {
  return estado.modelos.find((m) => m.id === id)?.nome || id;
}

function logoModelo(id) {
  const modelo = String(id || "").toLowerCase();
  if (modelo === "auto") return "/ASSETS/logos/unorouter.svg";
  if (modelo.includes("gemma")) return "/ASSETS/logos/google-g.svg";
  if (modelo.includes("gpt") || /(^|[-/])o[134](?:[-.]|$)/.test(modelo)) return "/ASSETS/logos/openai.svg";
  if (modelo.includes("gemini") || modelo.includes("google")) return "/ASSETS/logos/google-g.svg";
  if (modelo.includes("deepseek")) return "/ASSETS/logos/deepseek.svg";
  if (modelo.includes("claude") || modelo.includes("anthropic")) return "/ASSETS/logos/anthropic.svg";
  if (modelo.includes("llama") || modelo.includes("meta")) return "/ASSETS/logos/meta.svg";
  if (modelo.includes("grok") || modelo.includes("xai")) return "/ASSETS/logos/x.svg";
  if (modelo.includes("qwen")) return "/ASSETS/logos/qwen.svg";
  if (modelo.includes("mistral")) return "/ASSETS/logos/mistral.svg";
  if (modelo.includes("nvidia") || modelo.includes("nemotron")) return "/ASSETS/logos/nvidia.svg";
  if (modelo.includes("perplexity")) return "/ASSETS/logos/perplexity.svg";
  return "/ASSETS/logos/unorouter.svg";
}

const MODELOS_IMAGEM_FALLBACK = [
  { id: "agnes-image-2.5-flash:free", nome: "Agnes 2.5 Flash", descricao: "Rápido · grátis" },
  { id: "agnes-image-2.1-flash:free", nome: "Agnes 2.1 Flash", descricao: "Rápido · grátis" },
  { id: "agnes-image-2.0-flash:free", nome: "Agnes 2.0 Flash", descricao: "Rápido · grátis" }
];

function modelosImagem() {
  const catalogo = unoRouter?.MODELOS_IMAGEM_GRATUITOS_UNOROUTER;
  const gratuitos = catalogo
    ? Object.entries(catalogo).flatMap(([chave, modelos]) =>
        modelos.map((m) => ({
          ...m,
          grupo: chave === "agnes" ? "UnoRouter • Agnes" : "UnoRouter • AI Horde"
        }))
      )
    : MODELOS_IMAGEM_FALLBACK;
  return [
    ...gratuitos,
    {
      id: "gemini-2.5-flash-image",
      nome: "Nano Banana",
      descricao: "Edição com referência · pode gerar cobrança",
      grupo: "Google Gemini • Pago opcional",
      custo: "US$ 0,039/imagem"
    }
  ];
}

function nomeModeloImagem(id) {
  return modelosImagem().find((m) => m.id === id)?.nome || id;
}

function menuModelosImagemHtml() {
  const grupos = new Map();
  for (const modelo of modelosImagem()) {
    const grupo = modelo.grupo || "Imagens grátis";
    if (!grupos.has(grupo)) grupos.set(grupo, []);
    grupos.get(grupo).push(modelo);
  }

  let html = "";
  for (const [grupo, modelos] of grupos) {
    html += `<div class="model-group">${escaparHtml(grupo)}</div>`;
    html += modelos
      .map(
        (m) => `<button type="button" class="model-option ${m.id === estado.modeloImagem ? "selected" : ""}" data-modelo="${escaparHtml(m.id)}" data-tipo-modelo="imagem">
          <span class="mo-info">
            <span class="mo-name">${escaparHtml(m.nome)}</span>
            <span class="mo-desc">${escaparHtml(m.descricao || "")}</span>
          </span>
          <span class="mo-ctx">${escaparHtml(m.custo || "grátis")}</span>
        </button>`
      )
      .join("");
  }

  return html || `<div class="model-group">Nenhum modelo de imagem disponível</div>`;
}

function menuModelosHtml() {
  return estado.modelos
    .map(
      (modelo) => `<button type="button" class="model-option ${modelo.id === estado.modelo ? "selected" : ""}" data-model="${escaparHtml(modelo.id)}" data-modelo="${escaparHtml(modelo.id)}" data-label="${escaparHtml(modelo.nome)}">
          <span class="mo-info">
            <span class="mo-name">${escaparHtml(modelo.nome)}</span>
            <span class="mo-desc">${escaparHtml(modelo.descricao || modelo.provedor || "")}</span>
          </span>
          <span class="mo-ctx">${escaparHtml(modelo.contexto || "")}</span>
        </button>`
    )
    .join("") || `<div class="model-group">Nenhum modelo disponível</div>`;
}

function renderMenuModelos() {
  const menu = $("menu-modelos");
  menu.innerHTML = menuModelosHtml();
  $("modelo-atual").textContent = nomeModelo(estado.modelo);
  $("modelo-atual-logo").src = logoModelo(estado.modelo);
  renderStudioModelos();

  const select = $("select-modelo-settings");
  if (select) {
    select.innerHTML = estado.modelos
      .map(
        (m) =>
          `<option value="${escaparHtml(m.id)}" ${m.id === estado.modelo ? "selected" : ""}>${escaparHtml(m.nome)}</option>`
      )
      .join("");
  }
}

function limparPosicaoMenu(menu) {
  if (!menu) return;
  menu.style.position = "";
  menu.style.left = "";
  menu.style.right = "";
  menu.style.top = "";
  menu.style.bottom = "";
  menu.style.width = "";
  menu.style.maxWidth = "";
  menu.style.maxHeight = "";
  menu.style.transform = "";
  menu.style.zIndex = "";
}

function fecharSubmenuRaciocinio(menu) {
  menu?.querySelectorAll("[data-reasoning-toggle]").forEach((botao) => {
    botao.setAttribute("aria-expanded", "false");
    botao.nextElementSibling.hidden = true;
    botao.closest(".reasoning-control").classList.remove("open");
  });
}

function obterBlocoDeContencaoFixa(elemento) {
  for (let ancestral = elemento.parentElement; ancestral; ancestral = ancestral.parentElement) {
    const estilo = window.getComputedStyle(ancestral);
    if (
      (estilo.containerType && estilo.containerType !== "normal") ||
      estilo.transform !== "none" ||
      estilo.perspective !== "none" ||
      estilo.filter !== "none" ||
      estilo.backdropFilter !== "none" ||
      /layout|paint|strict|content/.test(estilo.contain) ||
      /transform|filter|perspective/.test(estilo.willChange)
    ) {
      return ancestral;
    }
  }
  return null;
}

function ajustarMenuNaViewport(menu, âncora, { preferirCima = true } = {}) {
  if (!menu || menu.hidden || !âncora) return;
  limparPosicaoMenu(menu);

  const margem = 12;
  const rectÂncora = âncora.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const blocoDeContencao = obterBlocoDeContencaoFixa(menu);
  const rectBloco = blocoDeContencao?.getBoundingClientRect();
  const origemX = rectBloco ? rectBloco.left + blocoDeContencao.clientLeft : 0;
  const origemY = rectBloco ? rectBloco.top + blocoDeContencao.clientTop : 0;
  const limiteInferior = rectBloco ? origemY + blocoDeContencao.clientHeight : vh;
  const larguraIdeal = Math.min(620, vw - margem * 2);

  menu.style.position = "fixed";
  menu.style.zIndex = "80";
  menu.style.width = `${larguraIdeal}px`;
  menu.style.maxWidth = `${larguraIdeal}px`;
  menu.style.right = "auto";
  menu.style.left = `${margem}px`;
  menu.style.top = "auto";
  menu.style.bottom = "auto";
  menu.style.maxHeight = "none";

  const alturaNatural = Math.min(menu.scrollHeight || 420, Math.floor(vh * 0.62));
  const espaçoCima = rectÂncora.top - margem;
  const espaçoBaixo = vh - rectÂncora.bottom - margem;
  const abrirCima = preferirCima
    ? espaçoCima >= Math.min(alturaNatural, 200) || espaçoCima >= espaçoBaixo
    : espaçoBaixo > espaçoCima;

  let left = rectÂncora.right - larguraIdeal;
  left = Math.min(Math.max(margem, left), vw - larguraIdeal - margem);
  menu.style.left = `${Math.round(left - origemX)}px`;

  if (abrirCima) {
    const maxH = Math.max(140, Math.min(alturaNatural, espaçoCima));
    menu.style.maxHeight = `${maxH}px`;
    menu.style.top = "auto";
    menu.style.bottom = `${Math.round(limiteInferior - rectÂncora.top + 8)}px`;
  } else {
    const maxH = Math.max(140, Math.min(alturaNatural, espaçoBaixo));
    menu.style.maxHeight = `${maxH}px`;
    menu.style.bottom = "auto";
    menu.style.top = `${Math.round(rectÂncora.bottom + 8 - origemY)}px`;
  }
}

function selecionarModelo(id, tipo = "chat") {
  if (tipo === "imagem") {
    estado.modeloImagem = id;
    localStorage.setItem("willian_modelo_imagem", id);
    const menuStudio = $("studio-modelo-menu");
    if (menuStudio) {
      fecharSubmenuRaciocinio(menuStudio);
      menuStudio.hidden = true;
      limparPosicaoMenu(menuStudio);
    }
    $("studio-modelo-btn")?.setAttribute("aria-expanded", "false");
    renderStudioModelos();
    return;
  }
  estado.modelo = id;
  localStorage.setItem("willian_modelo", id);
  $("modelo-atual").textContent = nomeModelo(id);
  const menuStudio = $("studio-modelo-menu");
  if (menuStudio) {
    fecharSubmenuRaciocinio(menuStudio);
    menuStudio.hidden = true;
    limparPosicaoMenu(menuStudio);
  }
  $("studio-modelo-btn")?.setAttribute("aria-expanded", "false");
  const menuChat = $("menu-modelos");
  fecharSubmenuRaciocinio(menuChat);
  menuChat.hidden = true;
  limparPosicaoMenu(menuChat);
  $("btn-modelo").setAttribute("aria-expanded", "false");
  renderMenuModelos();
}

async function carregarModelos() {
  try {
    const resposta = await fetch("/api/models");
    if (!resposta.ok) throw new Error();
    const dados = await resposta.json();
    const lista = (dados.models || []).filter((m) => m.disponivel !== false);
    estado.modelos = lista;
    estado.defaultModel = dados.defaultModel || "";
    if (!lista.some((m) => m.id === estado.modelo)) {
      estado.modelo = lista.some((m) => m.id === estado.defaultModel)
        ? estado.defaultModel
        : lista[0]?.id || "gpt-5.4:free";
    }
  } catch {
    estado.modelos = [
      { id: "gpt-5.4:free", nome: "GPT-5.4", subProvedor: "UnoRouter", contexto: "1.1M", descricao: "Fallback local" }
    ];
  }
  renderMenuModelos();
}

/* ========================= Status do servidor ========================= */

async function carregarStatus() {
  try {
    const resposta = await fetch("/api/status");
    if (!resposta.ok) throw new Error();
    estado.status = await resposta.json();
    $("status-dot").classList.add("online");
    $("status-texto").textContent = estado.modelos.length
      ? `${estado.modelos.length} modelos`
      : "online";

    const i = estado.status.integracoesEnv || {};
    $("status-provedores").title = [
      `Firebase: ${i.firebaseConfigurado ? "ativo" : "inativo"}`,
      `UnoRouter: ${i.unoRouterConfigurado ? "ativo" : "inativo"}`,
      `Gemini Live: ${i.geminiLiveConfigurado ? "ativo" : "inativo"}`
    ].join(" · ");
  } catch {
    $("status-dot").classList.remove("online");
    $("status-texto").textContent = "offline";
  }
  renderConfiguracoes();
}

/* ========================= Views ========================= */

function atualizarNav() {
  document.querySelectorAll(".mode-item[data-view]").forEach((botao) => {
    botao.classList.toggle("active", botao.dataset.view === estado.view);
  });
  document.querySelectorAll(".sidebar-nav .nav-item[data-view]").forEach((botao) => {
    const ativo =
      botao.dataset.view === estado.view &&
      !(estado.view === "estudio" && estado.estudioTool === "imagens");
    botao.classList.toggle("active", ativo);
  });
}

function atualizarVisibilidade() {
  const emConfig = estado.view === "settings";
  const emEstudos = estado.view === "estudos";
  const emMusica = estado.view === "musica";
  const emNotas = estado.view === "notas";
  const emPomodoro = estado.view === "pomodoro";
  const emFinancas = estado.view === "financas";
  const emEstudio = estado.view === "estudio";
  const emBiblioteca = estado.view === "biblioteca";
  const conversa = conversaAtual();
  const temConversa = Boolean(conversa && conversa.mensagens.length);
  const vozAberta = !$("voice-overlay").hidden;

  for (const view of ["chat", "sports", "agro", "estudos", "musica", "settings", "estudio", "biblioteca", "notas", "pomodoro", "financas"]) {
    const secao = $(`view-${view}`);
    if (!secao) continue;
    const ativa = view === estado.view;
    secao.hidden =
      !ativa || (view !== "settings" && view !== "estudos" && view !== "musica" && temConversa);
  }

  $("feed").hidden =
    emConfig || emEstudos || emMusica || emNotas || emPomodoro || emFinancas || emEstudio || emBiblioteca || !temConversa;
  $("composer").hidden =
    emConfig || emEstudos || emMusica || emNotas || emPomodoro || emFinancas || emEstudio || emBiblioteca || vozAberta;

  // Chat vazio: sobe o campo de texto para o centro, estilo página inicial
  const inicioLimpo = estado.view === "chat" && !temConversa && !vozAberta;
  document.querySelector(".main").classList.toggle("inicio-limpo", inicioLimpo);

  const rotulos = {
    chat: ["#i-chat", "Chat", "Pergunte qualquer coisa"],
    sports: ["#i-trofeu", "VarzIA", "Pergunte sobre jogos, tabelas e análise"],
    agro: ["#i-folha", "Agro", "Pergunte sobre clima, solo e campo"],
    estudos: ["#i-livro", "Estudos", ""],
    musica: ["#i-nota", "Música", ""],
    settings: ["#i-config", "Configurações", ""],
    estudio: ["#i-spark", "Estúdio IA", "Ferramentas de IA"],
    biblioteca: ["#i-pasta", "Biblioteca", ""],
    notas: ["#i-canvas", "Notas", ""],
    pomodoro: ["#i-onda", "Pomodoro", ""],
    financas: ["#i-porcento", "Finanças", ""]
  };
  const [icone, rotulo, placeholder] = rotulos[estado.view] || rotulos.chat;
  $("composer-mode").querySelector("use").setAttribute("href", icone);
  $("composer-mode-texto").textContent = rotulo;
  $("input-prompt").placeholder = placeholder;
}

function mudarView(view) {
  if (view === "voice") {
    abrirVoz();
    return;
  }
  if (estado.gerando) pararGeracao();
  if (view !== "estudio" && estado.estudioGerando) {
    estado.estudioAbort?.abort();
    estado.estudioAbort = null;
    estado.estudioGerando = false;
  }
  estado.view = view;
  atualizarNav();

  if (view !== "settings") {
    estado.conversaAtualId = null;
    $("feed-inner").innerHTML = "";
    renderHistorico();
    if (view === "sports") carregarEspn();
    if (view === "agro" && !estado.agro) carregarAgro($("input-cidade").value);
    if (view === "estudos") renderCardEstudos();
    if (view === "estudio") renderEstudio();
    if (view === "biblioteca") renderBiblioteca();
    if (view === "notas") renderNotas();
    if (view === "pomodoro") renderPomodoro();
    if (view === "financas") renderFinancas();
  } else {
    renderConfiguracoes();
  }

  atualizarVisibilidade();
  fecharSidebarMobile();
  if (view === "chat" || view === "sports" || view === "agro") {
    $("input-prompt").focus();
  }
  if (view === "estudio") $("studio-input")?.focus();
}

/* ========================= VarzIA (ESPN) ========================= */

function renderLigas() {
  $("varzia-ligas").innerHTML = LIGAS.map(
    (l) =>
      `<button type="button" class="league-tab ${l.liga === estado.liga ? "active" : ""}" data-liga="${l.liga}" role="tab">${escaparHtml(l.nome)}</button>`
  ).join("");
}

async function carregarEspn(forcar = false) {
  const liga = LIGAS.find((l) => l.liga === estado.liga) || LIGAS[0];
  renderLigas();
  const grade = $("varzia-jogos");

  if (!forcar && estado.espnCache[liga.liga]) {
    renderJogos(estado.espnCache[liga.liga]);
    return;
  }

  grade.innerHTML = `<p class="empty-note">Carregando ${escaparHtml(liga.nome)} na ESPN…</p>`;
  try {
    const dados = await buscarPlacarLiga({ esporte: "soccer", liga: liga.liga });
    const pacote = {
      ...dados,
      ligaNome: dados.ligaNome || liga.nome,
      atualizadoEm: new Date()
    };
    estado.espnCache[liga.liga] = pacote;
    renderJogos(pacote);
  } catch (erro) {
    grade.innerHTML = `<p class="empty-note">Não foi possível carregar os jogos agora. ${escaparHtml(erro?.message || "")}</p>`;
  }
}

function renderJogos(pacote) {
  const eventos = pacote.eventos || [];
  const aoVivo = eventos.filter((e) => e.status?.type?.state === "in").length;
  const encerrados = eventos.filter((e) => e.status?.type?.state === "post").length;

  $("kpi-jogos").textContent = String(eventos.length);
  $("kpi-ao-vivo").textContent = String(aoVivo);
  $("kpi-encerrados").textContent = String(encerrados);
  $("kpi-liga").textContent = pacote.ligaNome || "—";
  $("varzia-subtitulo").textContent = `${pacote.ligaNome || "ESPN"} · atualizado às ${pacote.atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;

  if (!eventos.length) {
    $("varzia-jogos").innerHTML = `<p class="empty-note">Nenhum jogo na janela atual desta liga.</p>`;
    return;
  }

  estado.eventosEspn = {};
  const cards = eventos.slice(0, 12).map((evento) => {
    const comp = evento.competitions?.[0] || {};
    const competidores = comp.competitors || [];
    const casa = competidores.find((t) => t.homeAway === "home") || competidores[0] || {};
    const fora = competidores.find((t) => t.homeAway === "away") || competidores[1] || {};
    const statusJogo = evento.status?.type?.state;
    const aoVivoAgora = statusJogo === "in";

    estado.eventosEspn[evento.id] = {
      Casa: casa.team?.displayName || "Mandante",
      Fora: fora.team?.displayName || "Visitante",
      liga: pacote.ligaNome || "",
      ligaId: estado.liga
    };

    const statusTexto = aoVivoAgora
      ? evento.status?.type?.shortDetail || evento.status?.displayClock || "AO VIVO"
      : statusJogo === "post"
        ? "Encerrado"
        : formatarDataHoraBrasil(evento.date);

    const logoCasa = casa.team?.logo || casa.team?.logos?.[0]?.href || "";
    const logoFora = fora.team?.logo || fora.team?.logos?.[0]?.href || "";
    const nomeCasa = casa.team?.displayName || "Mandante";
    const nomeFora = fora.team?.displayName || "Visitante";

    return `<article class="game-card" data-evento="${escaparHtml(evento.id)}">
      <button type="button" class="game-main" data-escalacao="${escaparHtml(evento.id)}" aria-label="Ver escalação de ${escaparHtml(nomeCasa)} contra ${escaparHtml(nomeFora)}">
        <span class="game-status ${aoVivoAgora ? "live" : ""}">
          ${aoVivoAgora ? '<i class="pulse"></i>' : ""}
          ${escaparHtml(statusTexto)}
        </span>
        <span class="game-teams">
          <span class="team-row">
            ${logoCasa ? `<img src="${escaparHtml(logoCasa)}" alt="" loading="lazy" onerror="this.style.display='none'" />` : ""}
            <span class="team-name">${escaparHtml(nomeCasa)}</span>
            <span class="team-score">${escaparHtml(casa.score ?? "-")}</span>
          </span>
          <span class="team-row">
            ${logoFora ? `<img src="${escaparHtml(logoFora)}" alt="" loading="lazy" onerror="this.style.display='none'" />` : ""}
            <span class="team-name">${escaparHtml(nomeFora)}</span>
            <span class="team-score">${escaparHtml(fora.score ?? "-")}</span>
          </span>
        </span>
      </button>
      <span class="game-meta">
        <span>${escaparHtml(comp.venue?.fullName || pacote.ligaNome || "")}</span>
        <button type="button" class="ask-varzia" data-pergunta-evento="${escaparHtml(evento.id)}">Escalação · Perguntar →</button>
      </span>
    </article>`;
  });

  $("varzia-jogos").innerHTML = cards.join("");
}

/* ---------------- Escalação 2D (estilo transmissão) ---------------- */

const GRUPOS_POSICAO = {
  G: "GOL",
  GK: "GOL",
  D: "DEF",
  DF: "DEF",
  M: "MEI",
  MF: "MEI",
  F: "ATA",
  FW: "ATA"
};

function linhasDaFormacao(formacao) {
  const linhas = String(formacao || "")
    .split(/[^\d]+/)
    .map(Number)
    .filter((n) => n > 0);
  const soma = linhas.reduce((total, n) => total + n, 0);
  if (linhas.length >= 2 && soma >= 9 && soma <= 10) return linhas;
  return [4, 4, 2];
}

function posicoesFormacao(formacao, titulares) {
  const lista = [...(titulares || [])];
  const goleiro = lista.find((j) => (GRUPOS_POSICAO[j.posicao] || "") === "GOL") || lista[0];
  const restantes = lista.filter((j) => j !== goleiro);
  const linhas = linhasDaFormacao(formacao);
  const posicionados = [];

  if (goleiro) posicionados.push({ ...goleiro, x: 50, y: 90 });

  let cursor = 0;
  linhas.forEach((quantidade, indiceLinha) => {
    const y = linhas.length > 1 ? 76 - (indiceLinha * 58) / (linhas.length - 1) : 48;
    const daLinha = restantes.slice(cursor, cursor + quantidade);
    cursor += quantidade;
    daLinha.forEach((jogador, indice) => {
      posicionados.push({
        ...jogador,
        x: ((indice + 1) / (daLinha.length + 1)) * 100,
        y
      });
    });
  });

  restantes.slice(cursor).forEach((jogador, indice) => {
    posicionados.push({ ...jogador, x: 30 + indice * 18, y: 12 });
  });

  return posicionados;
}

function sobrenome(nome) {
  const partes = String(nome || "").trim().split(/\s+/);
  return partes.length > 1 ? partes[partes.length - 1] : partes[0] || "—";
}

function renderEscalacao() {
  const atual = estado.escalacaoAtual;
  if (!atual) return;
  const { dados, timeIndice } = atual;
  const equipe = dados.equipes[timeIndice] || dados.equipes[0];
  if (!equipe) return;

  $("varzia-escalacao").hidden = false;
  $("escalacao-titulo").textContent = dados.equipes.map((eq) => eq.nome).join(" x ");

  $("escalacao-times").innerHTML = dados.equipes
    .map(
      (eq, indice) =>
        `<button type="button" class="team-tab ${indice === timeIndice ? "active" : ""}" data-time="${indice}" role="tab" aria-selected="${indice === timeIndice}">${escaparHtml(eq.sigla || eq.nome)}</button>`
    )
    .join("");

  const jogadores = posicoesFormacao(equipe.formacao, equipe.titulares);
  $("campo-jogadores").innerHTML =
    jogadores
      .map(
        (jogador, indice) => `<div class="jogador" style="left:${jogador.x.toFixed(1)}%;top:${jogador.y.toFixed(1)}%;animation-delay:${(indice * 0.035).toFixed(2)}s">
          <span class="jogador-numero">${escaparHtml(jogador.camisa || "—")}</span>
          <span class="jogador-nome" title="${escaparHtml(jogador.nome)}">${escaparHtml(sobrenome(jogador.nome))}${jogador.capitao ? " (C)" : ""}</span>
          <span class="jogador-pos">${escaparHtml(jogador.posicao || "—")}</span>
        </div>`
      )
      .join("") || `<p class="empty-note">Sem titulares publicados para este jogo.</p>`;

  const reservas = (equipe.reservas || [])
    .map(
      (jogador) =>
        `<li>${escaparHtml(jogador.camisa ? `${jogador.camisa} · ` : "")}${escaparHtml(jogador.nome)}${jogador.posicao ? ` <em>(${escaparHtml(jogador.posicao)})</em>` : ""}</li>`
    )
    .join("");

  $("escalacao-info").innerHTML = `
    <h3>${escaparHtml(equipe.nome)}</h3>
    <div class="meta-linha"><span>Formação</span><strong>${escaparHtml(equipe.formacao || "—")}</strong></div>
    <div class="meta-linha"><span>Técnico</span><strong>${escaparHtml(equipe.tecnico || "—")}</strong></div>
    ${dados.estadio ? `<div class="meta-linha"><span>Estádio</span><strong>${escaparHtml(dados.estadio)}</strong></div>` : ""}
    <div class="meta-linha"><span>Reservas</span><strong>${(equipe.reservas || []).length}</strong></div>
    ${reservas ? `<ul class="lineup-reservas">${reservas}</ul>` : ""}
    <button type="button" class="ghost-btn" data-analisar-escalacao="1">
      <svg class="ico"><use href="#i-spark" /></svg>
      Analisar escalação com a IA
    </button>`;
}

async function abrirEscalacao(eventId) {
  const jogo = estado.eventosEspn[eventId];
  if (!jogo) return;

  const painel = $("varzia-escalacao");
  painel.hidden = false;
  $("escalacao-titulo").textContent = `${jogo.Casa} x ${jogo.Fora}`;
  $("campo-jogadores").innerHTML = `<p class="empty-note">Buscando escalação na ESPN…</p>`;
  $("escalacao-info").innerHTML = "";
  painel.scrollIntoView({ behavior: "smooth", block: "start" });

  try {
    const dados =
      estado.escalacaoCache[eventId] ||
      (await buscarEscalacaoPartida({ esporte: "soccer", liga: jogo.ligaId || estado.liga, eventId }));
    estado.escalacaoCache[eventId] = dados;
    estado.escalacaoAtual = { eventId, dados, timeIndice: 0 };
    renderEscalacao();
  } catch (erro) {
    $("campo-jogadores").innerHTML = `<p class="empty-note">A ESPN não retornou a escalação deste jogo. ${escaparHtml(erro?.message || "")}</p>`;
    toast("Não foi possível carregar a escalação.");
  }
}

function escalacaoEmMarkdown() {
  const atual = estado.escalacaoAtual;
  if (!atual) return "";
  const { dados, timeIndice } = atual;
  const equipe = dados.equipes[timeIndice] || dados.equipes[0];
  if (!equipe) return "";

  const titulares = (equipe.titulares || []).map(
    (j) => `| ${j.posicao || "—"} | ${j.camisa || "—"} | ${j.nome}${j.capitao ? " (C)" : ""} |`
  );
  const reservas = (equipe.reservas || []).map((j) => `- ${j.camisa ? `${j.camisa} · ` : ""}${j.nome}${j.posicao ? ` (${j.posicao})` : ""}`);

  return [
    `## ${dados.equipes.map((eq) => eq.nome).join(" x ")}`,
    "",
    `**${equipe.nome}** · Formação **${equipe.formacao || "—"}** · Técnico: ${equipe.tecnico || "—"}${dados.estadio ? ` · ${dados.estadio}` : ""}`,
    "",
    "| Pos | Nº | Jogador |",
    "| --- | --- | --- |",
    ...titulares,
    "",
    reservas.length ? `**Banco:**\n${reservas.join("\n")}` : "_Banco não divulgado._"
  ].join("\n");
}

async function copiarEscalacao() {
  const markdown = escalacaoEmMarkdown();
  if (!markdown) {
    toast("Abra uma escalação primeiro.");
    return;
  }
  try {
    await navigator.clipboard.writeText(markdown);
    toast("Escalação copiada em markdown.");
  } catch {
    toast("Não foi possível copiar automaticamente.");
  }
}

/* ========================= Agro (Open-Meteo) ========================= */

async function carregarAgro(cidade) {
  const alvo = String(cidade || "Cascavel, PR").trim() || "Cascavel, PR";
  $("agro-chart").innerHTML = `<p class="empty-note">Consultando Open-Meteo para ${escaparHtml(alvo)}…</p>`;
  try {
    const dados = await buscarPluviometriaOpenMeteo({ cidade: alvo });
    estado.agro = dados;
    renderAgro(dados);
  } catch (erro) {
    $("agro-chart").innerHTML = `<p class="empty-note">Não foi possível consultar o clima agora. ${escaparHtml(erro?.message || "")}</p>`;
    toast("Falha ao consultar o Open-Meteo.");
  }
}

const CHAVES_AGRO = {
  maquinas: "willian_agro_maquinas",
  talhoes: "willian_agro_talhoes",
  estoque: "willian_agro_estoque",
  chuva: "willian_agro_chuva"
};

const FERRAMENTAS_AGRO = {
  pulverizacao: { titulo: "Pulverização", eyebrow: "Defensivos e calda" },
  plantio: { titulo: "Plantio", eyebrow: "Sementes e população" },
  revisoes: { titulo: "Revisões", eyebrow: "Horímetro e manutenção" },
  diesel: { titulo: "Diesel", eyebrow: "Consumo e abastecimento" },
  gerenciador: { titulo: "Gerenciador de talhões", eyebrow: "Área e estágios" },
  estoque: { titulo: "Estoque de insumos", eyebrow: "Fertilizantes, sementes e mais" },
  pluviometro: { titulo: "Pluviômetro", eyebrow: "Leituras do campo" },
  porcentagem: { titulo: "Porcentagem", eyebrow: "Cálculo rápido" },
  manuais: { titulo: "Manuais", eyebrow: "Guias e checklists" }
};

const TIPOS_MAQUINA = [
  { valor: "Trator", horimetro: 1200, ultima: 1000, intervalo: 250 },
  { valor: "Pulverizador", horimetro: 800, ultima: 600, intervalo: 200 },
  { valor: "Colheitadeira", horimetro: 3500, ultima: 3200, intervalo: 300 },
  { valor: "Caminhão", horimetro: 90000, ultima: 85000, intervalo: 10000 }
];

const CATEGORIAS_ESTOQUE = ["Fertilizante", "Semente", "Defensivo", "Diesel", "Outros"];
const UNIDADES_ESTOQUE = ["kg", "L", "t", "sc", "un"];

function lerAgro(chave, padrao) {
  try {
    const bruto = JSON.parse(localStorage.getItem(chave) || "null");
    return bruto ?? padrao;
  } catch {
    return padrao;
  }
}

function salvarAgro(chave, valor) {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    toast("Não foi possível salvar os dados no navegador.");
  }
}

function numeroCampo(valor, padrao = 0) {
  const n = Number(String(valor ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : padrao;
}

const numeroBr = (valor, casas = 1) =>
  (Number(valor) || 0).toLocaleString("pt-BR", { maximumFractionDigits: casas });

const moedaBr = (valor) =>
  (Number(valor) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function dataHojeIso() {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function formatarDataCurta(iso) {
  return String(iso || "").slice(0, 10).split("-").reverse().join("/");
}

function renderAgro(dados) {
  const solo =
    dados.umidadeSoloSuperficial === null || dados.umidadeSoloSuperficial === undefined
      ? "—"
      : `${(dados.umidadeSoloSuperficial * 100).toFixed(0)}%`;
  const atual = dados.atual || {};
  $("agro-chuva-hoje").textContent = `${dados.chuvaHojeMm} mm`;
  $("agro-chuva-7").textContent = `${dados.acumuladoUltimos7DiasMm} mm`;
  $("agro-previsao").textContent = `${dados.previsaoProximos7DiasMm} mm`;
  $("agro-solo").textContent = solo;
  $("agro-local").textContent = dados.localizacao?.nome || "—";
  $("agro-subtitulo").textContent = `Fonte Open-Meteo (sem chave) · ${dados.localizacao?.nome || ""}`;

  $("agro-temp").textContent =
    atual.temperaturaC === null || atual.temperaturaC === undefined
      ? "—"
      : `${numeroBr(atual.temperaturaC, 0)}°C`;
  $("agro-condicao").textContent = atual.descricao || "—";
  $("agro-tempo-local").textContent = dados.localizacao?.nome || "—";
  $("agro-umidade").textContent =
    atual.umidadePct === null || atual.umidadePct === undefined ? "—" : `${numeroBr(atual.umidadePct, 0)}%`;
  $("agro-vento").textContent =
    atual.ventoKmh === null || atual.ventoKmh === undefined ? "—" : `${numeroBr(atual.ventoKmh, 0)} km/h`;
  $("agro-chuva-agora").textContent = `${numeroBr(atual.chuvaMm ?? 0, 1)} mm`;
  $("agro-solo-hero").textContent = solo;

  const dias = dados.historicoDiario || [];
  const maior = Math.max(5, ...dias.map((d) => Number(d.chuvaMm) || 0));
  $("agro-chart").innerHTML = dias
    .map((dia) => {
      const valor = Number(dia.chuvaMm) || 0;
      const altura = Math.max(2, Math.round((valor / maior) * 122));
      const dataCurta = String(dia.data || "").slice(5).split("-").reverse().join("/");
      return `<div class="bar-slot" title="${escaparHtml(`${dataCurta}: ${valor} mm · ${dia.tempMin ?? "?"}°C a ${dia.tempMax ?? "?"}°C`)}">
        <span class="bar-value">${valor > 0 ? valor : ""}</span>
        <div class="bar ${dia.periodo}" style="height:${altura}px"></div>
      </div>`;
    })
    .join("");

  if (estado.agroFerramenta && !$("agro-ferramenta").hidden) atualizarFerramenta();
}

/* ---------- Ferramentas do Agro ---------- */

function campoAgro({ chave, rotulo, valor = "", tipo = "number", passo = "any", sufixo = "", opcoes = null, dica = "", prefixo = "agro" }) {
  const id = `campo-${prefixo}-${chave}`;
  const controle = opcoes
    ? `<select id="${id}" data-campo="${chave}">${opcoes
        .map(
          (opcao) =>
            `<option value="${escaparHtml(opcao)}" ${String(opcao) === String(valor) ? "selected" : ""}>${escaparHtml(opcao)}</option>`
        )
        .join("")}</select>`
    : `<input type="${tipo}" id="${id}" data-campo="${chave}" value="${escaparHtml(valor)}"${
        tipo === "number" ? ` step="${passo}" min="0"` : ' autocomplete="off" maxlength="60"'
      } />`;
  const nota = sufixo || dica;
  return `<label class="agro-campo" for="${id}"><span>${escaparHtml(rotulo)}</span>${controle}${
    nota ? `<small>${escaparHtml(nota)}</small>` : ""
  }</label>`;
}

function lerCamposFerramenta() {
  const valores = {};
  document.querySelectorAll("#ferramenta-corpo [data-campo]").forEach((campo) => {
    valores[campo.dataset.campo] = campo.value;
  });
  return valores;
}

function chipsResultado(itens) {
  return itens
    .filter(Boolean)
    .map(
      ([rotulo, valor, destaque]) =>
        `<div class="res${destaque ? " destaque" : ""}"><span>${escaparHtml(rotulo)}</span><strong>${escaparHtml(
          valor
        )}</strong></div>`
    )
    .join("");
}

function definirAviso(texto, status = "") {
  const caixa = $("ferramenta-aviso");
  if (!caixa) return;
  caixa.className = `agro-aviso${status ? ` ${status}` : ""}`;
  caixa.textContent = texto;
}

function abrirFerramenta(chave) {
  const meta = FERRAMENTAS_AGRO[chave];
  if (!meta) return;
  if (estado.agroFerramenta === chave && !$("agro-ferramenta").hidden) {
    fecharFerramenta();
    return;
  }
  estado.agroFerramenta = chave;
  $("ferramenta-titulo").textContent = meta.titulo;
  $("ferramenta-eyebrow").textContent = meta.eyebrow;
  $("agro-ferramenta").hidden = false;
  document.querySelectorAll(".agro-tile").forEach((tile) => {
    const ativo = tile.dataset.ferramenta === chave;
    tile.classList.toggle("active", ativo);
    tile.setAttribute("aria-pressed", String(ativo));
  });
  renderizarFerramentaAtual();
  $("agro-ferramenta").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function fecharFerramenta() {
  estado.agroFerramenta = null;
  $("agro-ferramenta").hidden = true;
  $("ferramenta-corpo").innerHTML = "";
  document.querySelectorAll(".agro-tile").forEach((tile) => {
    tile.classList.remove("active");
    tile.setAttribute("aria-pressed", "false");
  });
}

function renderizarFerramentaAtual() {
  const chave = estado.agroFerramenta;
  if (!chave) return;
  $("ferramenta-corpo").innerHTML = formularioDaFerramenta(chave);
  atualizarFerramenta();
}

function formularioDaFerramenta(chave) {
  if (chave === "pulverizacao") {
    return `<div class="agro-form">
      ${campoAgro({ chave: "area", rotulo: "Área", valor: 10, sufixo: "hectares" })}
      ${campoAgro({ chave: "dose", rotulo: "Dose do produto", valor: 2, sufixo: "L ou kg por hectare" })}
      ${campoAgro({ chave: "calda", rotulo: "Volume de calda", valor: 150, sufixo: "litros por hectare" })}
      ${campoAgro({ chave: "tanque", rotulo: "Capacidade do tanque", valor: 600, sufixo: "litros" })}
      ${campoAgro({ chave: "preco", rotulo: "Preço do produto", valor: 38, passo: "0.01", sufixo: "R$ por litro/kg" })}
      ${campoAgro({ chave: "aplicacoes", rotulo: "Nº de aplicações", valor: 1, passo: "1", sufixo: "no ciclo" })}
    </div>
    <div class="agro-resultado" id="ferramenta-resultado"></div>
    <div id="ferramenta-aviso"></div>`;
  }

  if (chave === "plantio") {
    return `<div class="agro-form">
      ${campoAgro({ chave: "area", rotulo: "Área", valor: 10, sufixo: "hectares" })}
      ${campoAgro({ chave: "populacao", rotulo: "População desejada", valor: 320, sufixo: "mil plantas por hectare" })}
      ${campoAgro({ chave: "germinacao", rotulo: "Germinação", valor: 90, sufixo: "% do lote" })}
      ${campoAgro({ chave: "pureza", rotulo: "Pureza", valor: 98, sufixo: "% do lote" })}
      ${campoAgro({ chave: "pms", rotulo: "PMS", valor: 180, sufixo: "peso de mil sementes (g)" })}
      ${campoAgro({ chave: "preco", rotulo: "Preço da semente", valor: 12, passo: "0.01", sufixo: "R$ por kg" })}
    </div>
    <div class="agro-resultado" id="ferramenta-resultado"></div>
    <div id="ferramenta-aviso"></div>`;
  }

  if (chave === "revisoes") {
    const mapa = maquinasAgro();
    if (!mapa[estado.agroRevisaoTipo]) estado.agroRevisaoTipo = "Trator";
    const maquina = mapa[estado.agroRevisaoTipo];
    return `<div class="agro-form">
      ${campoAgro({ chave: "tipo", rotulo: "Máquina", valor: estado.agroRevisaoTipo, tipo: "select", opcoes: TIPOS_MAQUINA.map((t) => t.valor) })}
      ${campoAgro({ chave: "horimetro", rotulo: "Horímetro atual", valor: maquina.horimetro, sufixo: "horas" })}
      ${campoAgro({ chave: "ultima", rotulo: "Última revisão", valor: maquina.ultima, sufixo: "horas" })}
      ${campoAgro({ chave: "intervalo", rotulo: "Intervalo de revisão", valor: maquina.intervalo, sufixo: "horas" })}
    </div>
    <div class="agro-resultado" id="ferramenta-resultado"></div>
    <div id="ferramenta-aviso"></div>
    <div class="agro-botoes">
      <button type="button" class="primary-btn" data-acao-ferramenta="registrar-revisao">Registrar revisão no horímetro atual</button>
    </div>`;
  }

  if (chave === "diesel") {
    return `<div class="agro-form">
      ${campoAgro({ chave: "area", rotulo: "Área trabalhada", valor: 10, sufixo: "hectares" })}
      ${campoAgro({ chave: "consumo", rotulo: "Consumo", valor: 8, sufixo: "litros por hectare" })}
      ${campoAgro({ chave: "preco", rotulo: "Preço do diesel", valor: 6.2, passo: "0.01", sufixo: "R$ por litro" })}
      ${campoAgro({ chave: "tanque", rotulo: "Tanque da máquina", valor: 180, sufixo: "litros" })}
    </div>
    <div class="agro-resultado" id="ferramenta-resultado"></div>
    <div id="ferramenta-aviso"></div>`;
  }

  if (chave === "gerenciador") {
    return `<div class="agro-form">
      ${campoAgro({ chave: "nome", rotulo: "Talhão", tipo: "text", valor: "", dica: "Ex.: Talhão Norte" })}
      ${campoAgro({ chave: "area", rotulo: "Área", valor: 50, sufixo: "hectares" })}
      ${campoAgro({ chave: "cultura", rotulo: "Cultura", valor: "Soja", tipo: "select", opcoes: ["Soja", "Milho", "Trigo", "Feijão", "Pastagem", "Outro"] })}
      ${campoAgro({ chave: "estagio", rotulo: "Estágio", valor: "Desenvolvimento", tipo: "select", opcoes: ["Preparo", "Plantio", "Desenvolvimento", "Floração", "Colheita", "Pousio"] })}
    </div>
    <div class="agro-botoes">
      <button type="button" class="primary-btn" data-acao-ferramenta="add-talhao">Adicionar talhão</button>
    </div>
    <div class="agro-resultado" id="ferramenta-resultado"></div>
    <div id="ferramenta-lista"></div>`;
  }

  if (chave === "estoque") {
    return `<div class="agro-form">
      ${campoAgro({ chave: "nome", rotulo: "Insumo", tipo: "text", valor: "", dica: "Ex.: Ureia 45%" })}
      ${campoAgro({ chave: "categoria", rotulo: "Categoria", valor: "Fertilizante", tipo: "select", opcoes: CATEGORIAS_ESTOQUE })}
      ${campoAgro({ chave: "quantidade", rotulo: "Quantidade", valor: 1000, sufixo: "saldo atual" })}
      ${campoAgro({ chave: "unidade", rotulo: "Unidade", valor: "kg", tipo: "select", opcoes: UNIDADES_ESTOQUE })}
      ${campoAgro({ chave: "minimo", rotulo: "Estoque mínimo", valor: 200, sufixo: "alerta de reposição" })}
      ${campoAgro({ chave: "preco", rotulo: "Preço unitário", valor: 2.4, passo: "0.01", sufixo: "R$ por unidade" })}
    </div>
    <div class="agro-botoes">
      <button type="button" class="primary-btn" data-acao-ferramenta="add-estoque">Adicionar ao estoque</button>
    </div>
    <div class="agro-resultado" id="ferramenta-resultado"></div>
    <div id="ferramenta-lista"></div>`;
  }

  if (chave === "pluviometro") {
    return `<div class="agro-form">
      ${campoAgro({ chave: "data", rotulo: "Data da leitura", valor: dataHojeIso(), tipo: "date" })}
      ${campoAgro({ chave: "mm", rotulo: "Chuva medida", valor: 0, sufixo: "milímetros" })}
      ${campoAgro({ chave: "obs", rotulo: "Observação", tipo: "text", valor: "", dica: "Opcional" })}
    </div>
    <div class="agro-botoes">
      <button type="button" class="primary-btn" data-acao-ferramenta="add-chuva">Registrar leitura</button>
    </div>
    <div class="agro-resultado" id="ferramenta-resultado"></div>
    <div id="ferramenta-aviso"></div>
    <div id="ferramenta-lista"></div>`;
  }

  if (chave === "porcentagem") {
    return `<div class="agro-form">
      ${campoAgro({ chave: "base", rotulo: "Valor base", valor: 1000, sufixo: "quantidade, preço ou área" })}
      ${campoAgro({ chave: "percentual", rotulo: "Percentual", valor: 15, sufixo: "%" })}
      ${campoAgro({ chave: "modo", rotulo: "Operação", valor: "% do valor", tipo: "select", opcoes: ["% do valor", "Acréscimo", "Desconto"] })}
    </div>
    <div class="agro-resultado" id="ferramenta-resultado"></div>
    <div id="ferramenta-aviso"></div>`;
  }

  return `<div class="agro-manuais">
    <details open>
      <summary>Calibração do pulverizador</summary>
      <div class="manual-corpo">
        <p>Confira a vazão dos bicos antes de calcular a dose da lavoura.</p>
        <ul>
          <li>Marque 50 m no talhão e cronometre o tempo na marcha de trabalho.</li>
          <li>Colete a vazão de três bicos por um minuto e faça a média em L/min.</li>
          <li>Use: L/ha = (vazão média × 600) ÷ (velocidade em km/h × espaçamento entre bicos em m).</li>
          <li>Troque bicos com desgaste acima de 10% e recalibre após qualquer mudança de pressão.</li>
        </ul>
      </div>
    </details>
    <details>
      <summary>Regulagem da plantadeira</summary>
      <div class="manual-corpo">
        <ul>
          <li>Ajuste a profundidade entre 3 e 5 cm conforme a umidade do solo.</li>
          <li>Confira discos, dosadores e a pressão das linhas antes de abrir o talhão.</li>
          <li>Faça um teste de 50 m e conte as plantas para conferir a população por hectare.</li>
          <li>Mantenha a velocidade constante: variações mudam o espaçamento entre sementes.</li>
        </ul>
      </div>
    </details>
    <details>
      <summary>Checklist de colheita</summary>
      <div class="manual-corpo">
        <ul>
          <li>Meça a umidade dos grãos e colha na faixa recomendada para a cultura.</li>
          <li>Regule o ventilador e a abertura de peneiras; perdas na plataforma devem ficar abaixo de 1%.</li>
          <li>Verifique facas, dedos e correias antes de iniciar o turno.</li>
          <li>Limpe o tanque graneleiro e confira o funcionamento das luzes e alarmes.</li>
        </ul>
      </div>
    </details>
    <details>
      <summary>Segurança com defensivos</summary>
      <div class="manual-corpo">
        <ul>
          <li>Use EPI completo: luvas, máscara, viseira, avental e botas.</li>
          <li>Aplique com vento entre 3 e 15 km/h, temperatura amena e sem previsão de chuva imediata.</li>
          <li>Faça a tríplice lavagem das embalagens e devolva nos pontos de coleta.</li>
          <li>Respeite o período de reentrada e o intervalo de segurança da bula.</li>
        </ul>
      </div>
    </details>
    <details>
      <summary>Gestão de estoque de insumos</summary>
      <div class="manual-corpo">
        <ul>
          <li>Registre toda entrada e saída com data, lote e responsável.</li>
          <li>Defina estoque mínimo por insumo e use o alerta de reposição antes da falta.</li>
          <li>Priorize a saída dos lotes mais antigos (FEFO) e acompanhe a validade.</li>
          <li>Faça inventário mensal e mantenha fertilizantes e defensivos fora da umidade.</li>
        </ul>
      </div>
    </details>
  </div>`;
}

function atualizarFerramenta() {
  const chave = estado.agroFerramenta;
  if (!chave) return;
  const valores = lerCamposFerramenta();
  if (chave === "pulverizacao") atualizarPulverizacao(valores);
  else if (chave === "plantio") atualizarPlantio(valores);
  else if (chave === "revisoes") atualizarRevisoes(valores);
  else if (chave === "diesel") atualizarDiesel(valores);
  else if (chave === "gerenciador") atualizarGerenciador();
  else if (chave === "estoque") atualizarEstoque();
  else if (chave === "pluviometro") atualizarPluviometro();
  else if (chave === "porcentagem") atualizarPorcentagem(valores);
}

function atualizarPulverizacao(valores) {
  const area = numeroCampo(valores.area);
  const dose = numeroCampo(valores.dose);
  const calda = numeroCampo(valores.calda);
  const tanque = numeroCampo(valores.tanque);
  const preco = numeroCampo(valores.preco);
  const aplicacoes = Math.max(1, numeroCampo(valores.aplicacoes, 1));

  const produto = area * dose * aplicacoes;
  const caldaTotal = area * calda * aplicacoes;
  const tanques = tanque > 0 ? Math.ceil(caldaTotal / tanque) : 0;
  const produtoTanque = calda > 0 ? (dose * tanque) / calda : 0;
  const custo = produto * preco;

  $("ferramenta-resultado").innerHTML = chipsResultado([
    ["Produto total", `${numeroBr(produto, 2)} L/kg`],
    ["Calda total", `${numeroBr(caldaTotal, 0)} L`],
    ["Tanques", String(tanques)],
    ["Produto por tanque", `${numeroBr(produtoTanque, 2)} L/kg`],
    ["Custo do produto", moedaBr(custo), true]
  ]);

  const vento = Number(estado.agro?.atual?.ventoKmh);
  const chuvaAgora = Number(estado.agro?.atual?.chuvaMm) || 0;
  const previsao = Number(estado.agro?.previsaoProximos7DiasMm) || 0;
  if (Number.isFinite(vento) && vento > 15) {
    definirAviso(`Vento de ${numeroBr(vento, 0)} km/h: acima do limite seguro para pulverizar. Reagende.`, "evitar");
  } else if (chuvaAgora >= 0.5) {
    definirAviso(`Chuva agora (${numeroBr(chuvaAgora, 1)} mm): risco de lavagem do produto. Aguarde tempo firme.`, "evitar");
  } else if (previsao > 40) {
    definirAviso(`${numeroBr(previsao, 0)} mm previstos em 7 dias. Escolha uma janela de pelo menos 48 h sem chuva.`, "atencao");
  } else if (Number.isFinite(vento)) {
    definirAviso(`Vento de ${numeroBr(vento, 0)} km/h e ${numeroBr(chuvaAgora, 1)} mm agora: janela favorável para aplicar.`, "ok");
  } else {
    definirAviso("Consulte uma cidade no topo para cruzar a dose com o vento e a chuva atuais.", "");
  }
}

function atualizarPlantio(valores) {
  const area = numeroCampo(valores.area);
  const populacao = numeroCampo(valores.populacao);
  const germinacao = Math.min(100, Math.max(0, numeroCampo(valores.germinacao)));
  const pureza = Math.min(100, Math.max(0, numeroCampo(valores.pureza)));
  const pms = numeroCampo(valores.pms);
  const preco = numeroCampo(valores.preco);

  const fator = (germinacao / 100) * (pureza / 100);
  const sementesHa = fator > 0 ? (populacao * 1000) / fator : 0;
  const kgHa = (sementesHa * pms) / 1e6;
  const totalKg = kgHa * area;
  const custo = totalKg * preco;

  $("ferramenta-resultado").innerHTML = chipsResultado([
    ["Sementes por hectare", Math.round(sementesHa).toLocaleString("pt-BR")],
    ["Sementes por m²", numeroBr(sementesHa / 10000, 1)],
    ["kg por hectare", `${numeroBr(kgHa, 1)} kg`],
    ["Total de sementes", `${numeroBr(totalKg, 1)} kg`],
    ["Custo das sementes", moedaBr(custo), true]
  ]);

  if (fator <= 0) {
    definirAviso("Informe germinação e pureza maiores que zero para calcular a população real.", "atencao");
  } else {
    definirAviso(
      `Cálculo: ${numeroBr(populacao, 0)} mil plantas ÷ (${numeroBr(germinacao, 0)}% × ${numeroBr(
        pureza,
        0
      )}%) × 1.000 = ${Math.round(sementesHa).toLocaleString("pt-BR")} sementes por hectare.`,
      ""
    );
  }
}

function atualizarDiesel(valores) {
  const area = numeroCampo(valores.area);
  const consumo = numeroCampo(valores.consumo);
  const preco = numeroCampo(valores.preco);
  const tanque = numeroCampo(valores.tanque);

  const litros = area * consumo;
  const custo = litros * preco;
  const abastecimentos = tanque > 0 ? Math.ceil(litros / tanque) : 0;
  const custoHa = area > 0 ? custo / area : 0;

  $("ferramenta-resultado").innerHTML = chipsResultado([
    ["Diesel necessário", `${numeroBr(litros, 0)} L`],
    ["Custo total", moedaBr(custo), true],
    ["Abastecimentos", String(abastecimentos)],
    ["Custo por hectare", moedaBr(custoHa)]
  ]);
  definirAviso(
    `Consumo de ${numeroBr(consumo, 1)} L/ha em ${numeroBr(area, 1)} ha resulta em ${numeroBr(
      litros,
      0
    )} L. Confira o preço do diesel na região antes de fechar o orçamento.`,
    ""
  );
}

function maquinasAgro() {
  const salvo = lerAgro(CHAVES_AGRO.maquinas, {});
  const mapa = {};
  TIPOS_MAQUINA.forEach((tipo) => {
    mapa[tipo.valor] = { horimetro: tipo.horimetro, ultima: tipo.ultima, intervalo: tipo.intervalo, ...(salvo[tipo.valor] || {}) };
  });
  return mapa;
}

function salvarRevisaoAtual() {
  const valores = lerCamposFerramenta();
  if (!valores.horimetro && !valores.ultima && !valores.intervalo) return;
  const mapa = maquinasAgro();
  mapa[estado.agroRevisaoTipo] = {
    horimetro: numeroCampo(valores.horimetro),
    ultima: numeroCampo(valores.ultima),
    intervalo: Math.max(1, numeroCampo(valores.intervalo, 1))
  };
  salvarAgro(CHAVES_AGRO.maquinas, mapa);
}

function atualizarRevisoes(valores) {
  const horimetro = numeroCampo(valores.horimetro);
  const ultima = numeroCampo(valores.ultima);
  const intervalo = Math.max(1, numeroCampo(valores.intervalo, 1));
  const proxima = ultima + intervalo;
  const restante = proxima - horimetro;

  let status = "ok";
  let texto = `Faltam ${numeroBr(restante, 0)} h para a próxima revisão.`;
  if (restante <= 0) {
    status = "evitar";
    texto = `Revisão vencida há ${numeroBr(Math.abs(restante), 0)} h. Pare a máquina e faça a manutenção.`;
  } else if (restante <= intervalo * 0.2) {
    status = "atencao";
    texto = `Revisão próxima: ${numeroBr(restante, 0)} h restantes. Agende a oficina.`;
  }

  $("ferramenta-resultado").innerHTML = chipsResultado([
    ["Máquina", estado.agroRevisaoTipo],
    ["Próxima revisão", `${numeroBr(proxima, 0)} h`],
    ["Horas restantes", `${numeroBr(restante, 0)} h`, true],
    ["Intervalo", `${numeroBr(intervalo, 0)} h`]
  ]);
  definirAviso(texto, status);
}

function atualizarGerenciador() {
  const talhoes = lerAgro(CHAVES_AGRO.talhoes, []).filter(Boolean);
  const total = talhoes.reduce((soma, talhao) => soma + (Number(talhao.area) || 0), 0);
  const porCultura = new Map();
  talhoes.forEach((talhao) => {
    const cultura = talhao.cultura || "Outro";
    const atual = porCultura.get(cultura) || { area: 0, talhoes: 0 };
    atual.area += Number(talhao.area) || 0;
    atual.talhoes += 1;
    porCultura.set(cultura, atual);
  });

  $("ferramenta-resultado").innerHTML = chipsResultado([
    ["Talhões", String(talhoes.length)],
    ["Área total", `${numeroBr(total, 1)} ha`, true],
    ["Culturas", String(porCultura.size)]
  ]);

  const lista = $("ferramenta-lista");
  if (!lista) return;
  if (!talhoes.length) {
    lista.innerHTML = `<p class="agro-vazio">Nenhum talhão cadastrado. Preencha acima e adicione o primeiro.</p>`;
    return;
  }

  const linhas = [...porCultura.entries()]
    .map(
      ([cultura, dados]) =>
        `<tr><td>${escaparHtml(cultura)}</td><td>${dados.talhoes}</td><td>${numeroBr(dados.area, 1)} ha</td></tr>`
    )
    .join("");

  lista.innerHTML = `<div class="agro-lista">${talhoes
    .map(
      (talhao) => `<div class="agro-item">
        <div class="cresce">
          <strong>${escaparHtml(talhao.nome)}</strong>
          <span>${escaparHtml(talhao.cultura)} · ${escaparHtml(talhao.estagio)} · ${numeroBr(talhao.area, 1)} ha</span>
        </div>
        <button type="button" data-acao-ferramenta="remover-talhao" data-id="${escaparHtml(talhao.id)}" aria-label="Remover ${escaparHtml(
          talhao.nome
        )}"><svg class="ico"><use href="#i-lixeira" /></svg></button>
      </div>`
    )
    .join("")}</div>
    <table class="agro-mini-tabela">
      <thead><tr><th>Cultura</th><th>Talhões</th><th>Área</th></tr></thead>
      <tbody>${linhas}</tbody>
    </table>`;
}

function atualizarEstoque() {
  const itens = lerAgro(CHAVES_AGRO.estoque, []).filter(Boolean);
  const valorTotal = itens.reduce((soma, item) => soma + (Number(item.quantidade) || 0) * (Number(item.preco) || 0), 0);
  const alertas = itens.filter((item) => Number(item.minimo) > 0 && Number(item.quantidade) <= Number(item.minimo));

  $("ferramenta-resultado").innerHTML = chipsResultado([
    ["Itens", String(itens.length)],
    ["Valor em estoque", moedaBr(valorTotal), true],
    ["Alertas de reposição", String(alertas.length)]
  ]);

  const lista = $("ferramenta-lista");
  if (!lista) return;
  if (!itens.length) {
    lista.innerHTML = `<p class="agro-vazio">Estoque vazio. Cadastre fertilizantes, sementes, defensivos e diesel.</p>`;
    return;
  }

  const categorias = new Map();
  itens.forEach((item) => {
    const categoria = item.categoria || "Outros";
    const atual = categorias.get(categoria) || { itens: 0, valor: 0 };
    atual.itens += 1;
    atual.valor += (Number(item.quantidade) || 0) * (Number(item.preco) || 0);
    categorias.set(categoria, atual);
  });

  const tabela = [...categorias.entries()]
    .map(
      ([categoria, dados]) =>
        `<tr><td>${escaparHtml(categoria)}</td><td>${dados.itens}</td><td>${moedaBr(dados.valor)}</td></tr>`
    )
    .join("");

  lista.innerHTML = `<div class="agro-lista">${itens
    .map((item) => {
      const alerta = Number(item.minimo) > 0 && Number(item.quantidade) <= Number(item.minimo);
      const valor = (Number(item.quantidade) || 0) * (Number(item.preco) || 0);
      return `<div class="agro-item">
        <div class="cresce">
          <strong>${escaparHtml(item.nome)}</strong>
          <span>${numeroBr(item.quantidade, 1)} ${escaparHtml(item.unidade)} · ${escaparHtml(
            item.categoria
          )} · mínimo ${numeroBr(item.minimo, 1)} ${escaparHtml(item.unidade)}</span>
        </div>
        <span class="valor">${moedaBr(valor)}</span>
        <span class="status-pill ${alerta ? "evitar" : "ok"}">${alerta ? "repor" : "ok"}</span>
        <button type="button" data-acao-ferramenta="remover-estoque" data-id="${escaparHtml(item.id)}" aria-label="Remover ${escaparHtml(
          item.nome
        )}"><svg class="ico"><use href="#i-lixeira" /></svg></button>
      </div>`;
    })
    .join("")}</div>
    <table class="agro-mini-tabela">
      <thead><tr><th>Categoria</th><th>Itens</th><th>Valor</th></tr></thead>
      <tbody>${tabela}</tbody>
    </table>`;
}

function atualizarPluviometro() {
  const leituras = lerAgro(CHAVES_AGRO.chuva, []).filter(Boolean);
  const limite = new Date();
  limite.setDate(limite.getDate() - 6);
  const corte = new Date(limite.getTime() - limite.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const soma7 = leituras.filter((leitura) => String(leitura.data) >= corte).reduce((soma, leitura) => soma + (Number(leitura.mm) || 0), 0);
  const api7 = Number(estado.agro?.acumuladoUltimos7DiasMm);
  const ultima = leituras[0];

  $("ferramenta-resultado").innerHTML = chipsResultado([
    ["Soma 7 dias", `${numeroBr(soma7, 1)} mm`, true],
    ["Leituras", String(leituras.length)],
    ["Open-Meteo 7 dias", Number.isFinite(api7) ? `${numeroBr(api7, 1)} mm` : "—"],
    ["Última leitura", ultima ? `${formatarDataCurta(ultima.data)} · ${numeroBr(ultima.mm, 1)} mm` : "—"]
  ]);

  if (Number.isFinite(api7)) {
    const diferenca = soma7 - api7;
    const tolerancia = Math.max(5, api7 * 0.25);
    if (Math.abs(diferenca) <= tolerancia) {
      definirAviso(`Pluviômetro e Open-Meteo estão próximos (diferença de ${numeroBr(diferenca, 1)} mm em 7 dias).`, "ok");
    } else {
      definirAviso(
        `Diferença de ${numeroBr(diferenca, 1)} mm em 7 dias entre o pluviômetro e o Open-Meteo. Confira o local da leitura.`,
        "atencao"
      );
    }
  } else {
    definirAviso("Consulte uma cidade no topo para comparar as leituras com o Open-Meteo.", "");
  }

  const lista = $("ferramenta-lista");
  if (!lista) return;
  if (!leituras.length) {
    lista.innerHTML = `<p class="agro-vazio">Nenhuma leitura registrada. Anote a chuva do pluviômetro para acompanhar o acumulado.</p>`;
    return;
  }

  lista.innerHTML = `<div class="agro-lista">${leituras
    .slice(0, 12)
    .map(
      (leitura) => `<div class="agro-item">
        <div class="cresce">
          <strong>${formatarDataCurta(leitura.data)} · ${numeroBr(leitura.mm, 1)} mm</strong>
          <span>${escaparHtml(leitura.obs || "Sem observação")}</span>
        </div>
        <button type="button" data-acao-ferramenta="remover-chuva" data-id="${escaparHtml(leitura.id)}" aria-label="Remover leitura"><svg class="ico"><use href="#i-lixeira" /></svg></button>
      </div>`
    )
    .join("")}</div>`;
}

function atualizarPorcentagem(valores) {
  const base = numeroCampo(valores.base);
  const percentual = numeroCampo(valores.percentual);
  const modo = valores.modo || "% do valor";
  const taxa = (base * percentual) / 100;
  let resultado = taxa;
  if (modo === "Acréscimo") resultado = base + taxa;
  else if (modo === "Desconto") resultado = base - taxa;

  $("ferramenta-resultado").innerHTML = chipsResultado([
    ["Resultado", numeroBr(resultado, 2), true],
    ["Percentual", `${numeroBr(percentual, 2)}%`],
    ["Base", numeroBr(base, 2)]
  ]);

  const formula =
    modo === "% do valor"
      ? `${numeroBr(base, 2)} × ${numeroBr(percentual, 2)}% = ${numeroBr(taxa, 2)}`
      : modo === "Acréscimo"
        ? `${numeroBr(base, 2)} + ${numeroBr(taxa, 2)} = ${numeroBr(resultado, 2)}`
        : `${numeroBr(base, 2)} − ${numeroBr(taxa, 2)} = ${numeroBr(resultado, 2)}`;
  definirAviso(`Cálculo: ${formula}`, "");
}

function adicionarTalhao() {
  const valores = lerCamposFerramenta();
  const talhoes = lerAgro(CHAVES_AGRO.talhoes, []).filter(Boolean);
  const area = numeroCampo(valores.area);
  if (area <= 0) {
    toast("Informe a área do talhão em hectares.");
    return;
  }
  const nome = String(valores.nome || "").trim() || `Talhão ${talhoes.length + 1}`;
  talhoes.push({
    id: idUnico(),
    nome,
    area,
    cultura: valores.cultura || "Soja",
    estagio: valores.estagio || "Desenvolvimento"
  });
  salvarAgro(CHAVES_AGRO.talhoes, talhoes);
  renderizarFerramentaAtual();
  toast("Talhão adicionado.");
}

function adicionarEstoque() {
  const valores = lerCamposFerramenta();
  const itens = lerAgro(CHAVES_AGRO.estoque, []).filter(Boolean);
  const nome = String(valores.nome || "").trim();
  const quantidade = numeroCampo(valores.quantidade);
  if (!nome) {
    toast("Informe o nome do insumo.");
    return;
  }
  if (quantidade < 0) {
    toast("A quantidade não pode ser negativa.");
    return;
  }
  itens.push({
    id: idUnico(),
    nome,
    categoria: valores.categoria || "Fertilizante",
    quantidade,
    unidade: valores.unidade || "kg",
    minimo: numeroCampo(valores.minimo),
    preco: numeroCampo(valores.preco)
  });
  salvarAgro(CHAVES_AGRO.estoque, itens);
  renderizarFerramentaAtual();
  toast("Insumo adicionado ao estoque.");
}

function adicionarLeituraChuva() {
  const valores = lerCamposFerramenta();
  const leituras = lerAgro(CHAVES_AGRO.chuva, []).filter(Boolean);
  const mm = numeroCampo(valores.mm);
  if (mm < 0) {
    toast("A leitura de chuva não pode ser negativa.");
    return;
  }
  leituras.push({
    id: idUnico(),
    data: valores.data || dataHojeIso(),
    mm,
    obs: String(valores.obs || "").trim()
  });
  leituras.sort((a, b) => String(b.data).localeCompare(String(a.data)));
  salvarAgro(CHAVES_AGRO.chuva, leituras);
  renderizarFerramentaAtual();
  toast("Leitura registrada.");
}

function tratarAcaoFerramenta(acao, id) {
  if (acao === "add-talhao") return adicionarTalhao();
  if (acao === "add-estoque") return adicionarEstoque();
  if (acao === "add-chuva") return adicionarLeituraChuva();
  if (acao === "registrar-revisao") {
    const valores = lerCamposFerramenta();
    const horimetro = numeroCampo(valores.horimetro);
    const mapa = maquinasAgro();
    mapa[estado.agroRevisaoTipo] = {
      horimetro,
      ultima: horimetro,
      intervalo: Math.max(1, numeroCampo(valores.intervalo, 1))
    };
    salvarAgro(CHAVES_AGRO.maquinas, mapa);
    const campoUltima = document.querySelector('#ferramenta-corpo [data-campo="ultima"]');
    if (campoUltima) campoUltima.value = horimetro;
    atualizarFerramenta();
    toast("Revisão registrada no horímetro atual.");
    return;
  }
  if (acao === "remover-talhao") {
    const talhoes = lerAgro(CHAVES_AGRO.talhoes, []).filter((talhao) => String(talhao.id) !== String(id));
    salvarAgro(CHAVES_AGRO.talhoes, talhoes);
    renderizarFerramentaAtual();
    return;
  }
  if (acao === "remover-estoque") {
    const itens = lerAgro(CHAVES_AGRO.estoque, []).filter((item) => String(item.id) !== String(id));
    salvarAgro(CHAVES_AGRO.estoque, itens);
    renderizarFerramentaAtual();
    return;
  }
  if (acao === "remover-chuva") {
    const leituras = lerAgro(CHAVES_AGRO.chuva, []).filter((leitura) => String(leitura.id) !== String(id));
    salvarAgro(CHAVES_AGRO.chuva, leituras);
    renderizarFerramentaAtual();
  }
}

/* ========================= Configurações ========================= */

function renderConfiguracoes() {
  if (!$("view-settings")) return;

  const temaAtual = document.documentElement.dataset.theme || "dark";
  $("select-tema").value = temaAtual;

  const nome = estado.usuario?.nome || "Visitante";
  $("settings-nome").textContent = nome;
  $("settings-email").textContent = estado.usuario?.email || "Modo local";
  preencherAvatar($("settings-avatar"), estado.usuario);

  const integracoes = estado.status?.integracoesEnv || {};
  const linhas = [
    ["Firebase Auth", Boolean(firebase) && Boolean(integracoes.firebaseConfigurado)],
    ["UnoRouter (chat)", Boolean(integracoes.unoRouterConfigurado)],
    ["Gemini Live (voz)", Boolean(integracoes.geminiLiveConfigurado)],
    ["ESPN Brasil (proxy)", Boolean(estado.status)],
    ["Open-Meteo", true]
  ];
  $("lista-provedores").innerHTML = linhas
    .map(
      ([nomeIntegracao, ativo]) =>
        `<li><span>${escaparHtml(nomeIntegracao)}</span><span class="badge ${ativo ? "on" : "off"}">${ativo ? "ativo" : "indisponível"}</span></li>`
    )
    .join("");
  $("servidor-url").textContent = estado.status?.url ? `Servidor: ${estado.status.url}` : "Servidor local";

  if ($("select-modelo-settings").options.length === 0) renderMenuModelos();
}

/* ========================= Perfil ========================= */

function preencherAvatar(elemento, perfil) {
  if (!elemento) return;
  elemento.innerHTML = "";
  if (perfil?.fotoUrl) {
    const img = document.createElement("img");
    img.src = perfil.fotoUrl;
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    elemento.appendChild(img);
  } else {
    elemento.textContent = iniciais(perfil?.nome);
  }
}

function renderPerfil() {
  const perfil = estado.usuario || {};
  const nome = perfil.nome || "Visitante";
  preencherAvatar($("avatar-usuario"), perfil);
  $("nome-usuario").textContent = nome;
  $("chat-user-name").textContent = nome.split(/\s+/)[0] || "Visitante";
  $("studio-user-name").textContent = nome.split(/\s+/)[0] || "Visitante";
  $("email-usuario").textContent = estado.local ? "Modo local" : perfil.email || "";
  renderConfiguracoes();
}

/* ========================= Estudos (card markdown) ========================= */

const MATERIAS_ESTUDO = [
  {
    area: "Exatas e Tecnologia",
    icone: "⚙️",
    itens: [
      "Matemática",
      "Física",
      "Química",
      "Estatística",
      "Cálculo Diferencial",
      "Geometria Analítica",
      "Álgebra Linear",
      "Lógica de Programação",
      "Banco de Dados",
      "Inteligência Artificial"
    ]
  },
  {
    area: "Linguagens e Redação",
    icone: "✍️",
    itens: [
      "Gramática",
      "Literatura Brasileira",
      "Interpretação de Texto",
      "Redação para o Enem",
      "Redação Dissertativa",
      "Argumentação",
      "Figuras de Linguagem",
      "Produção Textual",
      "Semântica e Estilística"
    ]
  },
  {
    area: "Humanas",
    icone: "🌍",
    itens: [
      "História do Brasil",
      "História Geral",
      "Geografia",
      "Geopolítica",
      "Filosofia",
      "Sociologia",
      "Atualidades",
      "Ciência Política",
      "Antropologia",
      "Economia"
    ]
  },
  {
    area: "Natureza e Saúde",
    icone: "🧬",
    itens: [
      "Biologia",
      "Genética",
      "Ecologia",
      "Anatomia Humana",
      "Fisiologia",
      "Saúde Pública",
      "Nutrição",
      "Microbiologia",
      "Bioquímica",
      "Educação Ambiental"
    ]
  },
  {
    area: "Agro",
    icone: "🌱",
    itens: [
      "Agronomia",
      "Ciência do Solo",
      "Fitossanidade",
      "Zootecnia",
      "Irrigação",
      "Máquinas Agrícolas",
      "Agricultura de Precisão",
      "Gestão Rural"
    ]
  },
  {
    area: "Gestão e Negócios",
    icone: "📈",
    itens: [
      "Administração",
      "Marketing",
      "Finanças",
      "Contabilidade",
      "Empreendedorismo",
      "Gestão de Projetos",
      "Logística",
      "Recursos Humanos",
      "Atendimento ao Cliente"
    ]
  },
  {
    area: "Concursos e Carreiras",
    icone: "🎯",
    itens: [
      "Direito Constitucional",
      "Direito Administrativo",
      "Português para Concursos",
      "Raciocínio Lógico",
      "Informática para Concursos",
      "Legislação",
      "Redação Oficial",
      "Técnicas de Prova"
    ]
  },
  {
    area: "Idiomas e Cultura",
    icone: "🗣️",
    itens: [
      "Inglês",
      "Espanhol",
      "Francês",
      "Alemão",
      "Italiano",
      "Libras",
      "Cultura Brasileira",
      "Artes Visuais",
      "Música"
    ]
  }
];

const TOTAL_MATERIAS_ESTUDO = MATERIAS_ESTUDO.reduce((soma, grupo) => soma + grupo.itens.length, 0);

const IMAGENS_ESTUDO = [
  "exatas",
  "linguagens",
  "humanas",
  "natureza",
  "agro",
  "gestao",
  "concursos",
  "idiomas"
];

function slugMateria(nome) {
  return String(nome)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

const materiasPorSlug = new Map();
for (const grupo of MATERIAS_ESTUDO) {
  for (const item of grupo.itens) materiasPorSlug.set(slugMateria(item), item);
}

function markdownCardEstudos() {
  const linhas = [
    "# 📚 Card de Estudos",
    "",
    `**${TOTAL_MATERIAS_ESTUDO} matérias** organizadas em ${MATERIAS_ESTUDO.length} áreas para montar planos, resumos e exercícios.`,
    "",
    "> Toque em qualquer matéria para abrir o chat com um pedido de plano de estudo, resumo e exercícios.",
    ""
  ];

  for (const grupo of MATERIAS_ESTUDO) {
    linhas.push(`## ${grupo.icone} ${grupo.area} · ${grupo.itens.length} matérias`, "");
    linhas.push(grupo.itens.map((item) => `[${item}](#estudo-${slugMateria(item)})`).join(" · "));
    linhas.push("");
  }

  linhas.push(
    "---",
    "",
    "**Como usar:** toque em uma matéria, diga seu nível (fundamental, médio, técnico ou superior) e peça mais exercícios. O WillIAn mantém o contexto da conversa para acompanhar sua trilha.",
    ""
  );
  return linhas.join("\n");
}

function renderCardEstudos() {
  const icones = ["#i-folha", "#i-porcento", "#i-livro", "#i-codigo", "#i-spark", "#i-nova", "#i-canvas", "#i-trofeu"];
  $("estudos-grid").innerHTML = MATERIAS_ESTUDO.map((grupo, indice) => {
    const chips = grupo.itens
      .map(
        (item) =>
          `<button type="button" class="study-sugestao" data-estudo="${slugMateria(item)}">${escaparHtml(item)}</button>`
      )
      .join("");
    return `<article class="study-card" data-study-search="${escaparHtml(`${grupo.area} ${grupo.itens.join(" ")}`.toLowerCase())}">
      <div class="study-art art-${indice}">
        <img src="/ASSETS/estudos/${IMAGENS_ESTUDO[indice]}.jpg" alt="" loading="lazy" decoding="async" />
        <div class="study-art-shade"></div>
        <span class="study-art-icon" aria-hidden="true"><svg class="ico"><use href="${icones[indice % icones.length]}" /></svg></span>
        <span class="study-art-label">TRILHA DE APRENDIZAGEM</span>
      </div>
      <div class="study-body">
        <div class="study-titulo"><strong>${escaparHtml(grupo.area)}</strong><span>${grupo.itens.length} matérias</span></div>
        <p class="study-description">Explore os temas, organize sua trilha e pratique com ajuda da IA.</p>
        <div class="study-chips">${chips}</div>
        <div class="study-card-footer"><span>Escolha um assunto para começar</span><svg class="ico"><use href="#i-chevron" /></svg></div>
      </div>
    </article>`;
  }).join("");
  $("estudos-total").textContent = `${TOTAL_MATERIAS_ESTUDO} matérias`;
  filtrarEstudos();
}

function filtrarEstudos() {
  const termo = normalizarBuscaNota($("estudos-busca").value);
  const cards = [...$("estudos-grid").querySelectorAll(".study-card")];
  let visiveis = 0;
  for (const card of cards) {
    const corresponde = normalizarBuscaNota(card.dataset.studySearch).includes(termo);
    card.hidden = !corresponde;
    if (corresponde) visiveis += 1;
  }
  $("estudos-total").textContent = termo ? `${visiveis} de ${TOTAL_MATERIAS_ESTUDO} matérias` : `${TOTAL_MATERIAS_ESTUDO} matérias`;
  $("estudos-sem-resultados").hidden = visiveis !== 0;
}

function pedirEstudo(slug) {
  if (slug === "musica") {
    mudarView("musica");
    return;
  }
  const materia = materiasPorSlug.get(slug);
  if (!materia) return;
  mudarView("chat");
  enviarMensagem(
    `Quero estudar ${materia}. Monte um plano com objetivos, tópicos essenciais em ordem de aprendizado, uma trilha de 7 dias, 3 exercícios com gabarito e como acompanhar meu progresso.`
  );
}

/* ========================= Aula de música ========================= */

// estado/dedos: 6ª corda → 1ª · 0 = solta · "x" = abafada · número = casa
const ACORDES_VIOLAO = [
  { nome: "Em", estado: [0, 2, 2, 0, 0, 0], dedos: [0, 2, 3, 0, 0, 0], nivel: "Muito fácil" },
  { nome: "E", estado: [0, 2, 2, 1, 0, 0], dedos: [0, 2, 3, 1, 0, 0], nivel: "Fácil" },
  { nome: "Am", estado: ["x", 0, 2, 2, 1, 0], dedos: [0, 0, 2, 3, 1, 0], nivel: "Fácil" },
  { nome: "C", estado: ["x", 3, 2, 0, 1, 0], dedos: [0, 3, 2, 0, 1, 0], nivel: "Fácil" },
  { nome: "A", estado: ["x", 0, 2, 2, 2, 0], dedos: [0, 0, 1, 2, 3, 0], nivel: "Médio" },
  { nome: "G", estado: [3, 2, 0, 0, 0, 3], dedos: [2, 1, 0, 0, 0, 3], nivel: "Médio" },
  { nome: "D", estado: ["x", "x", 0, 2, 3, 2], dedos: [0, 0, 0, 1, 3, 2], nivel: "Fácil" },
  { nome: "Dm", estado: ["x", "x", 0, 2, 3, 1], dedos: [0, 0, 0, 2, 3, 1], nivel: "Médio" },
  { nome: "E7", estado: [0, 2, 0, 1, 0, 0], dedos: [0, 2, 0, 1, 0, 0], nivel: "Fácil" },
  { nome: "D7", estado: ["x", "x", 0, 2, 1, 2], dedos: [0, 0, 0, 2, 1, 3], nivel: "Fácil" },
  { nome: "A7", estado: ["x", 0, 2, 0, 2, 0], dedos: [0, 0, 1, 0, 3, 0], nivel: "Médio" },
  { nome: "C7", estado: ["x", 3, 2, 3, 1, 0], dedos: [0, 3, 2, 4, 1, 0], nivel: "Médio" }
];

const RITMOS_INICIANTE = [
  {
    nome: "Balada (4/4) — comece por esta",
    linhas: [
      "1      e    2      e    3      e    4      e",
      "↓      ·    ↓      ↑    ↑      ↓    ↑      ·"
    ],
    dica: "A batida mais comum em músicas lentas. Palhetada leve e pulso constante."
  },
  {
    nome: "Pop (4/4)",
    linhas: [
      "1      e    2      e    3      e    4      e",
      "↓      ·    ↓      ↑    ·      ↓    ↑      ·"
    ],
    dica: "Base do pop e do rock leve. A mão continua descendo no vazio para não perder o tempo."
  },
  {
    nome: "Valsa / modão (3/4)",
    linhas: ["1      2      3", "↓      ↓      ↑"],
    dica: "Três tempos por compasso: grave, grave e agudo. Boa para as primeiras trocas de acorde."
  }
];

function linhaCasas(acorde) {
  return acorde.estado.map((valor) => (valor === "x" ? "x" : String(valor))).join(" · ");
}

function tabelaAcordes(lista) {
  const linhas = ["| Acorde | 6ª → 1ª | Nível |", "| --- | --- | --- |"];
  for (const nome of lista) {
    const acorde = ACORDES_VIOLAO.find((a) => a.nome === nome);
    if (acorde) linhas.push(`| **${acorde.nome}** | ${linhaCasas(acorde)} | ${acorde.nivel} |`);
  }
  return linhas;
}

function diagramaAcorde(acorde) {
  const xInicio = 20;
  const passoString = 17.2;
  const xFim = xInicio + 5 * passoString;
  const yNut = 40;
  const passoTraste = 22;
  const yBase = yNut + 5 * passoTraste;
  const yMarcador = yNut - 9;

  const cordas = [];
  for (let i = 0; i < 6; i++) {
    const x = (xInicio + i * passoString).toFixed(1);
    cordas.push(`<line class="acorde-grade" x1="${x}" y1="${yNut}" x2="${x}" y2="${yBase}"/>`);
  }

  const trastes = [];
  for (let f = 1; f <= 5; f++) {
    const y = yNut + f * passoTraste;
    trastes.push(`<line class="acorde-grade" x1="${xInicio}" y1="${y}" x2="${xFim.toFixed(1)}" y2="${y}"/>`);
  }

  const marcadores = [];
  acorde.estado.forEach((valor, indice) => {
    const x = (xInicio + indice * passoString).toFixed(1);
    if (valor === "x") {
      marcadores.push(`<text class="acorde-abafada" x="${x}" y="${yMarcador}" text-anchor="middle">×</text>`);
      return;
    }
    if (valor === 0) {
      marcadores.push(`<text class="acorde-solta" x="${x}" y="${yMarcador}" text-anchor="middle">○</text>`);
      return;
    }
    const y = yNut + (valor - 0.5) * passoTraste;
    marcadores.push(`<circle class="acorde-bolinha" cx="${x}" cy="${y}" r="8.5"/>`);
    const dedo = acorde.dedos[indice];
    if (dedo) {
      marcadores.push(`<text class="acorde-dedo" x="${x}" y="${y + 3.4}" text-anchor="middle">${dedo}</text>`);
    }
  });

  return `<figure class="acorde-card">
    <figcaption>${acorde.nome}</figcaption>
    <svg viewBox="0 0 112 162" role="img" aria-label="Diagrama do acorde ${acorde.nome}">
      <line class="acorde-pestana" x1="${xInicio}" y1="${yNut}" x2="${xFim.toFixed(1)}" y2="${yNut}"/>
      ${trastes.join("")}
      ${cordas.join("")}
      ${marcadores.join("")}
    </svg>
  </figure>`;
}

function acordesUsadosNaMusica(dados) {
  const todos = [];
  const conhecidos = [];
  for (const nome of Array.isArray(dados.acordes) ? dados.acordes : []) {
    const limpo = String(nome).trim();
    if (!limpo || todos.includes(limpo)) continue;
    todos.push(limpo);
    const base = limpo.split("/")[0];
    const conhecido = ACORDES_VIOLAO.find((a) => a.nome.toLowerCase() === base.toLowerCase());
    if (conhecido && !conhecidos.includes(conhecido.nome)) conhecidos.push(conhecido.nome);
  }
  return { todos, conhecidos };
}

function secaoAcordesHtml(dados) {
  const { conhecidos } = acordesUsadosNaMusica(dados);
  const partes = [];
  if (conhecidos.length) {
    partes.push(`<h3 class="acordes-subtitulo">Acordes desta música</h3>`);
    partes.push(
      `<div class="acordes-grid">${conhecidos
        .map((nome) => diagramaAcorde(ACORDES_VIOLAO.find((a) => a.nome === nome)))
        .join("")}</div>`
    );
  }
  partes.push(`<h3 class="acordes-subtitulo">Os 12 acordes do iniciante</h3>`);
  partes.push(`<div class="acordes-grid">${ACORDES_VIOLAO.map(diagramaAcorde).join("")}</div>`);
  return partes.join("");
}

function mdCabecalhoAula(dados) {
  const linhas = [];
  linhas.push(`# Aula de violão — ${String(dados.titulo || "").trim()}`, "");
  linhas.push(
    `**Artista:** ${String(dados.artista || "").trim()} · **Nível:** iniciante · **Fonte:** ${String(dados.fonte || "Cifra Club")}`,
    ""
  );
  linhas.push("> Afinação padrão: **E · A · D · G · B · E** — da 6ª corda (a mais grossa) para a 1ª.", "");
  linhas.push("## 1. Acordes do iniciante", "");
  linhas.push(
    "Cada diagrama mostra as 6 cordas (E A D G B E, da grossa para a fina) e as 5 primeiras casas. Bolinha com número = dedo: **1** indicador · **2** médio · **3** anelar · **4** mínimo. `○` corda solta · `×` corda abafada.",
    ""
  );
  return linhas.join("\n");
}

function mdAcordesTabela(dados) {
  const { todos, conhecidos } = acordesUsadosNaMusica(dados);
  const linhas = [];
  linhas.push(...tabelaAcordes(ACORDES_VIOLAO.map((a) => a.nome)), "");
  if (todos.length) {
    linhas.push("### Acordes desta música", "");
    linhas.push(todos.map((nome) => `**${nome}**`).join(" · "), "");
  }
  if (conhecidos.length) {
    linhas.push("Como montar cada um:", "");
    linhas.push(...tabelaAcordes(conhecidos), "");
  }
  return linhas.join("\n");
}

function mdRitmoAula() {
  const linhas = [];
  linhas.push("## 2. Ritmo em flechas", "");
  linhas.push(
    "Conte em voz alta **1 e 2 e 3 e 4 e** enquanto toca. `↓` = palhetada para baixo · `↑` = para cima · `·` = pausa (a mão passa no ar).",
    ""
  );
  for (const ritmo of RITMOS_INICIANTE) {
    linhas.push(`### ${ritmo.nome}`, "");
    linhas.push("```ritmo", ...ritmo.linhas, "```", "");
    linhas.push(ritmo.dica, "");
  }
  return linhas.join("\n");
}

function mdRestoAula(dados) {
  const cifra = String(dados.cifra || "").trim();
  const letra = String(dados.letra || "").trim();
  const linhas = [];

  linhas.push("## 3. Cifra e letra", "");
  if (cifra) {
    linhas.push("Acordes alinhados sobre a letra — toque cada acorde no momento em que ele aparece:", "");
    linhas.push("```cifra", cifra, "```", "");
    if (dados.urlCifra) linhas.push(`Cifra completa no [Cifra Club](${dados.urlCifra}).`, "");
  } else {
    linhas.push("Não encontrei a cifra desta música, mas a letra serve para treinar o ritmo:", "");
    linhas.push("```letra", letra, "```", "");
  }

  linhas.push("## 4. Plano de prática — 15 minutos", "");
  linhas.push(
    "- **3 min** — troque os acordes da música devagar, sem ritmo, conferindo cada corda.",
    "- **4 min** — toque o ritmo das flechas nas cordas abafadas, contando 1 e 2 e 3 e 4 e.",
    "- **6 min** — junte ritmo e cifra a 60 BPM, uma parte da música por vez.",
    "- **2 min** — toque do início ao fim sem parar; erros tudo bem, o tempo manda.",
    ""
  );

  linhas.push("## 5. Dicas de iniciante", "");
  linhas.push(
    "- Aperte a corda perto do traste, com a ponta do dedo em pé.",
    "- Troque de acorde no **último tempo** do compasso, não no primeiro.",
    "- Corda que não soa? Ajuste a ponta do dedo e relaxe o pulso.",
    "- 15 minutos por dia vencem 2 horas de uma vez por semana.",
    ""
  );

  linhas.push("---", "", "**WillIAn · W3Labs** — aula gerada com cifra do Cifra Club e letra do Lyrics.ovh.");
  return linhas.join("\n");
}

function montarMarkdownAula(dados) {
  return [mdCabecalhoAula(dados), mdAcordesTabela(dados), mdRitmoAula(), mdRestoAula(dados)].join("\n\n");
}

function renderizarAulaHtml(dados) {
  return (
    renderizarMarkdown(mdCabecalhoAula(dados)) +
    secaoAcordesHtml(dados) +
    renderizarMarkdown(mdRitmoAula() + "\n\n" + mdRestoAula(dados))
  );
}

let markdownAulaAtual = "";
let ultimaAulaMusica = null;

async function buscarMusicasAula(termo) {
  const resultados = $("musica-resultados");
  const wrap = $("musica-aula-wrap");
  wrap.hidden = true;
  resultados.hidden = false;
  resultados.innerHTML = `<p class="musica-status">Buscando músicas…</p>`;

  try {
    const resposta = await fetch(`/api/musica/buscar?q=${encodeURIComponent(termo)}`);
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) throw new Error(dados.erro || "A busca de músicas falhou.");
    const lista = Array.isArray(dados.resultados) ? dados.resultados : [];
    if (!lista.length) {
      resultados.innerHTML = `<p class="musica-status">Nenhuma música encontrada. Tente o nome do artista.</p>`;
      return;
    }
    resultados.innerHTML = lista
      .map(
        (item) => `<button type="button" class="musica-resultado" role="listitem"
          data-artista="${escaparHtml(item.artista)}" data-titulo="${escaparHtml(item.titulo)}">
          <strong>${escaparHtml(item.titulo)}</strong>
          <span>${escaparHtml(item.artista)}</span>
        </button>`
      )
      .join("");
  } catch (erro) {
    resultados.innerHTML = `<p class="musica-status erro">${escaparHtml(erro.message)}</p>`;
  }
}

async function abrirAulaMusica(artista, titulo) {
  const wrap = $("musica-aula-wrap");
  const alvo = $("musica-aula");
  const fonte = $("musica-aula-fonte");
  wrap.hidden = false;
  fonte.textContent = `Preparando aula de ${titulo}…`;
  alvo.innerHTML = `<p class="musica-status">Buscando cifra e letra…</p>`;

  try {
    const resposta = await fetch(
      `/api/musica/aula?artista=${encodeURIComponent(artista)}&titulo=${encodeURIComponent(titulo)}`
    );
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) throw new Error(dados.erro || "Não foi possível montar a aula.");
    markdownAulaAtual = montarMarkdownAula(dados);
    ultimaAulaMusica = dados;
    fonte.textContent = `${dados.titulo} · ${dados.artista} · ${dados.fonte}`;
    alvo.innerHTML = renderizarAulaHtml(dados);
    alvo.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (erro) {
    markdownAulaAtual = "";
    fonte.textContent = "";
    alvo.innerHTML = `<p class="musica-status erro">${escaparHtml(erro.message)}</p>`;
  }
}

/* ========================= Voz ========================= */

let falanteAtual = "";
let mudo = false;
let timerVoz = null;
let inicioVoz = 0;

const rotulosVoz = {
  "solicitando-microfone": "Aguardando permissão do microfone…",
  "solicitando-token": "Preparando sessão de voz…",
  "abrindo-sessao": "Abrindo canal com o Gemini…",
  conectado: "Ouvindo — fale à vontade.",
  falando: "WillIAn está falando…",
  encerrado: "Conversa encerrada."
};

function statusVoz(texto, erro = false) {
  const elemento = $("voz-status");
  elemento.textContent = texto;
  elemento.classList.toggle("erro", erro);
}

function formatarTempoVoz(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutos = String(Math.floor(total / 60)).padStart(2, "0");
  const segundos = String(total % 60).padStart(2, "0");
  return `${minutos}:${segundos}`;
}

function iniciarTimerVoz() {
  pararTimerVoz();
  inicioVoz = Date.now();
  $("voz-timer").textContent = "00:00";
  timerVoz = setInterval(() => {
    $("voz-timer").textContent = formatarTempoVoz(Date.now() - inicioVoz);
  }, 1000);
}

function pararTimerVoz() {
  if (timerVoz) clearInterval(timerVoz);
  timerVoz = null;
}

function definirNivelVoz(nivel) {
  if (mudo) nivel = 0;
  const medidor = $("voz-medidor");
  const barras = Array.from(medidor.children);
  const forca = Math.min(1, Math.max(0, Number(nivel) * 7));
  medidor.classList.toggle("ativo", forca > 0.05);
  const meio = (barras.length - 1) / 2;
  barras.forEach((barra, indice) => {
    const centro = 1 - Math.abs(indice - meio) / (meio || 1);
    const altura = 5 + forca * 24 * (0.4 + centro * 0.6) * (0.75 + Math.random() * 0.5);
    barra.style.height = `${Math.round(altura)}px`;
  });
}

function definirFalanteVoz(falante) {
  const orb = $("orb-voz");
  orb.classList.toggle("falando", falante === "willian");
  if (!estado.voz?.estaConectado?.()) return;
  if (falante === "willian") {
    statusVoz(rotulosVoz.falando);
  } else if (mudo) {
    statusVoz("Microfone silenciado. Toque em Ativar som para falar.");
  } else {
    statusVoz(rotulosVoz.conectado);
  }
}

function atualizarBadgeVoz(sessao) {
  const nome =
    sessao?.displayName ||
    estado.status?.integracoesEnv?.geminiLiveModeloNome ||
    estado.status?.integracoesEnv?.geminiLiveModel ||
    "Gemini Live";
  $("voz-modelo").textContent = sessao?.voice ? `${nome} · ${sessao.voice}` : nome;
}

function transcricaoVoz({ tipo, texto }) {
  if (!texto) return;
  const caixa = $("voz-transcript");
  if (tipo === falanteAtual && caixa.lastElementChild) {
    caixa.lastElementChild.append(texto);
  } else {
    const linha = document.createElement("span");
    const rotulo = document.createElement("strong");
    rotulo.textContent = `${tipo === "usuario" ? "Você" : "WillIAn"}: `;
    linha.appendChild(rotulo);
    linha.append(texto);
    caixa.appendChild(linha);
    falanteAtual = tipo;
  }
  while (caixa.childElementCount > 8) caixa.firstElementChild.remove();
  caixa.scrollTop = caixa.scrollHeight;
}

function finalizarVoz() {
  estado.voz = null;
  estado.vozIniciando = false;
  mudo = false;
  saudacaoProfessorFeita = false;
  pararTimerVoz();
  $("orb-voz").classList.remove("ativo", "falando");
  $("voz-medidor").classList.remove("ativo");
  Array.from($("voz-medidor").children).forEach((barra) => {
    barra.style.height = "";
  });
  $("btn-mudo").classList.remove("mudo-ativo");
  $("btn-mudo-texto").textContent = "Silenciar";
}

let saudacaoProfessorFeita = false;

function saudarProfessorViolao() {
  if (saudacaoProfessorFeita || !estado.voz) return;
  saudacaoProfessorFeita = true;
  try {
    estado.voz.enviarTexto(
      "Comece a aula cumprimentando e pedindo para eu tocar o primeiro acorde da música."
    );
  } catch {
    saudacaoProfessorFeita = false;
  }
}

function ativarModoEstudioNoChat(chave) {
  const meta = ESTUDIO_TOOLS[chave];
  if (!meta) return;
  estado.estudioChatModo = chave;
  estado.estudioTool = chave;
  mudarView("chat");
  const input = $("input-prompt");
  if (input) {
    input.placeholder = meta.placeholder || "Pergunte qualquer coisa…";
    let pill = $("chat-modo-ativo");
    if (!pill && input.parentElement) {
      pill = document.createElement("div");
      pill.id = "chat-modo-ativo";
      pill.className = "chat-modo-ativo";
      pill.innerHTML = `<span id="chat-modo-nome"></span><button type="button" id="btn-limpar-modo-chat" aria-label="Remover modo">&times;</button>`;
      input.parentElement.insertBefore(pill, input);
      $("btn-limpar-modo-chat")?.addEventListener("click", desativarModoEstudioNoChat);
    }
    if (pill) {
      $("chat-modo-nome").textContent = meta.chip;
      pill.hidden = false;
    }
    input.focus();
  }
}

function desativarModoEstudioNoChat() {
  estado.estudioChatModo = "";
  const pill = $("chat-modo-ativo");
  if (pill) pill.hidden = true;
  const input = $("input-prompt");
  if (input) input.placeholder = "Pergunte qualquer coisa…";
}

async function abrirVoz(opcoes = {}) {
  if (estado.voz || estado.vozIniciando) return;
  if (!vozDisponivelNoNavegador()) {
    toast("Este navegador não suporta voz em tempo real.");
    return;
  }

  const modoViolao = opcoes.modo === "violao";
  const modoEntrevista = opcoes.modo === "entrevista";
  estado.vozIniciando = true;
  falanteAtual = "";
  saudacaoProfessorFeita = false;
  $("voz-titulo").textContent = modoViolao
    ? "WillIAn · Aula de violão"
    : modoEntrevista
      ? `Entrevista · ${opcoes.contexto?.cargo || "Simulação"}`
      : "WillIAn Voz";
  $("voice-overlay").classList.toggle("modo-violao", modoViolao);
  $("voice-overlay").classList.toggle("modo-entrevista", modoEntrevista);
  if ($("form-voz-entrevista")) $("form-voz-entrevista").hidden = !modoEntrevista;
  document.querySelectorAll("#voz-modos .voice-mode-btn").forEach((btn) => {
    const ativo = btn.dataset.vozModo === (modoEntrevista ? "entrevista" : "livre");
    btn.classList.toggle("active", ativo);
    btn.setAttribute("aria-selected", String(ativo));
  });
  $("voz-transcript").innerHTML = "";
  $("input-voz-texto").value = "";
  $("voice-overlay").hidden = false;
  $("orb-voz").classList.add("ativo");
  atualizarBadgeVoz();
  iniciarTimerVoz();
  statusVoz(
    modoViolao
      ? "Preparando o microfone para ouvir seu violão…"
      : modoEntrevista
        ? "Preparando microfone para a entrevista…"
        : "Preparando microfone…"
  );
  atualizarVisibilidade();

  try {
    estado.voz = await iniciarVozAoVivo({
      modo: opcoes.modo || "",
      contexto: opcoes.contexto || null,
      onStatus: (situacao, detalhe, sessao) => {
        if (situacao === "erro") {
          statusVoz(detalhe || "Falha na conversa de voz.", true);
          $("orb-voz").classList.remove("ativo", "falando");
        } else if (situacao === "conectado") {
          atualizarBadgeVoz(sessao);
          if (modoViolao) {
            statusVoz("Ouvindo o violão — toque um acorde perto do microfone.");
            saudarProfessorViolao();
          } else if (modoEntrevista) {
            statusVoz("Entrevista iniciada — responda pelo microfone.");
            estado.voz?.enviarTexto("Olá, estou pronto(a) para começar a entrevista.");
          } else {
            statusVoz(rotulosVoz.conectado);
          }
          $("orb-voz").classList.add("ativo");
        } else {
          statusVoz(rotulosVoz[situacao] || "Conectando a voz…");
        }
      },
      onTranscricao: transcricaoVoz,
      onNivel: definirNivelVoz,
      onFalante: definirFalanteVoz,
      onEncerrar: () => {
        $("orb-voz").classList.remove("ativo", "falando");
        statusVoz("Conversa encerrada. Feche e abra novamente para falar de novo.");
        finalizarVoz();
      }
    });
  } catch (erro) {
    statusVoz(erro?.message || "Não foi possível iniciar a voz.", true);
    $("orb-voz").classList.remove("ativo", "falando");
    estado.vozIniciando = false;
    pararTimerVoz();
  }
}

function enviarTextoVoz(texto) {
  const limpo = String(texto || "").trim();
  if (!limpo) return false;
  if (!estado.voz) {
    toast("Inicie a conversa por voz primeiro.");
    return false;
  }
  try {
    estado.voz.enviarTexto(limpo);
    return true;
  } catch (erro) {
    toast(erro?.message || "Não foi possível enviar o texto para a voz.");
    return false;
  }
}

function fecharVoz() {
  estado.voz?.encerrar("fechado-pelo-usuario");
  finalizarVoz();
  $("voice-overlay").hidden = true;
  atualizarVisibilidade();
}

/* ========================= Sidebar mobile ========================= */

function abrirSidebarMobile() {
  $("sidebar").classList.add("open");
  $("sidebar-backdrop").hidden = false;
}

function fecharSidebarMobile() {
  $("sidebar").classList.remove("open");
  $("sidebar-backdrop").hidden = true;
}

function aplicarSidebarMinimizada(minimizada, persistir = true) {
  $("sidebar").classList.toggle("minimizada", minimizada);
  const botao = $("btn-retrair-sidebar");
  if (botao) {
    const rotulo = minimizada ? "Expandir menu" : "Minimizar menu";
    botao.setAttribute("aria-expanded", String(!minimizada));
    botao.title = rotulo;
    botao.setAttribute("aria-label", rotulo);
  }
  if (persistir) localStorage.setItem("willian_sidebar_min", minimizada ? "1" : "0");
}

/* ========================= Auth ========================= */

function lerPerfilLocal() {
  try {
    return JSON.parse(localStorage.getItem("willian_perfil_local") || "null");
  } catch {
    return null;
  }
}

function iniciarApp(perfil, local) {
  if (estado.appIniciado) return;
  estado.appIniciado = true;
  estado.usuario = perfil;
  estado.local = local;

  aplicarCor(localStorage.getItem("willian_cor") || "azul", false);
  aplicarTema(
    localStorage.getItem("willian_tema") ||
      (window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark"),
    false
  );
  aplicarSidebarMinimizada(localStorage.getItem("willian_sidebar_min") === "1", false);

  carregarConversas();
  carregarBiblioteca();
  renderPerfil();
  renderHistorico();
  renderLigas();
  atualizarNav();
  atualizarVisibilidade();
  atualizarBotaoEnviar();

  carregarModelos().then(carregarStatus);
}

async function iniciarFluxoAuth() {
  const perfilLocal = lerPerfilLocal();

  if (!firebase) {
    if (perfilLocal) iniciarApp(perfilLocal, true);
    else window.location.replace("/login");
    return;
  }

  try {
    firebase.observarSessao((usuario) => {
      if (estado.appIniciado) return;
      if (usuario) {
        localStorage.removeItem("willian_perfil_local");
        iniciarApp(
          {
            uid: usuario.uid,
            nome: usuario.displayName || (usuario.email ? usuario.email.split("@")[0] : "Usuário"),
            email: usuario.email || "",
            fotoUrl: usuario.photoURL || ""
          },
          false
        );
      } else if (perfilLocal) {
        iniciarApp(perfilLocal, true);
      } else {
        window.location.replace("/login");
      }
    });
  } catch {
    if (perfilLocal) iniciarApp(perfilLocal, true);
    else window.location.replace("/login");
  }
}

async function sair() {
  try {
    if (!estado.local && firebase) await firebase.sairDaConta();
  } catch {
    /* segue para o login mesmo assim */
  }
  localStorage.removeItem("willian_perfil_local");
  window.location.href = "/login";
}

/* ========================= Estúdio IA ========================= */

const ESTUDIO_TOOLS = {
  imagens: {
    chip: "Imagens",
    titulo: "Criar imagens",
    subtitulo: "Gere com modelos gratuitos ou escolha Nano Banana, que exige chave própria e pode gerar cobrança.",
    placeholder: "Descreva sua imagem",
    icone: "#i-imagem",
    tipo: "imagem",
    opcoes: [
      {
        id: "proporcao",
        rotulo: "Proporção",
        icone: "#i-proporcao",
        padrao: "quadrado",
        valores: [
          ["quadrado", "1:1"],
          ["paisagem", "16:9"],
          ["retrato", "9:16"],
          ["classico", "4:3"]
        ]
      },
      {
        id: "formato",
        rotulo: "Estilo",
        icone: "#i-formato",
        padrao: "fotorrealista",
        valores: [
          ["fotorrealista", "Fotorrealista"],
          ["ilustracao", "Ilustração"],
          ["minimalista", "Minimalista"],
          ["anime", "Anime"],
          ["3d", "3D"],
          ["cinematografico", "Cinematográfico"]
        ]
      },
      {
        id: "qualidade",
        rotulo: "Qualidade",
        icone: "#i-spark",
        padrao: "alta",
        valores: [
          ["padrao", "Padrão"],
          ["alta", "Alta"]
        ]
      },
      {
        id: "variacao",
        rotulo: "Variação",
        icone: "#i-atualizar",
        padrao: "equilibrada",
        valores: [
          ["fiel", "Fiel ao prompt"],
          ["equilibrada", "Equilibrada"],
          ["criativa", "Mais criativa"]
        ]
      }
    ],
    exemplos: [
      { rotulo: "Campo", prompt: "Drone sobrevoando uma lavoura ao amanhecer, luz dourada, ultra detalhado", imagem: "/ASSETS/estudos/agro.jpg" },
      { rotulo: "Geometria", prompt: "Formas geométricas neon flutuando no escuro, vidro translúcido, render 3D", imagem: "/ASSETS/estudos/exatas.jpg" },
      { rotulo: "Mundo", prompt: "Globo terrestre esculpido em mármore entre colunas gregas, luz dramática", imagem: "/ASSETS/estudos/humanas.jpg" },
      { rotulo: "Idiomas", prompt: "Planeta Terra com balões de fala coloridos e monumentos do mundo, estilo 3D", imagem: "/ASSETS/estudos/idiomas.jpg" },
      { rotulo: "Crescimento", prompt: "Gráfico de barras de vidro dourado em alta com moedas flutuando, fundo escuro", imagem: "/ASSETS/estudos/gestao.jpg" },
      { rotulo: "Vida", prompt: "Hélice de DNA verde com folhas e células, macro científico, brilho suave", imagem: "/ASSETS/estudos/natureza.jpg" },
      { rotulo: "Meta", prompt: "Alvo de dardos com chapéu de formatura e livros, render 3D vibrante", imagem: "/ASSETS/estudos/concursos.jpg" }
    ]
  },
  codigo: {
    chip: "Código",
    titulo: "Criar código",
    subtitulo: "Descreva o que quer criar ou anexe arquivos para revisar. O resultado aparece aqui mesmo.",
    placeholder: "Descreva o que criar ou peça para revisar os arquivos anexados",
    icone: "#i-codigo",
    tipo: "codigo",
    opcoes: [
      {
        id: "linguagem",
        rotulo: "Linguagem",
        icone: "#i-codigo",
        padrao: "javascript",
        valores: [
          ["javascript", "JavaScript"],
          ["python", "Python"],
          ["html", "HTML/CSS"],
          ["typescript", "TypeScript"],
          ["sql", "SQL"],
          ["auto", "Auto"]
        ]
      },
      {
        id: "tarefa",
        rotulo: "Tarefa",
        icone: "#i-spark",
        padrao: "criar",
        valores: [
          ["criar", "Criar do zero"],
          ["refatorar", "Refatorar"],
          ["explicar", "Explicar"],
          ["corrigir", "Corrigir bugs"]
        ]
      }
    ],
    exemplos: [
      { rotulo: "Landing page", sub: "Página moderna de vendas", prompt: "Crie uma landing page moderna e responsiva para um serviço de consultoria, com hero, benefícios, depoimentos e CTA." },
      { rotulo: "API REST", sub: "Node.js + Express", prompt: "Crie uma API REST em Node.js com Express para cadastro de tarefas, com rotas CRUD, validação e tratamento de erros." },
      { rotulo: "Jogo da velha", sub: "HTML, CSS e JS", prompt: "Crie um jogo da velha completo em HTML, CSS e JavaScript, com placar e botão de reiniciar." },
      { rotulo: "SQL", sub: "Consultas e relatórios", prompt: "Escreva consultas SQL para listar vendas por mês, clientes mais ativos e ticket médio, com explicações." }
    ]
  },
  tradutor: {
    chip: "Tradutor",
    titulo: "Traduzir textos",
    subtitulo: "Cole o texto e escolha o idioma. A tradução mantém o tom e a formatação.",
    placeholder: "Cole o texto que deseja traduzir",
    icone: "#i-tradutor",
    tipo: "texto",
    opcoes: [
      {
        id: "origem",
        rotulo: "Idioma de origem",
        icone: "#i-externo",
        padrao: "detectar",
        valores: [
          ["detectar", "Detectar"],
          ["portugues", "Português"],
          ["ingles", "Inglês"],
          ["espanhol", "Espanhol"],
          ["frances", "Francês"],
          ["alemao", "Alemão"]
        ]
      },
      {
        id: "idioma",
        rotulo: "Idioma de destino",
        icone: "#i-externo",
        padrao: "portugues",
        valores: [
          ["portugues", "Português"],
          ["ingles", "Inglês"],
          ["espanhol", "Espanhol"],
          ["frances", "Francês"],
          ["alemao", "Alemão"]
        ]
      },
      {
        id: "registro",
        rotulo: "Tom",
        icone: "#i-livro",
        padrao: "natural",
        valores: [
          ["natural", "Natural"],
          ["formal", "Formal"],
          ["tecnico", "Técnico"]
        ]
      }
    ],
    exemplos: [
      { rotulo: "E-mail", sub: "Português → inglês", prompt: "Prezados, gostaria de solicitar um orçamento para o fornecimento de insumos agrícolas em 2027." },
      { rotulo: "Artigo", sub: "Trecho acadêmico", prompt: "A evapotranspiração de referência (ET0) representa a perda de água de uma superfície de referência e orienta o manejo da irrigação." },
      { rotulo: "Legenda", sub: "Post para redes", prompt: "Novo episódio no ar! Hoje falamos sobre tecnologia no campo e produtividade." },
      { rotulo: "Currículo", sub: "Resumo profissional", prompt: "Analista de dados com 5 anos de experiência em dashboards, automação de relatórios e modelagem preditiva." }
    ]
  },
  reescritor: {
    chip: "Reescritor",
    titulo: "Reescrever textos",
    subtitulo: "Mude o tom, encurte ou detalhe mantendo o significado original.",
    placeholder: "Cole o texto que deseja reescrever",
    icone: "#i-nova",
    tipo: "texto",
    opcoes: [
      {
        id: "tom",
        rotulo: "Tom",
        icone: "#i-nova",
        padrao: "profissional",
        valores: [
          ["profissional", "Profissional"],
          ["casual", "Casual"],
          ["persuasivo", "Persuasivo"],
          ["conciso", "Conciso"],
          ["academico", "Acadêmico"]
        ]
      },
      {
        id: "tamanho",
        rotulo: "Tamanho",
        icone: "#i-formato",
        padrao: "equilibrado",
        valores: [
          ["mais-curto", "Mais curto"],
          ["equilibrado", "Equilibrado"],
          ["mais-detalhado", "Mais detalhado"]
        ]
      }
    ],
    exemplos: [
      { rotulo: "Deixe formal", sub: "E-mail profissional", prompt: "Oi, preciso que você me mande o relatório até amanhã, valeu!" },
      { rotulo: "Mais curto", sub: "Resumo direto", prompt: "Gostaria de informar que, devido a ajustes internos, o prazo de entrega foi alterado para a próxima sexta-feira." },
      { rotulo: "Mais persuasivo", sub: "Texto de vendas", prompt: "Nosso software ajuda empresas a organizar tarefas e reduzir atrasos." },
      { rotulo: "Para redes", sub: "Post leve", prompt: "Estamos lançando uma nova funcionalidade de relatórios automáticos no aplicativo." }
    ]
  },
  resumidor: {
    chip: "Resumidor",
    titulo: "Resumir textos",
    subtitulo: "Transforme textos longos em tópicos, parágrafos ou uma tabela objetiva.",
    placeholder: "Cole o texto que deseja resumir",
    icone: "#i-resumo",
    tipo: "texto",
    opcoes: [
      {
        id: "formato",
        rotulo: "Formato",
        icone: "#i-formato",
        padrao: "topicos",
        valores: [
          ["topicos", "Tópicos"],
          ["paragrafo", "Parágrafo curto"],
          ["executivo", "Executivo"],
          ["mapa-mental", "Mapa mental em texto"]
        ]
      },
      {
        id: "tamanho",
        rotulo: "Nível de detalhe",
        icone: "#i-proporcao",
        padrao: "medio",
        valores: [
          ["baixo", "Baixo"],
          ["medio", "Médio"],
          ["alto", "Alto"]
        ]
      }
    ],
    exemplos: [
      { rotulo: "Resumo em tópicos", sub: "Notícia longa", prompt: "Na última semana, o setor de tecnologia apresentou avanços importantes em modelos de linguagem, com novos lançamentos focados em eficiência energética, redução de custos e integração com ferramentas corporativas." },
      { rotulo: "Resumo executivo", sub: "Relatório", prompt: "O relatório apresenta os resultados do trimestre, com crescimento de receita, redução de custos operacionais e novos investimentos em infraestrutura e treinamento." },
      { rotulo: "Fichamento", sub: "Texto de estudo", prompt: "A fotossíntese converte energia luminosa em energia química, produzindo glicose a partir de água e dióxido de carbono, liberando oxigênio no processo." },
      { rotulo: "Ata de reunião", sub: "Notas soltas", prompt: "Reunião de segunda: revisar cronograma, contratar fornecedor, ajustar orçamento de marketing e marcar treinamento da equipe para o dia 12." }
    ]
  },
  email: {
    chip: "E-mail",
    titulo: "Escrever e-mails",
    subtitulo: "Descreva o contexto e receba assunto, corpo e assinatura prontos.",
    placeholder: "Descreva o e-mail que precisa escrever",
    icone: "#i-email",
    tipo: "texto",
    opcoes: [
      {
        id: "tom",
        rotulo: "Tom",
        icone: "#i-nova",
        padrao: "profissional",
        valores: [
          ["profissional", "Profissional"],
          ["amigavel", "Amigável"],
          ["direto", "Direto"],
          ["followup", "Cobrança / Follow-up"]
        ]
      },
      {
        id: "comprimento",
        rotulo: "Comprimento",
        icone: "#i-formato",
        padrao: "equilibrado",
        valores: [
          ["curto", "Curto"],
          ["equilibrado", "Equilibrado"],
          ["detalhado", "Detalhado"]
        ]
      },
      {
        id: "idioma",
        rotulo: "Idioma",
        icone: "#i-externo",
        padrao: "portugues",
        valores: [
          ["portugues", "Português"],
          ["ingles", "Inglês"],
          ["espanhol", "Espanhol"]
        ]
      }
    ],
    exemplos: [
      { rotulo: "Orçamento", sub: "Pedido comercial", prompt: "Pedir orçamento de insumos agrícolas para 2027, com prazo de resposta até sexta." },
      { rotulo: "Cobrança", sub: "Follow-up educado", prompt: "Cobrar um cliente sobre pagamento pendente da fatura de outubro, de forma educada." },
      { rotulo: "Desculpas", sub: "Atraso na entrega", prompt: "Avisar um cliente sobre um atraso de dois dias na entrega e propor compensação." },
      { rotulo: "Follow-up", sub: "Depois de reunião", prompt: "Resumir o que foi combinado na reunião de ontem e confirmar os próximos passos." }
    ]
  },
  flashcards: {
    chip: "Flashcards",
    titulo: "Criar flashcards",
    subtitulo: "Transforme um conteúdo em cartões com respostas para escolher e corrigir.",
    placeholder: "Cole o conteúdo que deseja estudar",
    icone: "#i-flashcards",
    tipo: "texto",
    opcoes: [
      {
        id: "modo",
        rotulo: "Modo",
        icone: "#i-caixa",
        padrao: "escolha",
        valores: [
          ["escolha", "Escolha múltipla"],
          ["classico", "Clássico"]
        ]
      },
      {
        id: "quantidade",
        rotulo: "Cartões",
        icone: "#i-caixa",
        padrao: "10",
        valores: [
          ["5", "5"],
          ["10", "10"],
          ["15", "15"]
        ]
      },
      {
        id: "nivel",
        rotulo: "Nível",
        icone: "#i-livro",
        padrao: "intermediario",
        valores: [
          ["basico", "Básico"],
          ["intermediario", "Intermediário"],
          ["avancado", "Avançado"]
        ]
      }
    ],
    exemplos: [
      { rotulo: "História", sub: "Brasil República", prompt: "República Velha, política do café com leite, Revolução de 1930 e Era Vargas." },
      { rotulo: "Biologia", sub: "Genética", prompt: "DNA, RNA, transcrição, tradução e leis de Mendel." },
      { rotulo: "Inglês", sub: "Verbos irregulares", prompt: "Lista de verbos irregulares comuns em inglês com passado e particípio." },
      { rotulo: "Concursos", sub: "Direito", prompt: "Princípios da administração pública e conceitos de atos administrativos." }
    ]
  },
  quiz: {
    chip: "Quiz",
    titulo: "Criar quiz",
    subtitulo: "Gere perguntas de múltipla escolha com gabarito comentado.",
    placeholder: "Cole o conteúdo ou descreva o tema do quiz",
    icone: "#i-quiz",
    tipo: "texto",
    opcoes: [
      {
        id: "quantidade",
        rotulo: "Perguntas",
        icone: "#i-caixa",
        padrao: "5",
        valores: [
          ["5", "5"],
          ["10", "10"],
          ["15", "15"]
        ]
      },
      {
        id: "dificuldade",
        rotulo: "Dificuldade",
        icone: "#i-spark",
        padrao: "medio",
        valores: [
          ["facil", "Fácil"],
          ["medio", "Médio"],
          ["dificil", "Difícil"]
        ]
      }
    ],
    exemplos: [
      { rotulo: "Matemática", sub: "Funções e gráficos", prompt: "Função afim, função quadrática, domínio, imagem e gráficos." },
      { rotulo: "Atualidades", sub: "Tecnologia", prompt: "Inteligência artificial, privacidade de dados e transformação digital." },
      { rotulo: "Português", sub: "Interpretação", prompt: "Interpretação de texto, figuras de linguagem e coesão." },
      { rotulo: "Lógica", sub: "Raciocínio", prompt: "Sequências, proposições e problemas de raciocínio lógico." }
    ]
  },
  gramatica: {
    chip: "Gramática",
    titulo: "Corrigir textos",
    subtitulo: "Corrija gramática, ortografia e clareza com a lista de alterações.",
    placeholder: "Cole o texto que deseja corrigir",
    icone: "#i-gramatica",
    tipo: "texto",
    opcoes: [
      {
        id: "estilo",
        rotulo: "Estilo",
        icone: "#i-nova",
        padrao: "revisao",
        valores: [
          ["revisao", "Revisão leve"],
          ["reescrita", "Reescrita"]
        ]
      },
      {
        id: "registro",
        rotulo: "Registro",
        icone: "#i-livro",
        padrao: "neutro",
        valores: [
          ["neutro", "Neutro"],
          ["formal", "Formal"],
          ["casual", "Casual"]
        ]
      }
    ],
    exemplos: [
      { rotulo: "Revisar e-mail", sub: "Texto rápido", prompt: "Oi equipe, segue em anexo o relatorio que voces pediram, qualquer coisa me avisem." },
      { rotulo: "Texto acadêmico", sub: "Artigo", prompt: "A pesquisa foi realizada com base em dados coletados durante o periodo de 2024, onde foram analisados diferentes variaveis." },
      { rotulo: "Post para redes", sub: "Legenda", prompt: "Hoje é um dia muito especial pra gente, porque finalmente lançamos nossa nova plataforma!!" },
      { rotulo: "Carta", sub: "Formal", prompt: "Venho por meio desta solicitar a revisão do contrato assinado no mês passado, pois houveram mudanças no escopo." }
    ]
  },
  shopping: {
    chip: "Shopping",
    titulo: "E-commerce & Shopping",
    subtitulo: "Encontre produtos em lojas brasileiras, compare ofertas com pesquisa na Web e confira as fontes.",
    placeholder: "O que você procura? Inclua marca, modelo, orçamento ou características.",
    icone: "#i-cesta",
    tipo: "texto",
    opcoes: [
      {
        id: "loja",
        rotulo: "Lojas",
        icone: "#i-busca",
        padrao: "todas",
        valores: [
          ["todas", "Todas as lojas"],
          ["mercadolivre", "Mercado Livre"],
          ["americanas", "Americanas"],
          ["amazon", "Amazon"],
          ["magalu", "Magazine Luiza"]
        ]
      },
      {
        id: "ordenar",
        rotulo: "Priorizar",
        icone: "#i-spark",
        padrao: "custo",
        valores: [
          ["custo", "Custo-benefício"],
          ["menor", "Menor preço"],
          ["melhor", "Melhor avaliação"]
        ]
      }
    ],
    exemplos: [
      { rotulo: "Celular", sub: "Câmera e custo-benefício", prompt: "Compare celulares até R$ 2.000 com boa câmera e pelo menos 128 GB" },
      { rotulo: "Notebook", sub: "Estudo e trabalho", prompt: "Notebook com 16 GB de RAM para estudar e trabalhar; compare preço e processador" },
      { rotulo: "Fone Bluetooth", sub: "Cancelamento de ruído", prompt: "Fone Bluetooth com cancelamento de ruído, boa bateria e preço até R$ 800" },
      { rotulo: "Smart TV", sub: "4K para sala", prompt: "Smart TV 4K de 55 polegadas com bom custo-benefício" }
    ]
  }
};

const GRADIENTES_ESTUDIO = [
  "linear-gradient(150deg, rgba(59, 130, 246, 0.92), rgba(34, 211, 167, 0.72))",
  "linear-gradient(150deg, rgba(245, 217, 10, 0.9), rgba(251, 95, 122, 0.72))",
  "linear-gradient(150deg, rgba(139, 92, 246, 0.92), rgba(59, 130, 246, 0.72))",
  "linear-gradient(150deg, rgba(34, 211, 167, 0.92), rgba(16, 185, 129, 0.72))"
];

const TAMANHOS_IMAGEM = {
  quadrado: [1024, 1024],
  paisagem: [1280, 720],
  retrato: [720, 1280],
  classico: [1152, 864]
};

const ESTILOS_IMAGEM = {
  fotorrealista: "fotografia hiper-realista, iluminação cinematográfica, riqueza de detalhes",
  ilustracao: "ilustração digital vibrante, traços limpos, cores saturadas",
  minimalista: "composição minimalista, formas essenciais, espaço negativo e paleta contida",
  anime: "arte estilo anime, cores vivas, composição dinâmica",
  "3d": "render 3D com materiais suaves e iluminação de estúdio",
  cinematografico: "composição cinematográfica, iluminação dramática e enquadramento de filme"
};

const MODELO_NANO_BANANA = "gemini-2.5-flash-image";

function cancelarEstudio() {
  const controlador = estado.estudioAbort;
  if (!controlador) return;
  controlador.abort();
  if (estado.estudioTool === "imagens" && estado.estudioUltimo?.anexos?.length) {
    estado.anexos = estado.estudioUltimo.anexos.map((anexo) => ({ ...anexo }));
    renderAnexos();
  }
  estado.estudioAbort = null;
  estado.estudioGerando = false;
  atualizarStudioEnviar();

  const status = $("studio-status");
  if (status) {
    status.classList.remove("gerando");
    status.textContent = "Cancelado";
  }
  const cancelar = $("studio-result")?.querySelector('[data-studio-acao="cancelar"]');
  if (cancelar) cancelar.hidden = true;

  const moldura = $("studio-img-wrap");
  if (moldura) {
    moldura.classList.remove("gerando");
    moldura.innerHTML = `<p class="studio-erro">Geração cancelada.</p>`;
  } else {
    const saida = $("studio-saida");
    if (saida) saida.innerHTML = `<p class="studio-erro">Geração cancelada.</p>`;
  }
}

function miniaturaImagemBiblioteca(imagem) {
  return new Promise((resolve) => {
    try {
      const largura = imagem.naturalWidth || imagem.width;
      const altura = imagem.naturalHeight || imagem.height;
      if (!largura || !altura) {
        resolve("");
        return;
      }

      const reduzir = (limite, qualidade) => {
        const escala = Math.min(1, limite / Math.max(largura, altura));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(largura * escala));
        canvas.height = Math.max(1, Math.round(altura * escala));
        canvas.getContext("2d").drawImage(imagem, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/webp", qualidade);
      };

      let miniatura = reduzir(512, 0.72);
      if (miniatura.length > 450000) miniatura = reduzir(320, 0.58);
      resolve(miniatura.length <= 450000 ? miniatura : "");
    } catch {
      resolve("");
    }
  });
}

async function baixarImagemPng(url) {
  if (!url) return;
  const imagem = new Image();
  if (/^https?:/i.test(url)) imagem.crossOrigin = "anonymous";
  try {
    await new Promise((resolve, reject) => {
      imagem.onload = resolve;
      imagem.onerror = reject;
      imagem.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = imagem.naturalWidth;
    canvas.height = imagem.naturalHeight;
    const contexto = canvas.getContext("2d");
    if (!contexto) throw new Error("Seu navegador não conseguiu preparar o PNG.");
    contexto.drawImage(imagem, 0, 0);
    const arquivo = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!arquivo) throw new Error("Não foi possível converter a imagem para PNG.");
    const objetoUrl = URL.createObjectURL(arquivo);
    const link = document.createElement("a");
    link.href = objetoUrl;
    link.download = "willian-imagem-gerada.png";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objetoUrl), 1000);
  } catch {
    if (/^https?:/i.test(url)) {
      window.open(url, "_blank", "noopener");
      toast("O provedor não permite converter para PNG; a imagem foi aberta para salvar.");
      return;
    }
    toast("Não foi possível baixar a imagem em PNG.");
  }
}

function renderEstudio() {
  const chave = ESTUDIO_TOOLS[estado.estudioTool] ? estado.estudioTool : "imagens";
  estado.estudioTool = chave;
  const meta = ESTUDIO_TOOLS[chave];
  const acoes = {
    imagens: "Gerar imagem",
    codigo: "Criar código",
    tradutor: "Traduzir texto",
    reescritor: "Reescrever texto",
    resumidor: "Resumir texto",
    email: "Escrever e-mail",
    flashcards: "Criar flashcards",
    quiz: "Criar quiz",
    gramatica: "Revisar texto",
    shopping: "Pesquisar produtos"
  };
  const acao = acoes[chave] || "Gerar resultado";

  estado.estudioOpcoes = {};
  for (const opcao of meta.opcoes) estado.estudioOpcoes[opcao.id] = opcao.padrao;
  estado.estudioUltimo = null;
  estado.estudioGerando = false;
  estado.estudioAbort?.abort?.();
  estado.estudioAbort = null;

  $("studio-current-mode").querySelector("span").textContent = meta.chip;
  $("studio-titulo").textContent = meta.titulo;
  $("studio-subtitulo").textContent = meta.subtitulo;
  $("studio-enviar").setAttribute("aria-label", acao);
  $("studio-enviar").title = acao;
  $("studio-hint").textContent = `Enter para ${acao.toLowerCase()} · Shift + Enter quebra linha`;
  $("studio-badge-uso").setAttribute("href", meta.icone);
  $("studio-modo-uso").setAttribute("href", meta.icone);
  $("studio-modo-texto").textContent = meta.chip;

  const entrada = $("studio-input");
  entrada.value = "";
  entrada.placeholder = meta.placeholder;
  entrada.style.height = "auto";

  const resultado = $("studio-result");
  resultado.classList.toggle("studio-result-shopping", chave === "shopping");
  resultado.hidden = true;
  resultado.innerHTML = "";
  $("studio-tools-menu").hidden = true;
  $("studio-attach-menu").hidden = true;
  $("studio-enviar").disabled = true;

  renderStudioOpcoes(meta);
  renderStudioGaleria(meta);
  renderStudioToolsGrid();
  renderStudioToolsMenu();
  renderStudioModelos();
  atualizarNav();
}

function abrirEstudioTool(chave) {
  if (!ESTUDIO_TOOLS[chave]) return;
  estado.estudioTool = chave;
  renderEstudio();
}

function renderStudioOpcoes(meta) {
  $("studio-options").innerHTML = meta.opcoes
    .map((opcao) => {
      const atual = estado.estudioOpcoes[opcao.id];
      const rotuloAtual = opcao.valores.find(([valor]) => valor === atual)?.[1] || atual;
      return `<div class="studio-opt" data-opt="${opcao.id}">
        <button type="button" class="studio-opt-btn" data-opt-toggle="${opcao.id}" aria-haspopup="listbox" aria-expanded="false">
          <svg class="ico"><use href="${opcao.icone}" /></svg>
          <span class="rotulo">${escaparHtml(opcao.rotulo)}</span>
          <span class="valor" data-opt-valor="${opcao.id}">${escaparHtml(rotuloAtual)}</span>
          <svg class="ico chev"><use href="#i-chevron" /></svg>
        </button>
        <div class="studio-opt-menu" data-opt-menu="${opcao.id}" role="listbox" hidden>
          ${opcao.valores
            .map(
              ([valor, rotulo]) =>
                `<button type="button" role="option" data-opt-escolher="${opcao.id}" data-valor="${valor}" class="${valor === atual ? "ativo" : ""}">${escaparHtml(rotulo)}</button>`
            )
            .join("")}
        </div>
      </div>`;
    })
    .join("");
}

function renderStudioGaleria(meta) {
  $("studio-gallery").innerHTML = meta.exemplos
    .map((exemplo, indice) => {
      if (exemplo.imagem) {
        return `<button type="button" class="studio-tile" data-exemplo="${indice}" title="${escaparHtml(exemplo.prompt)}">
          <img src="${exemplo.imagem}" alt="" loading="lazy" />
          <span class="tile-label">${escaparHtml(exemplo.rotulo)}</span>
        </button>`;
      }
      return `<button type="button" class="studio-tile textual" data-exemplo="${indice}" title="${escaparHtml(exemplo.prompt)}" style="background:${GRADIENTES_ESTUDIO[indice % GRADIENTES_ESTUDIO.length]}">
        <svg class="ico tile-ico"><use href="${meta.icone}" /></svg>
        <span class="tile-label">${escaparHtml(exemplo.rotulo)}</span>
        <small>${escaparHtml(exemplo.sub || "")}</small>
      </button>`;
    })
    .join("");
}

function renderStudioToolsGrid() {
  const grade = $("studio-tools-grid");
  grade.innerHTML = Object.entries(ESTUDIO_TOOLS)
    .map(
      ([chave, meta]) => `<button type="button" class="studio-tool-card ${chave === estado.estudioTool ? "ativo" : ""}" data-estudio-tool="${chave}" aria-pressed="${chave === estado.estudioTool}" title="${escaparHtml(meta.chip)}">
        <span class="studio-tool-icon"><svg class="ico"><use href="${meta.icone}" /></svg></span>
        <span class="studio-tool-copy"><strong>${escaparHtml(meta.chip)}</strong><small>${escaparHtml(meta.placeholder)}</small></span>
      </button>`
    )
    .join("");
  prepararCarrosselSugestoes($("chat-mode-suggestions"));
}

function prepararCarrosselSugestoes(container) {
  if (!container) return;
  const trilho = container.querySelector(".suggestion-carousel-track");
  const grupo = container.querySelector("#home-suggestion-group");
  if (!trilho || !grupo) return;
  trilho.querySelectorAll('.suggestion-carousel-group[aria-hidden="true"]').forEach((item) => item.remove());

  const copia = grupo.cloneNode(true);
  copia.removeAttribute("id");
  copia.setAttribute("aria-hidden", "true");
  copia.querySelectorAll("[id]").forEach((item) => item.removeAttribute("id"));
  copia.querySelectorAll("button, a, input, select, textarea").forEach((item) => item.setAttribute("tabindex", "-1"));
  trilho.appendChild(copia);
  container.classList.add("suggestion-carousel");
  container.setAttribute("role", "region");
  container.setAttribute("aria-roledescription", "carrossel");
  const quantidade = grupo.querySelectorAll(".chat-mode-card, .studio-tool-card").length;
  container.style.setProperty("--carousel-duration", `${Math.max(32, quantidade * 4.8)}s`);
}

function renderStudioToolsMenu() {
  $("studio-tools-menu").innerHTML = Object.entries(ESTUDIO_TOOLS)
    .map(
      ([chave, meta]) => `<button type="button" role="menuitem" class="studio-tool-item ${chave === estado.estudioTool ? "ativo" : ""}" data-estudio-tool="${chave}">
        <svg class="ico"><use href="${meta.icone}" /></svg>
        <span><strong>${escaparHtml(meta.chip)}</strong><small>${escaparHtml(meta.titulo)}</small></span>
      </button>`
    )
    .join("");
}

function renderStudioModelos() {
  const menu = $("studio-modelo-menu");
  const nome = $("studio-modelo-nome");
  if (!menu || !nome) return;
  if (estado.estudioTool === "imagens") {
    const lista = modelosImagem();
    if (!lista.some((m) => m.id === estado.modeloImagem)) {
      estado.modeloImagem = lista[0]?.id || "agnes-image-2.5-flash:free";
    }
    menu.innerHTML = menuModelosImagemHtml();
    nome.textContent = nomeModeloImagem(estado.modeloImagem);
    $("studio-modelo-logo").src =
      estado.modeloImagem === MODELO_NANO_BANANA ? "/ASSETS/logos/google-g.svg" : "/ASSETS/logos/unorouter.svg";
    return;
  }
  menu.innerHTML = menuModelosHtml();
  nome.textContent = nomeModelo(estado.modelo);
  $("studio-modelo-logo").src = logoModelo(estado.modelo);
}

function ajustarAlturaStudio() {
  const area = $("studio-input");
  if (!area) return;
  area.style.height = "auto";
  area.style.height = `${Math.min(area.scrollHeight, 190)}px`;
}

function atualizarStudioEnviar() {
  const botao = $("studio-enviar");
  if (!botao) return;
  const vazio = !$("studio-input").value.trim() && !pedidoPadraoAnexo(estado.estudioTool);
  botao.disabled = vazio || estado.estudioGerando;
}

function executarEstudioGeral() {
  if (estado.estudioGerando) return;
  const chave = estado.estudioTool;
  const meta = ESTUDIO_TOOLS[chave];
  if (!meta) return;
  const texto = $("studio-input").value.trim() || pedidoPadraoAnexo(chave);
  if (!texto) {
    toast(chave === "imagens" ? "Descreva a imagem que deseja criar." : "Descreva o que você quer criar.");
    $("studio-input").focus();
    return;
  }
  if (chave === "imagens") gerarImagemEstudio(texto, meta);
  else gerarTextoEstudio(texto, meta, chave);
}

function rotuloOpcaoEstudio(meta, id) {
  const opcao = meta?.opcoes?.find((item) => item.id === id);
  const selecionado = estado.estudioOpcoes?.[id];
  const valor = opcao?.valores.some(([item]) => item === selecionado) ? selecionado : opcao?.padrao;
  return opcao?.valores.find(([item]) => item === valor)?.[1] || valor || "";
}

function pedidoPadraoAnexo(chave) {
  const pedidos = {
    codigo: "Revise os arquivos anexados, explique brevemente o que fazem e proponha correções para problemas encontrados.",
    tradutor: "Traduza o conteúdo dos arquivos anexados para o idioma selecionado.",
    reescritor: "Reescreva o conteúdo dos arquivos anexados conforme o tom e o tamanho selecionados.",
    resumidor: "Resuma o conteúdo dos arquivos anexados no formato e tamanho selecionados.",
    email: "Com base no conteúdo dos arquivos anexados, escreva um e-mail com o tom e idioma selecionados.",
    flashcards: "Crie flashcards a partir do conteúdo dos arquivos anexados.",
    quiz: "Crie um quiz a partir do conteúdo dos arquivos anexados.",
    gramatica: "Revise a gramática e a clareza do conteúdo dos arquivos anexados."
  };
  const temAnexoTextual = estado.anexos.some(
    (anexo) => anexo.tipo !== "imagem" && typeof anexo.conteudo === "string" && anexo.conteudo.trim()
  );
  return temAnexoTextual ? pedidos[chave] || "" : "";
}

function instrucaoEstudio(chave, meta = ESTUDIO_TOOLS[chave], formatoEstruturado = false) {
  const base =
    "Você é o WillIAn, assistente de IA da W3Labs. Responda em português do Brasil, em Markdown bem formatado, sem inventar dados.";
  if (chave === "imagens") {
    return `${base} Ajude o usuário a transformar sua ideia visual em uma descrição detalhada, perguntando sobre assunto, estilo, composição, iluminação e proporção quando esses pontos forem importantes. Não afirme que a imagem foi gerada nesta conversa; explique que a geração está disponível na ferramenta Imagens do Estúdio IA.`;
  }
  if (chave === "codigo") {
    return `${base} Você é um engenheiro de software sênior. Tarefa preferida: ${rotuloOpcaoEstudio(meta, "tarefa").toLowerCase()} em ${rotuloOpcaoEstudio(meta, "linguagem")}. Siga o pedido explícito do usuário se ele indicar outra tarefa. Use os arquivos anexados como fonte ao revisar código; não peça que o usuário cole o código no campo. Se não houver arquivo anexado, crie o que foi descrito. Entregue arquivos completos em blocos com a linguagem marcada e explique as alterações em poucas linhas.`;
  }
  if (chave === "tradutor") {
    const origem = rotuloOpcaoEstudio(meta, "origem");
    const idioma = rotuloOpcaoEstudio(meta, "idioma");
    const origemTexto = origem === "Detectar" ? "detectando automaticamente o idioma de origem" : `do ${origem}`;
    return `${base} Traduza o texto do usuário ${origemTexto} para ${idioma}, com tom ${rotuloOpcaoEstudio(meta, "registro").toLowerCase()}. Preserve o sentido e a formatação; entregue a tradução e, se necessário, notas curtas de adaptação.`;
  }
  if (chave === "reescritor") {
    const tamanho = {
      "mais curto": "mais curto",
      equilibrado: "com comprimento equilibrado",
      "mais detalhado": "mais detalhado"
    }[rotuloOpcaoEstudio(meta, "tamanho").toLowerCase()] || "";
    return `${base} Reescreva o texto do usuário em tom ${rotuloOpcaoEstudio(meta, "tom").toLowerCase()}, ${tamanho}. Preserve o significado original.`;
  }
  if (chave === "resumidor") {
    return `${base} Resuma o texto do usuário em formato de ${rotuloOpcaoEstudio(meta, "formato").toLowerCase()}, com nível de detalhe ${rotuloOpcaoEstudio(meta, "tamanho").toLowerCase()}. Preserve os fatos e não acrescente informações ausentes.`;
  }
  if (chave === "email") {
    return `${base} Escreva um e-mail em ${rotuloOpcaoEstudio(meta, "idioma")} com tom ${rotuloOpcaoEstudio(meta, "tom").toLowerCase()} e comprimento ${rotuloOpcaoEstudio(meta, "comprimento").toLowerCase()}. Entregue o assunto em uma linha "Assunto: ..." e, em seguida, saudação, corpo e assinatura.`;
  }
  if (chave === "flashcards") {
    const quantidade = rotuloOpcaoEstudio(meta, "quantidade");
    const nivel = rotuloOpcaoEstudio(meta, "nivel").toLowerCase();
    if (!formatoEstruturado) {
      if (rotuloOpcaoEstudio(meta, "modo").toLowerCase().includes("escolha")) {
        return `${base} Crie ${quantidade} flashcards de múltipla escolha no nível ${nivel}. Em Markdown, numere cada cartão, escreva uma pergunta e quatro alternativas (A–D). Depois dos cartões, inclua um gabarito separado com a resposta correta e uma explicação curta de cada item.`;
      }
      return `${base} Crie ${quantidade} flashcards no nível ${nivel}. Em Markdown, numere os cartões e separe claramente cada pergunta da resposta; mantenha respostas curtas e autossuficientes.`;
    }
    if (rotuloOpcaoEstudio(meta, "modo").toLowerCase().includes("escolha")) {
      return `${base} Gere ${quantidade} flashcards de múltipla escolha no nível ${nivel} sobre o conteúdo do usuário. Responda APENAS com um JSON válido, sem crases de código e sem qualquer texto antes ou depois, no formato exato: [{"pergunta":"...","opcoes":["...","...","...","..."],"correta":0,"explicacao":"..."}]. Cada cartão deve ter exatamente 4 opções curtas e plausíveis, com apenas uma correta; "correta" é o índice da opção correta (0 a 3); "explicacao" justifica a resposta em uma frase. Varie a posição da alternativa correta entre os cartões.`;
    }
    return `${base} Gere ${quantidade} flashcards no nível ${nivel} sobre o conteúdo do usuário. Responda APENAS com um JSON válido, sem crases ou texto extra, no formato: [{"pergunta":"...","resposta":"..."}]. Cada pergunta deve testar um conceito importante; cada resposta deve ser curta, correta e autossuficiente.`;
  }
  if (chave === "quiz") {
    if (!formatoEstruturado) {
      return `${base} Crie ${rotuloOpcaoEstudio(meta, "quantidade")} perguntas de múltipla escolha no nível ${rotuloOpcaoEstudio(meta, "dificuldade").toLowerCase()}. Em Markdown, apresente quatro alternativas por pergunta sem revelar a resposta junto dela. Ao final, inclua um gabarito numerado com a alternativa correta e uma explicação curta.`;
    }
    return `${base} Crie ${rotuloOpcaoEstudio(meta, "quantidade")} perguntas de múltipla escolha no nível ${rotuloOpcaoEstudio(meta, "dificuldade").toLowerCase()} sobre o conteúdo do usuário. Responda APENAS com um JSON válido, sem crases ou texto extra, no formato: [{"pergunta":"...","opcoes":["...","...","...","..."],"correta":0,"explicacao":"..."}]. Cada questão deve ter exatamente 4 alternativas plausíveis, apenas uma correta; "correta" é o índice da alternativa correta de 0 a 3; explique a resposta em uma frase e varie a posição da correta.`;
  }
  if (chave === "gramatica") {
    const estilo = { "revisão leve": "revisão leve, mantendo a voz do autor", reescrita: "reescrita completa para maior clareza" }[rotuloOpcaoEstudio(meta, "estilo").toLowerCase()] || "";
    return `${base} Corrija gramática, ortografia e clareza do texto do usuário (${estilo}), com registro ${rotuloOpcaoEstudio(meta, "registro").toLowerCase()}. Mostre primeiro a versão corrigida e depois uma lista clara das alterações, citando o trecho corrigido e justificando cada mudança brevemente.`;
  }
  if (chave === "shopping") {
    const loja = rotuloOpcaoEstudio(meta, "loja");
    const prioridade = rotuloOpcaoEstudio(meta, "ordenar");
    return `${base} Ajude o usuário a pesquisar e comparar produtos para compra. Faça a pesquisa na Web priorizando ${loja}; use somente as fontes reais de lojas fornecidas no contexto. Compare opções em uma tabela Markdown com produto/modelo, loja, preço explicitamente encontrado, características relevantes e citação da fonte no formato [1]. Não invente preço, desconto, frete, avaliação, estoque, especificação ou link. Quando a informação não estiver nas fontes, escreva "não informado". Priorize ${prioridade.toLowerCase()}, explique brevemente os prós e contras e termine com uma recomendação alinhada ao pedido. Se a pesquisa não encontrar ofertas verificáveis, diga isso sem estimar preços; oriente a conferir valor final, frete e disponibilidade diretamente na loja.`;
  }
  return base;
}

async function gerarImagemEstudio(texto) {
  if (estado.estudioGerando) return;
  const [larguraBase, alturaBase] = TAMANHOS_IMAGEM[estado.estudioOpcoes.proporcao] || TAMANHOS_IMAGEM.quadrado;
  const escala = estado.estudioOpcoes.qualidade === "padrao" ? 0.75 : 1;
  const largura = Math.round(larguraBase * escala);
  const altura = Math.round(alturaBase * escala);
  const estilo = ESTILOS_IMAGEM[estado.estudioOpcoes.formato] || ESTILOS_IMAGEM.fotorrealista;
  const qualidade = estado.estudioOpcoes.qualidade || "alta";
  const variacao = estado.estudioOpcoes.variacao || "equilibrada";
  const modelo = estado.modeloImagem;
  const anexosUsados = estado.anexos.map((anexo) => ({ ...anexo }));
  const imagensReferencia = anexosUsados.filter((anexo) => anexo.tipo === "imagem" && anexo.dataUrl);
  if (imagensReferencia.length && modelo !== MODELO_NANO_BANANA) {
    toast("Para usar uma foto como referência, selecione Nano Banana. A chamada pode gerar cobrança.");
    return;
  }
  const promptFinal = [
    `Crie uma imagem original seguindo fielmente esta descrição: "${montarPromptComAnexos(texto, anexosUsados) || texto}".`,
    ...(imagensReferencia.length ? ["Use as fotos anexadas como referência visual para a edição solicitada pelo usuário."] : []),
    `Direção visual: ${estilo}.`,
    `Qualidade solicitada: ${qualidade === "alta" ? "alta definição e alto nível de detalhes" : "padrão"}.`,
    `Interpretação: ${
      variacao === "fiel" ? "preserve a descrição com máxima fidelidade" : variacao === "criativa" ? "use uma interpretação visual mais criativa" : "equilibre fidelidade e criatividade"
    }.`,
    "Construa uma composição clara e equilibrada, com o assunto principal bem definido e enquadrado por inteiro.",
    "Use iluminação coerente, profundidade, texturas nítidas e detalhes ricos sem poluir a cena.",
    "Mantenha consistência visual entre cores, materiais, perspectiva e elementos de fundo.",
    "Não adicione letras, logotipos ou marcas d'água, a menos que tenham sido pedidos explicitamente."
  ].join("\n");
  const proporcoes = {
    quadrado: "1:1",
    paisagem: "16:9",
    retrato: "9:16",
    classico: "4:3"
  };
  const aspectRatio = proporcoes[estado.estudioOpcoes.proporcao] || "1:1";

  const caixa = $("studio-result");
  caixa.hidden = false;
  caixa.innerHTML = `<article class="studio-card">
    <header class="studio-card-head">
      <span class="studio-card-tag">${escaparHtml(nomeModeloImagem(modelo))} · ${largura}×${altura}</span>
      <span class="studio-card-status gerando" id="studio-status">Gerando</span>
      <button type="button" class="studio-cancelar" data-studio-acao="cancelar">Cancelar</button>
    </header>
    <div class="studio-img-wrap gerando" id="studio-img-wrap">
      <img id="studio-img" alt="${escaparHtml(texto)}" />
    </div>
    <footer class="studio-card-foot">
      <div class="studio-card-btns">
        <button type="button" data-studio-acao="variacao" disabled><svg class="ico"><use href="#i-atualizar" /></svg>Regerar</button>
        <button type="button" data-studio-acao="baixar-imagem" disabled><svg class="ico"><use href="#i-baixar" /></svg>Baixar PNG</button>
        <button type="button" data-studio-acao="copiar-prompt"><svg class="ico"><use href="#i-copiar" /></svg>Copiar prompt</button>
      </div>
    </footer>
  </article>`;

  const imagem = $("studio-img");
  const moldura = $("studio-img-wrap");
  estado.estudioUltimo = { chave: "imagens", prompt: texto, url: "", largura, altura, modelo, anexos: anexosUsados };
  estado.estudioGerando = true;
  estado.estudioAbort?.abort?.();
  const controlador = new AbortController();
  estado.estudioAbort = controlador;
  const sinal = controlador.signal;
  limparAnexos();
  atualizarStudioEnviar();

  try {
    const dados = modelo === MODELO_NANO_BANANA || !unoRouter?.gerarImagemUnoRouter
      ? await (async () => {
          const resposta = await fetch("/api/imagem", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prompt: promptFinal,
              model: modelo,
              width: largura,
              height: altura,
              aspectRatio,
              referenceImages: imagensReferencia.map(({ nome, mime, dataUrl }) => ({ nome, mime, dataUrl }))
            }),
            signal: sinal
          });
          const corpo = await resposta.json().catch(() => ({}));
          if (!resposta.ok) {
            const erro = new Error(corpo.erro || `Falha ao gerar imagem (HTTP ${resposta.status}).`);
            erro.codigo = corpo.codigo || "";
            erro.link = corpo.link || "";
            throw erro;
          }
          return corpo;
        })()
      : await unoRouter.gerarImagemUnoRouter(promptFinal, modelo, { width: largura, height: altura, signal: sinal });

    const url = dados?.url;
    if (!url) throw new Error("A UnoRouter não retornou uma imagem válida.");
    if (sinal.aborted) return;

    const provedorUsado = dados?.provedor || "UnoRouter";
    if (provedorUsado !== "UnoRouter") {
      const tag = caixa.querySelector(".studio-card-tag");
      if (tag) tag.textContent = `${provedorUsado} · ${largura}×${altura}`;
    }

    estado.estudioUltimo = { chave: "imagens", prompt: texto, url, largura, altura, modelo, anexos: anexosUsados };
    await new Promise((resolve) => {
      let finalizada = false;
      const finalizar = async () => {
        if (finalizada) return;
        if (sinal.aborted || estado.estudioAbort !== controlador) {
          resolve();
          return;
        }
        finalizada = true;
        moldura.classList.remove("gerando");
        const status = $("studio-status");
        if (status) {
          status.classList.remove("gerando");
          status.textContent = "Concluído";
        }
        caixa.querySelector('[data-studio-acao="cancelar"]')?.setAttribute("hidden", "");
        caixa.querySelector('[data-studio-acao="variacao"]')?.removeAttribute("disabled");
        caixa.querySelector('[data-studio-acao="baixar-imagem"]')?.removeAttribute("disabled");
        if (estado.estudioAbort === controlador) {
          estado.estudioGerando = false;
          estado.estudioAbort = null;
          atualizarStudioEnviar();
        }
        try {
          if (estado.estudioUltimo?.url !== url) return;
          const urlBiblioteca =
            dados?.urlPersistivel === false ? await miniaturaImagemBiblioteca(imagem) : url;
          const salva = Boolean(urlBiblioteca) && adicionarCriacao({
            tipo: "imagem",
            ferramenta: "imagens",
            titulo: texto.replace(/\s+/g, " ").slice(0, 70),
            prompt: texto,
            url: urlBiblioteca,
            largura,
            altura,
            modelo
          });
          if (!salva) {
            toast("Imagem gerada, mas não foi salva na Biblioteca. Baixe o PNG para não perdê-la.");
          } else {
            toast(
              dados?.fallback
                ? `Nano Banana indisponível; fallback gratuito com ${provedorUsado}. Imagem salva na Biblioteca.`
                : provedorUsado === "Google Gemini"
                ? "Nano Banana gerou a imagem. Ela foi salva como miniatura na Biblioteca."
                : provedorUsado === "UnoRouter"
                ? "Imagem gerada e salva na Biblioteca."
                : `Imagem gerada com ${provedorUsado} e salva na Biblioteca.`
            );
          }
        } finally {
          resolve();
        }
      };
      const falha = () => {
        if (finalizada) return;
        finalizada = true;
        if (sinal.aborted || estado.estudioAbort !== controlador) {
          resolve();
          return;
        }
        moldura.classList.remove("gerando");
        moldura.innerHTML = `<p class="studio-erro">A imagem foi gerada, mas não pôde ser carregada. Verifique a conexão ou tente gerar outra variação.</p>`;
        const baixar = caixa.querySelector('[data-studio-acao="baixar-imagem"]');
        if (baixar) baixar.disabled = true;
        const status = $("studio-status");
        if (status) {
          status.classList.remove("gerando");
          status.textContent = "Falhou";
        }
        caixa.querySelector('[data-studio-acao="cancelar"]')?.setAttribute("hidden", "");
        if (estado.estudioUltimo) estado.estudioUltimo.url = "";
        if (estado.estudioAbort === controlador) {
          estado.estudioGerando = false;
          estado.estudioAbort = null;
          atualizarStudioEnviar();
        }
        resolve();
      };

      sinal.addEventListener("abort", resolve, { once: true });
      imagem.addEventListener("load", finalizar, { once: true });
      imagem.addEventListener("error", falha, { once: true });
      imagem.src = url;
      if (imagem.complete) {
        if (imagem.naturalWidth) finalizar();
        else falha();
      }
    });
  } catch (erro) {
    if (sinal.aborted || estado.estudioAbort !== controlador) return;
    if (erro?.name === "AbortError") {
      caixa.hidden = true;
      caixa.innerHTML = "";
      return;
    }
    moldura.classList.remove("gerando");
    if (estado.estudioUltimo) estado.estudioUltimo.url = "";
    const baixar = caixa.querySelector('[data-studio-acao="baixar-imagem"]');
    if (baixar) baixar.disabled = true;
    const status = $("studio-status");
    if (status) {
      status.classList.remove("gerando");
      status.textContent = "Falhou";
    }
    caixa.querySelector('[data-studio-acao="cancelar"]')?.setAttribute("hidden", "");
    const link = erro?.link
      ? ` <a href="${escaparHtml(erro.link)}" target="_blank" rel="noopener">Ajustar consentimentos</a>`
      : "";
    moldura.innerHTML = `<p class="studio-erro">${escaparHtml(erro?.message || "Não foi possível gerar a imagem agora.")}${link}</p>`;
    toast("Não foi possível gerar a imagem.");
  } finally {
    if (estado.estudioAbort === controlador) {
      estado.estudioGerando = false;
      estado.estudioAbort = null;
      atualizarStudioEnviar();
    }
  }
}

const LETRAS_FLASHCARD = "ABCDEFGH";

function parsearListaEstudio(texto) {
  const bruto = String(texto || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
  const inicio = bruto.indexOf("[");
  const fim = bruto.lastIndexOf("]");
  if (inicio === -1 || fim <= inicio) return [];
  try {
    const lista = JSON.parse(bruto.slice(inicio, fim + 1));
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

function parsearFlashcards(texto) {
  const lista = parsearListaEstudio(texto);
  const cartoes = [];
  for (const item of lista) {
    if (!item || typeof item !== "object") continue;
    const pergunta = String(item.pergunta || "").trim();
    const opcoes = Array.isArray(item.opcoes)
      ? item.opcoes.map((opcao) => String(opcao || "").trim()).filter(Boolean)
      : [];
    const correta = Number(item.correta);
    if (!pergunta || opcoes.length < 2) continue;
    if (!Number.isInteger(correta) || correta < 0 || correta >= opcoes.length) continue;
    cartoes.push({
      pergunta,
      opcoes,
      correta,
      explicacao: String(item.explicacao || "").trim()
    });
  }
  return cartoes;
}

function parsearFlashcardsClassicos(texto) {
  return parsearListaEstudio(texto)
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      pergunta: String(item.pergunta || "").trim(),
      resposta: String(item.resposta || "").trim()
    }))
    .filter((cartao) => cartao.pergunta && cartao.resposta);
}

function embaralharFlashcard(cartao) {
  const indices = cartao.opcoes.map((_, indice) => indice);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return {
    pergunta: cartao.pergunta,
    explicacao: cartao.explicacao,
    opcoes: indices.map((indice) => cartao.opcoes[indice]),
    correta: indices.indexOf(cartao.correta)
  };
}

function renderFlashcardsQuiz(cartoes, tipo = "flashcards") {
  if (tipo === "quiz") return renderQuizEstudio(cartoes);
  const cards = cartoes
    .map(
      (cartao, indice) => `<article class="flash-card" data-flash-index="${indice}" data-correta="${cartao.correta}">
        <div class="flash-card-topo">
          <span class="flash-num">Cartão ${indice + 1}</span>
          <span class="flash-resultado" aria-live="polite"></span>
        </div>
        <h3 class="flash-pergunta">${escaparHtml(cartao.pergunta)}</h3>
        <div class="flash-opcoes">
          ${cartao.opcoes
            .map(
              (opcao, opcaoIndice) => `<button type="button" class="flash-opt" data-flash-opcao="${opcaoIndice}">
                <span class="flash-letra">${LETRAS_FLASHCARD[opcaoIndice] || opcaoIndice + 1}</span>
                <span class="flash-texto">${escaparHtml(opcao)}</span>
              </button>`
            )
            .join("")}
        </div>
        ${
          cartao.explicacao
            ? `<p class="flash-explica" hidden>${escaparHtml(cartao.explicacao)}</p>`
            : ""
        }
      </article>`
    )
    .join("");

  return `<div class="flash-quiz">
    <div class="flash-placar">
      <span><strong data-flash-acertos>0</strong> acertos em <strong>${cartoes.length}</strong> cartões</span>
      <button type="button" class="flash-reiniciar" data-flash-acao="reiniciar">Reiniciar</button>
    </div>
    <div class="flash-lista">${cards}</div>
  </div>`;
}

function renderQuizEstudio(cartoes) {
  const cards = cartoes
    .map(
      (cartao, indice) => `<article class="flash-card quiz-pergunta" data-flash-index="${indice}" data-correta="${cartao.correta}"${indice ? " hidden" : ""}>
        <div class="flash-card-topo">
          <span class="flash-num">Pergunta ${indice + 1}</span>
          <span class="flash-resultado" aria-live="polite"></span>
        </div>
        <h3 class="flash-pergunta">${escaparHtml(cartao.pergunta)}</h3>
        <div class="flash-opcoes">
          ${cartao.opcoes
            .map(
              (opcao, opcaoIndice) => `<button type="button" class="flash-opt" data-flash-opcao="${opcaoIndice}">
                <span class="flash-letra">${LETRAS_FLASHCARD[opcaoIndice] || opcaoIndice + 1}</span>
                <span class="flash-texto">${escaparHtml(opcao)}</span>
              </button>`
            )
            .join("")}
        </div>
        ${
          cartao.explicacao
            ? `<p class="flash-explica" hidden>${escaparHtml(cartao.explicacao)}</p>`
            : ""
        }
      </article>`
    )
    .join("");

  return `<div class="flash-quiz quiz-estudio" data-quiz-indice="0" data-quiz-total="${cartoes.length}">
    <div class="flash-placar quiz-placar">
      <span data-quiz-progresso>Pergunta 1 de ${cartoes.length}</span>
      <span>Acertos: <strong data-flash-acertos>0</strong></span>
    </div>
    <div class="flash-lista">${cards}</div>
    <div class="quiz-conclusao" data-quiz-conclusao hidden>
      <svg class="ico"><use href="#i-quiz" /></svg>
      <h3>Quiz concluído</h3>
      <p data-quiz-nota></p>
      <button type="button" class="flash-reiniciar" data-flash-acao="rever">Rever respostas</button>
    </div>
    <div class="quiz-controls" data-quiz-controls>
      <button type="button" class="flash-reiniciar" data-flash-acao="quiz-anterior" disabled>Anterior</button>
      <button type="button" class="quiz-proximo" data-flash-acao="quiz-proximo" disabled>Responder para continuar</button>
    </div>
    <button type="button" class="flash-reiniciar quiz-reiniciar" data-flash-acao="reiniciar">Recomeçar quiz</button>
  </div>`;
}

function renderFlashcardsClassicos(cartoes) {
  const cards = cartoes
    .map(
      (cartao, indice) => `<article class="flash-card flash-card-classico">
        <div class="flash-card-topo"><span class="flash-num">Cartão ${indice + 1}</span></div>
        <h3 class="flash-pergunta">${escaparHtml(cartao.pergunta)}</h3>
        <button type="button" class="flash-revelar" data-flash-revelar aria-expanded="false">Mostrar resposta</button>
        <div class="flash-explica" data-flash-resposta hidden><strong>Resposta</strong><p>${escaparHtml(cartao.resposta)}</p></div>
      </article>`
    )
    .join("");

  return `<div class="flash-quiz">
    <div class="flash-placar">
      <span>${cartoes.length} cartões · revele a resposta quando quiser</span>
      <button type="button" class="flash-reiniciar" data-flash-acao="reiniciar">Reiniciar</button>
    </div>
    <div class="flash-lista">${cards}</div>
  </div>`;
}

function textoFlashcards(cartoes) {
  return cartoes
    .map(
      (cartao, indice) =>
        `${indice + 1}. ${cartao.pergunta}\nResposta correta: ${cartao.opcoes[cartao.correta]}${
          cartao.explicacao ? `\nExplicação: ${cartao.explicacao}` : ""
        }`
    )
    .join("\n\n");
}

function textoFlashcardsClassicos(cartoes) {
  return cartoes.map((cartao, indice) => `${indice + 1}. ${cartao.pergunta}\nResposta: ${cartao.resposta}`).join("\n\n");
}

function responderFlashcard(botao) {
  const cartao = botao.closest(".flash-card");
  if (!cartao || cartao.dataset.respondido === "1") return;
  const correta = Number(cartao.dataset.correta);
  const escolhida = Number(botao.dataset.flashOpcao);
  const acertou = escolhida === correta;
  cartao.dataset.respondido = "1";
  cartao.classList.add("respondido", acertou ? "acertou" : "errou");
  cartao.querySelectorAll("[data-flash-opcao]").forEach((opcao, indice) => {
    opcao.disabled = true;
    if (indice === correta) opcao.classList.add("correta");
    else if (indice === escolhida) opcao.classList.add("errada");
  });
  const resultado = cartao.querySelector(".flash-resultado");
  if (resultado) {
    resultado.textContent = acertou ? "Acertou" : "Errou";
    resultado.classList.add(acertou ? "ok" : "nao");
  }
  const explicacao = cartao.querySelector(".flash-explica");
  if (explicacao) explicacao.hidden = false;
  atualizarPlacarFlashcards();
  atualizarQuizEstudio();
}

function atualizarPlacarFlashcards() {
  const placar = document.querySelector("#studio-result [data-flash-acertos]");
  if (!placar) return;
  placar.textContent = document.querySelectorAll("#studio-result .flash-card.acertou").length;
}

function atualizarQuizEstudio() {
  const quiz = document.querySelector("#studio-result .quiz-estudio");
  if (!quiz) return;
  const indice = Number(quiz.dataset.quizIndice);
  const total = Number(quiz.dataset.quizTotal);
  const pergunta = quiz.querySelector(`[data-flash-index="${indice}"]`);
  const respondida = pergunta?.dataset.respondido === "1";
  const progresso = quiz.querySelector("[data-quiz-progresso]");
  const anterior = quiz.querySelector('[data-flash-acao="quiz-anterior"]');
  const proximo = quiz.querySelector('[data-flash-acao="quiz-proximo"]');
  if (progresso) progresso.textContent = `Pergunta ${indice + 1} de ${total}`;
  if (anterior) anterior.disabled = indice === 0;
  if (proximo) {
    proximo.disabled = !respondida;
    proximo.textContent = indice === total - 1 ? "Finalizar quiz" : "Próxima pergunta";
  }
}

function navegarQuizEstudio(acao) {
  const quiz = document.querySelector("#studio-result .quiz-estudio");
  if (!quiz) return;
  const cards = [...quiz.querySelectorAll(".quiz-pergunta")];
  const total = cards.length;
  let indice = Number(quiz.dataset.quizIndice);
  if (acao === "rever") {
    cards.forEach((card) => (card.hidden = false));
    quiz.querySelector("[data-quiz-controls]").hidden = true;
    quiz.querySelector("[data-quiz-conclusao]").hidden = true;
    return;
  }
  if (acao === "quiz-anterior") indice = Math.max(0, indice - 1);
  else if (acao === "quiz-proximo") {
    if (cards[indice]?.dataset.respondido !== "1") return;
    if (indice === total - 1) {
      cards.forEach((card) => (card.hidden = true));
      quiz.querySelector("[data-quiz-controls]").hidden = true;
      quiz.querySelector("[data-quiz-conclusao]").hidden = false;
      const acertos = Number(quiz.querySelector("[data-flash-acertos]")?.textContent || 0);
      const percentual = total ? Math.round((acertos / total) * 100) : 0;
      quiz.querySelector("[data-quiz-nota]").textContent = `${percentual}% · ${acertos} de ${total} respostas corretas`;
      return;
    }
    indice += 1;
  }
  cards.forEach((card, cardIndice) => (card.hidden = cardIndice !== indice));
  quiz.dataset.quizIndice = String(indice);
  atualizarQuizEstudio();
}

function reiniciarFlashcards() {
  document.querySelectorAll("#studio-result .flash-card").forEach((cartao) => {
    const botaoRevelar = cartao.querySelector("[data-flash-revelar]");
    if (botaoRevelar) {
      const resposta = cartao.querySelector("[data-flash-resposta]");
      if (resposta) resposta.hidden = true;
      botaoRevelar.textContent = "Mostrar resposta";
      botaoRevelar.setAttribute("aria-expanded", "false");
      return;
    }
    delete cartao.dataset.respondido;
    cartao.classList.remove("respondido", "acertou", "errou");
    const resultado = cartao.querySelector(".flash-resultado");
    if (resultado) {
      resultado.textContent = "";
      resultado.classList.remove("ok", "nao");
    }
    cartao.querySelectorAll("[data-flash-opcao]").forEach((opcao) => {
      opcao.disabled = false;
      opcao.classList.remove("correta", "errada");
    });
    const explicacao = cartao.querySelector(".flash-explica");
    if (explicacao) explicacao.hidden = true;
  });
  const quiz = document.querySelector("#studio-result .quiz-estudio");
  if (quiz) {
    quiz.dataset.quizIndice = "0";
    quiz.querySelectorAll(".quiz-pergunta").forEach((card, indice) => (card.hidden = indice !== 0));
    quiz.querySelector("[data-quiz-conclusao]").hidden = true;
    quiz.querySelector("[data-quiz-controls]").hidden = false;
    quiz.querySelector("[data-quiz-nota]").textContent = "";
    atualizarQuizEstudio();
  }
  atualizarPlacarFlashcards();
}

function htmlPesquisandoWeb(shopping = false) {
  const icones = shopping
    ? `
      <span class="web-searching-icon" style="background:#ee4d2d" title="Shopee">S</span>
      <span class="web-searching-icon" style="background:#e60014" title="Americanas">a</span>
      <span class="web-searching-icon" style="background:#ffe600;color:#2d3277" title="Mercado Livre">M</span>
    `
    : `
      <span class="web-searching-icon" style="background:#4285f4" title="Google">G</span>
      <span class="web-searching-icon" style="background:#10b981" title="Web">W</span>
      <span class="web-searching-icon" style="background:#6366f1" title="Deep Research">R</span>
    `;
  return `<div class="web-searching-pill" role="status" aria-live="polite">
    <span>Pesquisando</span>
    <span class="web-searching-icons" aria-hidden="true">${icones}</span>
  </div>`;
}

async function gerarTextoEstudio(texto, meta, chave) {
  const modoEscolha = chave === "flashcards" && estado.estudioOpcoes.modo === "escolha";
  const modoClassico = chave === "flashcards" && estado.estudioOpcoes.modo === "classico";
  const modoQuiz = chave === "quiz";
  const modoInterativo = modoEscolha || modoQuiz;
  const modoShopping = chave === "shopping";
  const rotulosCopiar = {
    tradutor: "Copiar tradução",
    reescritor: "Copiar texto",
    resumidor: "Copiar resumo",
    email: "Copiar e-mail",
    flashcards: "Copiar cartões",
    quiz: "Copiar quiz",
    gramatica: "Copiar revisão",
    shopping: "Copiar comparação"
  };
  const rotuloCopiar = chave === "codigo" ? "Copiar código" : rotulosCopiar[chave] || "Copiar";
  const acaoCopiar = chave === "codigo" ? "copiar-codigo" : "copiar";
  const acoes = [
    { acao: acaoCopiar, icone: "#i-copiar", rotulo: rotuloCopiar },
    ...(["flashcards", "quiz"].includes(chave) ? [] : [{ acao: "canvas", icone: "#i-canvas", rotulo: "Canvas" }]),
    ...(chave === "email" ? [{ acao: "abrir-email", icone: "#i-email", rotulo: "Abrir no e-mail" }] : []),
    { acao: "regenerar", icone: "#i-atualizar", rotulo: chave === "imagens" ? "Nova versão" : "Regenerar" }
  ];
  const caixa = $("studio-result");
  caixa.hidden = false;
  caixa.innerHTML = `<article class="studio-card">
    <header class="studio-card-head">
      <span class="studio-card-tag">${escaparHtml(meta.chip)}</span>
      <span class="studio-card-status gerando" id="studio-status">${modoShopping ? "Pesquisando na web" : "Gerando"}</span>
      <button type="button" class="studio-cancelar" data-studio-acao="cancelar">Cancelar</button>
    </header>
    <div class="md studio-md" id="studio-saida">${
      modoShopping
        ? htmlPesquisandoWeb(true)
        : `<p class="empty-note">${
            modoInterativo
              ? modoQuiz ? "Preparando as perguntas…" : "Preparando os cartões com alternativas…"
              : modoClassico ? "Preparando os cartões de pergunta e resposta…" : "Preparando a resposta…"
          }</p>`
    }</div>
    <footer class="studio-card-foot" id="studio-foot" hidden>
      <span class="studio-card-tag" id="studio-modelo-tag">${escaparHtml(nomeModelo(estado.modelo))}</span>
      <div class="studio-card-btns">
        ${acoes.map(({ acao, icone, rotulo }) => `<button type="button" data-studio-acao="${acao}"><svg class="ico"><use href="${icone}" /></svg>${rotulo}</button>`).join("")}
      </div>
    </footer>
  </article>`;

  const saida = $("studio-saida");
  const status = $("studio-status");
  const anexosUsados = estado.anexos.map((anexo) => ({ ...anexo }));
  const promptFinal = montarPromptComAnexos(texto, anexosUsados).trim() || texto;
  limparAnexos();

  estado.estudioGerando = true;
  estado.estudioAbort?.abort?.();
  const controlador = new AbortController();
  estado.estudioAbort = controlador;
  atualizarStudioEnviar();

  const onChunk = modoInterativo || modoClassico
    ? () => {}
    : (delta, completo) => {
        saida.innerHTML = renderizarMarkdown(completo || delta);
        saida.scrollTop = saida.scrollHeight;
      };

  try {
    const opcoes = {
      systemInstruction: instrucaoEstudio(chave, meta, modoInterativo || modoClassico),
      signal: controlador.signal,
      reasoningLevel: "Alto",
      shopping: modoShopping
        ? {
            loja: estado.estudioOpcoes.loja,
            foco: estado.estudioOpcoes.ordenar
          }
        : null,
      webSearch: modoShopping
        ? { ativo: true, profundidade: "basica", maxResultados: 8, idioma: "pt-BR", incluirFontes: true }
        : false
    };
    const resultado = unoRouter
      ? await unoRouter.enviarChatUnoRouterStream(promptFinal, estado.modelo, [], onChunk, opcoes)
      : await enviarChatLegado(promptFinal, [], onChunk, controlador.signal, opcoes);

    if (controlador.signal.aborted) return;
    const resposta = (resultado?.texto || "").trim();
    const fontes = Array.isArray(resultado?.fontes) ? resultado.fontes : [];
    const buscasWeb = Array.isArray(resultado?.buscasWeb) ? resultado.buscasWeb : [];
    let cartoes = [];
    let cartoesClassicos = [];
    let textoResultado = resposta;
    if (modoInterativo) {
      cartoes = parsearFlashcards(resposta).map(embaralharFlashcard);
      if (cartoes.length) {
        textoResultado = textoFlashcards(cartoes);
        saida.classList.add("studio-md-flash");
        saida.innerHTML = renderFlashcardsQuiz(cartoes, modoQuiz ? "quiz" : "flashcards");
      }
    } else if (modoClassico) {
      cartoesClassicos = parsearFlashcardsClassicos(resposta);
      if (cartoesClassicos.length) {
        textoResultado = textoFlashcardsClassicos(cartoesClassicos);
        saida.classList.add("studio-md-flash");
        saida.innerHTML = renderFlashcardsClassicos(cartoesClassicos);
      }
    }
    if (!cartoes.length && !cartoesClassicos.length) {
      saida.innerHTML =
        renderSaidaEstudio(chave, resposta, texto, fontes, buscasWeb) ||
        `<p class="empty-note">Sem resposta textual.</p>`;
    }
    status.classList.remove("gerando");
    status.textContent = "Concluído";
    caixa.querySelector('[data-studio-acao="cancelar"]')?.setAttribute("hidden", "");
    $("studio-foot").hidden = false;
    estado.estudioUltimo = { chave, prompt: texto, texto: textoResultado, fontes, anexos: anexosUsados };

    if (resposta) {
      adicionarCriacao({
        tipo: chave === "codigo" ? "codigo" : "texto",
        ferramenta: chave,
        titulo: texto.replace(/\s+/g, " ").slice(0, 70),
        prompt: texto,
        texto: textoResultado.slice(0, 20000)
      });
      toast(
        cartoes.length
          ? modoQuiz
            ? `${cartoes.length} perguntas prontas. Responda uma questão por vez.`
            : `${cartoes.length} flashcards prontos. Escolha uma resposta em cada cartão.`
          : cartoesClassicos.length
            ? `${cartoesClassicos.length} flashcards prontos. Toque para revelar cada resposta.`
            : modoInterativo || modoClassico
              ? "Não foi possível estruturar as perguntas; a resposta foi exibida em texto."
              : "Resultado salvo na Biblioteca."
      );
    }
  } catch (erro) {
    if (erro?.name === "AbortError") return;
    status.classList.remove("gerando");
    status.textContent = "Falhou";
    caixa.querySelector('[data-studio-acao="cancelar"]')?.setAttribute("hidden", "");
    saida.innerHTML = `<p class="studio-erro">${escaparHtml(erro?.message || "Não foi possível gerar agora. Tente novamente.")}</p>`;
  } finally {
    if (estado.estudioAbort === controlador) {
      estado.estudioGerando = false;
      estado.estudioAbort = null;
      atualizarStudioEnviar();
    }
  }
}

function renderSaidaEstudio(chave, resposta, textoOriginal, fontes = [], buscasWeb = []) {
  const markdown = aplicarCitacoesInline(renderizarMarkdown(resposta), fontes);
  const original = textoOriginal.trim() || "Conteúdo enviado nos arquivos anexados";
  if (["tradutor", "reescritor", "gramatica"].includes(chave)) {
    const rotulos = {
      tradutor: ["Texto original", "Tradução"],
      reescritor: ["Texto original", "Texto reescrito"],
      gramatica: ["Texto original", "Texto revisado"]
    }[chave];
    return `<div class="studio-compare-grid">
      <section class="studio-compare-panel">
        <h3>${rotulos[0]}</h3>
        <div class="studio-compare-content">${escaparHtml(original)}</div>
      </section>
      <section class="studio-compare-panel studio-compare-result">
        <h3>${rotulos[1]}</h3>
        <div class="studio-compare-content md">${markdown}</div>
      </section>
    </div>`;
  }
  if (chave === "email") {
    const { assunto, corpo } = partesEmailEstudio(resposta);
    return `<article class="studio-email-preview">
      <div class="studio-email-heading"><svg class="ico"><use href="#i-email" /></svg><span>Prévia do e-mail</span></div>
      <div class="studio-email-body">
        ${assunto ? `<div class="studio-email-subject"><strong>Assunto</strong><span>${escaparHtml(assunto)}</span></div>` : ""}
        <div class="md">${renderizarMarkdown(corpo || resposta)}</div>
      </div>
    </article>`;
  }
  if (chave === "resumidor") {
    return `<article class="studio-summary-output">
      <div class="studio-summary-heading"><svg class="ico"><use href="#i-resumo" /></svg><span>Resumo</span></div>
      <div class="md">${markdown}</div>
    </article>`;
  }
  if (chave === "codigo") {
    return `<article class="studio-code-output">
      <div class="studio-code-heading"><svg class="ico"><use href="#i-codigo" /></svg><span>Resultado do código</span></div>
      <div class="md">${markdown}</div>
    </article>`;
  }
  if (chave === "shopping") {
    const fontesHtml = renderizarResultadosWeb({ fontes, buscasWeb, streaming: false }, { shopping: true });
    const avisoFontes = fontes.some((fonte) => fonte?.url)
      ? ""
      : `<p class="studio-shopping-warning">Nenhuma oferta verificável foi encontrada nas lojas consultadas. Tente outro modelo ou confira os resultados diretamente nas lojas.</p>`;
    return `<div class="studio-shopping-output">
      <div class="studio-shopping-heading">
        <div class="studio-shopping-heading-title"><svg class="ico"><use href="#i-cesta" /></svg><span>Pesquisa de produtos</span></div>
        <span class="studio-shopping-live"><span></span> Pesquisa na Web</span>
      </div>
      <div class="studio-shopping-answer md">${markdown}</div>
      ${fontesHtml}
      ${avisoFontes}
      ${fontes.length ? `<p class="studio-shopping-disclaimer">Preços, estoque, frete e condições podem mudar. Confirme os detalhes na loja antes de comprar.</p>` : ""}
    </div>`;
  }
  return markdown;
}

function extrairCodigoEstudio(texto) {
  const blocos = [...String(texto || "").matchAll(/```[^\r\n]*\r?\n([\s\S]*?)```/g)]
    .map(([, codigo]) => codigo.replace(/\r?\n$/, ""))
    .filter(Boolean);
  return blocos.length ? blocos.join("\n\n") : String(texto || "");
}

function partesEmailEstudio(texto) {
  const match = String(texto || "").match(/^\s*\*{0,2}(?:assunto|subject)\*{0,2}\s*:\s*(.+?)\s*$/im);
  const assunto = match?.[1]?.replace(/\*+/g, "").trim() || "";
  const corpo = match ? String(texto).replace(match[0], "").trim() : String(texto || "").trim();
  return { assunto, corpo };
}

/* ========================= Biblioteca ========================= */

function chaveBiblioteca() {
  return `willian_biblioteca_${estado.usuario?.uid || "local"}`;
}

function carregarBiblioteca() {
  try {
    const bruto = JSON.parse(localStorage.getItem(chaveBiblioteca()) || "[]");
    estado.biblioteca = Array.isArray(bruto) ? bruto : [];
  } catch {
    estado.biblioteca = [];
  }
}

function salvarBiblioteca() {
  try {
    localStorage.setItem(chaveBiblioteca(), JSON.stringify(estado.biblioteca.slice(0, 60)));
    return true;
  } catch {
    return false;
  }
}

function adicionarCriacao(criacao) {
  const urlImagem = criacao.tipo === "imagem" && /^data:image\//i.test(criacao.url || "") ? criacao.url : "";
  const totalImagemArmazenada = estado.biblioteca.reduce(
    (total, item) => total + (item.tipo === "imagem" && /^data:image\//i.test(item.url || "") ? item.url.length : 0),
    0
  );
  if (urlImagem && (urlImagem.length > 450000 || totalImagemArmazenada + urlImagem.length > 1200000)) {
    return false;
  }
  const novaCriacao = { id: idUnico(), criadoEm: Date.now(), ...criacao };
  estado.biblioteca.unshift(novaCriacao);
  if (estado.biblioteca.length > 60) estado.biblioteca.length = 60;
  const salva = salvarBiblioteca();
  if (!salva) {
    estado.biblioteca = estado.biblioteca.filter((item) => item.id !== novaCriacao.id);
    if (estado.view === "biblioteca") renderBiblioteca();
    return false;
  }
  if (estado.view === "biblioteca") renderBiblioteca();
  return true;
}

function apagarCriacao(id) {
  estado.biblioteca = estado.biblioteca.filter((criacao) => criacao.id !== id);
  salvarBiblioteca();
  renderBiblioteca();
}

function limparBiblioteca() {
  if (!estado.biblioteca.length) {
    toast("A Biblioteca já está vazia.");
    return;
  }
  if (!window.confirm("Apagar todas as criações da Biblioteca?")) return;
  estado.biblioteca = [];
  salvarBiblioteca();
  renderBiblioteca();
  toast("Biblioteca limpa.");
}

function formatarDataCriacao(ts) {
  return new Date(ts).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function renderBiblioteca() {
  const filtro = estado.bibFiltro || "tudo";
  document.querySelectorAll("[data-bib-filtro]").forEach((aba) => {
    aba.classList.toggle("active", aba.dataset.bibFiltro === filtro);
  });

  const itens = estado.biblioteca.filter((criacao) => filtro === "tudo" || criacao.tipo === filtro);
  const grade = $("bib-grid");

  if (!itens.length) {
    const vazio =
      filtro === "tudo"
        ? "Crie imagens, códigos e textos no Estúdio IA e eles aparecem aqui."
        : "Nada neste filtro ainda. Gere algo novo no Estúdio IA.";
    grade.innerHTML = `<div class="bib-empty">
      <svg class="ico"><use href="#i-pasta" /></svg>
      <h2>Nada por aqui ainda</h2>
      <p>${escaparHtml(vazio)}</p>
      <button type="button" class="primary-btn" data-bib-abrir-estudio>Abrir Estúdio IA</button>
    </div>`;
    return;
  }

  grade.innerHTML = itens
    .map((criacao) => {
      const ehImagem = criacao.tipo === "imagem";
      const rotuloTipo = ehImagem ? "Imagem" : criacao.tipo === "codigo" ? "Código" : "Texto";
      const icone = ehImagem ? "#i-canvas" : criacao.tipo === "codigo" ? "#i-codigo" : "#i-livro";
      const miniatura = ehImagem
        ? `<img src="${escaparHtml(criacao.url)}" alt="" loading="lazy" />`
        : `<span class="bib-excerto">${escaparHtml((criacao.texto || criacao.prompt || "").slice(0, 320))}</span>`;
      return `<article class="bib-card" data-bib-id="${criacao.id}">
        <button type="button" class="bib-thumb ${ehImagem ? "" : "bib-thumb-texto"}" data-bib-abrir="${criacao.id}" aria-label="Abrir criação">
          ${ehImagem ? miniatura : `<svg class="ico"><use href="${icone}" /></svg>${miniatura}`}
        </button>
        <button type="button" class="bib-del" data-bib-apagar="${criacao.id}" aria-label="Apagar criação" title="Apagar">
          <svg class="ico"><use href="#i-lixeira" /></svg>
        </button>
        <div class="bib-info">
          <strong>${escaparHtml(criacao.titulo || "Criação sem título")}</strong>
          <span>${rotuloTipo} · ${formatarDataCriacao(criacao.criadoEm || Date.now())}</span>
          <div class="bib-actions">
            <button type="button" data-bib-copy="${criacao.id}">Copiar</button>
            <button type="button" data-bib-download="${criacao.id}">Baixar</button>
          </div>
        </div>
      </article>`;
    })
    .join("");
}

function abrirCriacao(id) {
  const criacao = estado.biblioteca.find((item) => item.id === id);
  if (!criacao) return;
  if (criacao.tipo === "imagem" && criacao.url) {
    window.open(criacao.url, "_blank", "noopener");
    return;
  }
  abrirCanvas(criacao.texto || criacao.prompt || "");
}

function copiarCriacao(id) {
  const criacao = estado.biblioteca.find((item) => item.id === id);
  if (!criacao) return;
  copiarTexto(criacao.tipo === "imagem" ? criacao.prompt || "" : criacao.texto || criacao.prompt || "");
}

function baixarCriacao(id) {
  const criacao = estado.biblioteca.find((item) => item.id === id);
  if (!criacao) return;
  if (criacao.tipo === "imagem") {
    baixarImagemPng(criacao.url);
    return;
  }
  const arquivo = new Blob([criacao.texto || criacao.prompt || ""], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${String(criacao.titulo || "criacao").replace(/[<>:"/\\|?*\x00-\x1F]/g, "-").slice(0, 80)}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}


/* ========================= Notas ========================= */
const CHAVE_NOTAS = "willian_notas";
const CATEGORIAS_NOTAS = ["Trabalho", "Estudos", "Pessoal", "Ideias", "Geral"];
const ICONE_CATEGORIA_NOTA = {
  Trabalho: "#i-config",
  Estudos: "#i-livro",
  Pessoal: "#i-usuario",
  Ideias: "#i-spark",
  Geral: "#i-canvas"
};

function lerNotas() {
  try {
    const registros = JSON.parse(localStorage.getItem(CHAVE_NOTAS) || "[]");
    if (!Array.isArray(registros)) throw new TypeError("O formato armazenado não é uma lista.");
    return registros
      .filter((nota) => nota && typeof nota === "object")
      .map((nota) => ({
        id: String(nota.id || idUnico()),
        titulo: String(nota.titulo || "").slice(0, 120),
        texto: String(nota.texto || ""),
        categoria: CATEGORIAS_NOTAS.includes(nota.categoria) ? nota.categoria : "Geral",
        etiquetas: Array.isArray(nota.etiquetas) ? nota.etiquetas.map(String).slice(0, 12) : [],
        fixada: Boolean(nota.fixada),
        criadaEm: Number(nota.criadaEm || nota.atualizadoEm) || Date.now(),
        atualizadoEm: Number(nota.atualizadoEm) || Date.now()
      }));
  } catch (erro) {
    console.error("[Notas] Não foi possível ler os dados locais:", erro);
    toast("As notas salvas estão inválidas e não puderam ser carregadas.");
    return [];
  }
}

function salvarNotas() {
  try {
    localStorage.setItem(CHAVE_NOTAS, JSON.stringify(estado.notas));
    return true;
  } catch (erro) {
    console.error("[Notas] Não foi possível salvar:", erro);
    toast("Não foi possível salvar a nota neste navegador.");
    return false;
  }
}

function normalizarBuscaNota(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function renderNotas() {
  estado.notas = lerNotas();
  const lista = $("notas-lista");
  const resumo = $("notas-resumo");
  if (!lista || !resumo) return;

  const termo = normalizarBuscaNota($("notas-busca").value);
  const categoria = $("notas-filtro").value;
  const encontradas = estado.notas
    .filter((nota) => categoria === "todas" || nota.categoria === categoria)
    .filter((nota) =>
      normalizarBuscaNota([nota.titulo, nota.texto, nota.categoria, ...nota.etiquetas].join(" ")).includes(termo)
    )
    .sort((a, b) => Number(b.fixada) - Number(a.fixada) || b.atualizadoEm - a.atualizadoEm);

  resumo.innerHTML = `
    <article class="notes-stat"><span>Notas no espaço</span><strong>${estado.notas.length}</strong></article>
    <article class="notes-stat"><span>Fixadas</span><strong>${estado.notas.filter((nota) => nota.fixada).length}</strong></article>
    <article class="notes-stat"><span>Resultados</span><strong>${encontradas.length}</strong></article>`;

  if (!encontradas.length) {
    lista.innerHTML = `<div class="notes-empty"><span class="notes-empty-icon"><svg class="ico"><use href="#i-canvas" /></svg></span>
      <strong>${estado.notas.length ? "Nenhuma nota corresponde à busca" : "Seu espaço ainda está vazio"}</strong>
      <p>${estado.notas.length ? "Tente outra palavra ou categoria." : "Crie uma nota para registrar ideias, decisões ou próximos passos."}</p>
      ${estado.notas.length ? "" : '<button type="button" class="ghost-btn" data-nota-criar>Escrever a primeira nota</button>'}
    </div>`;
    return;
  }

  lista.innerHTML = encontradas
    .map((nota) => {
      const icone = ICONE_CATEGORIA_NOTA[nota.categoria] || ICONE_CATEGORIA_NOTA.Geral;
      const data = new Date(nota.atualizadoEm);
      const dataLegivel = Number.isNaN(data.getTime())
        ? "Data indisponível"
        : data.toLocaleString("pt-BR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
      const etiquetas = nota.etiquetas
        .map((etiqueta) => `<span class="note-tag">#${escaparHtml(etiqueta)}</span>`)
        .join("");
      const texto = nota.texto.trim();
      return `<article class="note-card ${nota.fixada ? "fixada" : ""}">
        <div class="note-card-top">
          <span class="note-category"><svg class="ico"><use href="${icone}" /></svg>${escaparHtml(nota.categoria)}</span>
          <button type="button" class="note-pin ${nota.fixada ? "ativo" : ""}" data-nota-fixar="${escaparHtml(nota.id)}" aria-label="${nota.fixada ? "Desafixar" : "Fixar"} nota" title="${nota.fixada ? "Desafixar nota" : "Fixar nota"}">✦</button>
        </div>
        <h2>${escaparHtml(nota.titulo || "Nota sem título")}</h2>
        <p class="note-preview">${escaparHtml(texto.slice(0, 360) || "Sem conteúdo adicional.")}${texto.length > 360 ? "…" : ""}</p>
        ${etiquetas ? `<div class="note-tags">${etiquetas}</div>` : ""}
        <div class="note-card-meta"><span>${dataLegivel}</span><span>${texto.length.toLocaleString("pt-BR")} caracteres</span></div>
        <footer class="note-card-actions">
          <button type="button" class="note-action" data-nota-editar="${escaparHtml(nota.id)}"><svg class="ico"><use href="#i-nova" /></svg>Editar</button>
          <button type="button" class="note-action" data-nota-copiar="${escaparHtml(nota.id)}"><svg class="ico"><use href="#i-copiar" /></svg>Copiar</button>
          <button type="button" class="note-action note-action-delete" data-nota-apagar="${escaparHtml(nota.id)}" aria-label="Apagar nota"><svg class="ico"><use href="#i-lixeira" /></svg></button>
        </footer>
      </article>`;
    })
    .join("");
}

function abrirEditorNota(id = "") {
  const nota = id ? estado.notas.find((item) => item.id === id) : null;
  if (id && !nota) return;
  estado.notaEditandoId = nota?.id || null;
  $("nota-editor-titulo").textContent = nota ? "Editar nota" : "Nova nota";
  $("nota-titulo").value = nota?.titulo || "";
  $("nota-categoria").value = nota?.categoria || "Geral";
  $("nota-etiquetas").value = nota?.etiquetas?.join(", ") || "";
  $("nota-texto").value = nota?.texto || "";
  $("nota-contagem").textContent = `${$("nota-texto").value.length.toLocaleString("pt-BR")} caracteres`;
  $("nota-editor").hidden = false;
  $("nota-editor").scrollIntoView({ behavior: "smooth", block: "nearest" });
  $("nota-titulo").focus();
}

function novaNota() {
  abrirEditorNota();
}

function fecharEditorNota() {
  $("nota-editor").hidden = true;
  $("form-nota").reset();
  estado.notaEditandoId = null;
}

function salvarNotaFormulario(evento) {
  evento.preventDefault();
  const titulo = $("nota-titulo").value.trim();
  const texto = $("nota-texto").value.trim();
  if (!titulo) {
    toast("Adicione um título para salvar a nota.");
    $("nota-titulo").focus();
    return;
  }
  const agora = Date.now();
  const etiquetas = [...new Set(
    $("nota-etiquetas").value
      .split(",")
      .map((etiqueta) => etiqueta.trim().replace(/^#/, "").slice(0, 32))
      .filter(Boolean)
  )].slice(0, 12);
  const existente = estado.notas.find((nota) => nota.id === estado.notaEditandoId);
  const nota = {
    id: existente?.id || idUnico(),
    titulo,
    texto,
    categoria: CATEGORIAS_NOTAS.includes($("nota-categoria").value) ? $("nota-categoria").value : "Geral",
    etiquetas,
    fixada: Boolean(existente?.fixada),
    criadaEm: existente?.criadaEm || agora,
    atualizadoEm: agora
  };
  estado.notas = estado.notas.filter((item) => item.id !== nota.id);
  estado.notas.unshift(nota);
  if (!salvarNotas()) return;
  fecharEditorNota();
  renderNotas();
  toast(existente ? "Nota atualizada." : "Nota salva.");
}

function apagarNota(id) {
  if (!window.confirm("Apagar esta nota? Esta ação não pode ser desfeita.")) return;
  estado.notas = estado.notas.filter((nota) => nota.id !== id);
  if (!salvarNotas()) return;
  renderNotas();
  toast("Nota apagada.");
}

function fixarNota(id) {
  const nota = estado.notas.find((item) => item.id === id);
  if (!nota) return;
  nota.fixada = !nota.fixada;
  nota.atualizadoEm = Date.now();
  if (!salvarNotas()) return;
  renderNotas();
}

async function copiarNota(id) {
  const nota = estado.notas.find((item) => item.id === id);
  if (!nota) return;
  const markdown = [
    `# ${nota.titulo}`,
    "",
    `**Categoria:** ${nota.categoria}`,
    nota.etiquetas.length ? `**Etiquetas:** ${nota.etiquetas.map((item) => `#${item}`).join(" ")}` : "",
    "",
    nota.texto
  ].filter(Boolean).join("\n");
  try {
    await navigator.clipboard.writeText(markdown);
    toast("Nota copiada.");
  } catch {
    toast("Não foi possível copiar a nota.");
  }
}

/* ========================= Pomodoro ========================= */
const CHAVE_POMODORO = "willian_pomodoro";
const CIRCUNFERENCIA_POMODORO = 2 * Math.PI * 96;

function renderPomodoro() {
  if (!estado.pomodoro.hydrated) {
    try {
      const salvo = JSON.parse(localStorage.getItem(CHAVE_POMODORO) || "null");
      if (salvo && typeof salvo === "object") {
        estado.pomodoro.mode = salvo.mode === "pausa" ? "pausa" : "foco";
        estado.pomodoro.focusMinutes = Math.min(120, Math.max(1, Number(salvo.focusMinutes) || 25));
        estado.pomodoro.breakMinutes = Math.min(60, Math.max(1, Number(salvo.breakMinutes) || 5));
        estado.pomodoro.cycles = Math.max(0, Number(salvo.cycles) || 0);
        estado.pomodoro.remaining = Math.max(0, Number(salvo.remaining) || estado.pomodoro.focusMinutes * 60);
        if (salvo.running && Number(salvo.endsAt) > Date.now()) {
          estado.pomodoro.running = true;
          estado.pomodoro.endsAt = Number(salvo.endsAt);
          estado.pomodoro.remaining = Math.ceil((estado.pomodoro.endsAt - Date.now()) / 1000);
          iniciarIntervaloPomodoro();
        } else if (salvo.running) {
          estado.pomodoro.running = false;
          estado.pomodoro.remaining = 0;
          estado.pomodoro.endsAt = null;
          concluirPomodoro();
        }
      }
    } catch (erro) {
      console.error("[Pomodoro] Não foi possível recuperar a sessão:", erro);
      toast("A sessão anterior do Pomodoro não pôde ser recuperada.");
    }
    estado.pomodoro.hydrated = true;
  }
  $("pomodoro-foco-min").value = String(estado.pomodoro.focusMinutes);
  $("pomodoro-pausa-min").value = String(estado.pomodoro.breakMinutes);
  atualizarTimerPomodoro();
}

function duracaoPomodoroAtual() {
  return (estado.pomodoro.mode === "foco" ? estado.pomodoro.focusMinutes : estado.pomodoro.breakMinutes) * 60;
}

function persistirPomodoro() {
  try {
    localStorage.setItem(
      CHAVE_POMODORO,
      JSON.stringify({
        running: estado.pomodoro.running,
        remaining: estado.pomodoro.remaining,
        endsAt: estado.pomodoro.endsAt,
        mode: estado.pomodoro.mode,
        focusMinutes: estado.pomodoro.focusMinutes,
        breakMinutes: estado.pomodoro.breakMinutes,
        cycles: estado.pomodoro.cycles
      })
    );
  } catch (erro) {
    console.error("[Pomodoro] Não foi possível salvar a sessão:", erro);
    toast("Não foi possível salvar o estado do cronômetro.");
  }
}

function atualizarTimerPomodoro() {
  const m = Math.floor(estado.pomodoro.remaining / 60);
  const s = estado.pomodoro.remaining % 60;
  $("pomodoro-timer").textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  const total = duracaoPomodoroAtual();
  const progresso = Math.min(1, Math.max(0, (total - estado.pomodoro.remaining) / total));
  const arco = $("pomodoro-progresso");
  arco.style.strokeDasharray = String(CIRCUNFERENCIA_POMODORO);
  arco.style.strokeDashoffset = String(CIRCUNFERENCIA_POMODORO * (1 - progresso));
  arco.setAttribute("aria-label", `${Math.round(progresso * 100)}% da sessão concluída`);
  $("pomodoro-modo-label").textContent = estado.pomodoro.mode === "foco" ? "SESSÃO DE FOCO" : "PAUSA";
  $("pomodoro-status").textContent = estado.pomodoro.running
    ? "Sessão em andamento"
    : estado.pomodoro.remaining === total
      ? "Pronto para começar"
      : "Sessão pausada";
  $("btn-pomodoro-toggle").querySelector("span").textContent = estado.pomodoro.running
    ? "Pausar sessão"
    : estado.pomodoro.mode === "foco"
      ? "Iniciar foco"
      : "Iniciar pausa";
  $("btn-pomodoro-modo").textContent = estado.pomodoro.mode === "foco" ? "Trocar para pausa" : "Trocar para foco";
  $("pomodoro-ciclos").textContent = `${estado.pomodoro.cycles} ${estado.pomodoro.cycles === 1 ? "ciclo concluído" : "ciclos concluídos"}`;
  $("pomodoro-proxima").textContent = estado.pomodoro.mode === "foco" ? "Próxima: pausa curta" : "Próxima: foco";
}

function iniciarIntervaloPomodoro() {
  if (estado.pomodoro.intervalo) clearInterval(estado.pomodoro.intervalo);
  estado.pomodoro.intervalo = setInterval(() => {
    estado.pomodoro.remaining = Math.max(0, Math.ceil((estado.pomodoro.endsAt - Date.now()) / 1000));
    if (estado.pomodoro.remaining <= 0) concluirPomodoro();
    else atualizarTimerPomodoro();
  }, 250);
}

function togglePomodoro() {
  if (estado.pomodoro.running) {
    estado.pomodoro.remaining = Math.max(0, Math.ceil((estado.pomodoro.endsAt - Date.now()) / 1000));
    if (estado.pomodoro.intervalo) clearInterval(estado.pomodoro.intervalo);
    estado.pomodoro.intervalo = null;
    estado.pomodoro.running = false;
    estado.pomodoro.endsAt = null;
    atualizarTimerPomodoro();
    persistirPomodoro();
    return;
  }
  estado.pomodoro.running = true;
  estado.pomodoro.endsAt = Date.now() + estado.pomodoro.remaining * 1000;
  iniciarIntervaloPomodoro();
  atualizarTimerPomodoro();
  persistirPomodoro();
}

function concluirPomodoro() {
  const modoConcluido = estado.pomodoro.mode;
  if (estado.pomodoro.intervalo) clearInterval(estado.pomodoro.intervalo);
  estado.pomodoro.intervalo = null;
  estado.pomodoro.running = false;
  estado.pomodoro.endsAt = null;
  if (modoConcluido === "foco") estado.pomodoro.cycles += 1;
  estado.pomodoro.mode = modoConcluido === "foco" ? "pausa" : "foco";
  estado.pomodoro.remaining = duracaoPomodoroAtual();
  atualizarTimerPomodoro();
  persistirPomodoro();
  toast(modoConcluido === "foco" ? "Foco concluído. Hora de fazer uma pausa." : "Pausa concluída. Pronto para focar.");
}

function resetPomodoro() {
  if (estado.pomodoro.intervalo) clearInterval(estado.pomodoro.intervalo);
  estado.pomodoro.intervalo = null;
  estado.pomodoro.running = false;
  estado.pomodoro.endsAt = null;
  estado.pomodoro.remaining = duracaoPomodoroAtual();
  atualizarTimerPomodoro();
  persistirPomodoro();
}

function alternarModoPomodoro() {
  if (estado.pomodoro.intervalo) clearInterval(estado.pomodoro.intervalo);
  estado.pomodoro.intervalo = null;
  estado.pomodoro.running = false;
  estado.pomodoro.endsAt = null;
  estado.pomodoro.mode = estado.pomodoro.mode === "foco" ? "pausa" : "foco";
  estado.pomodoro.remaining = duracaoPomodoroAtual();
  atualizarTimerPomodoro();
  persistirPomodoro();
}

function aplicarTemposPomodoro() {
  const foco = Number($("pomodoro-foco-min").value);
  const pausa = Number($("pomodoro-pausa-min").value);
  if (!Number.isInteger(foco) || foco < 1 || foco > 120 || !Number.isInteger(pausa) || pausa < 1 || pausa > 60) {
    toast("Informe foco de 1–120 minutos e pausa de 1–60 minutos.");
    return;
  }
  if (estado.pomodoro.intervalo) clearInterval(estado.pomodoro.intervalo);
  estado.pomodoro.intervalo = null;
  estado.pomodoro.running = false;
  estado.pomodoro.endsAt = null;
  estado.pomodoro.focusMinutes = foco;
  estado.pomodoro.breakMinutes = pausa;
  estado.pomodoro.remaining = duracaoPomodoroAtual();
  atualizarTimerPomodoro();
  persistirPomodoro();
  toast("Tempos do Pomodoro atualizados.");
}

/* ========================= Finanças ========================= */
const PRODUTOS_FINANCEIROS = {
  cdb: { nome: "CDB / RDB", tributacao: "regressiva" },
  lci: { nome: "LCI", tributacao: "isenta" },
  lca: { nome: "LCA", tributacao: "isenta" },
  tesouro: { nome: "Tesouro Selic", tributacao: "regressiva" },
  prefixado: { nome: "Renda fixa prefixada", tributacao: "regressiva" },
  poupanca: { nome: "Poupança", tributacao: "isenta" }
};

function renderTaxasFinancas() {
  const taxas = estado.financas.taxas;
  $("fin-selic-atual").textContent = taxas ? `${numeroBr(taxas.selicAnual, 2)}% a.a.` : estado.financas.carregando ? "…" : "Indisponível";
  $("fin-cdi-atual").textContent = taxas ? `${numeroBr(taxas.cdiAnual, 2)}% a.a.` : estado.financas.carregando ? "…" : "Indisponível";
  $("fin-selic-data").textContent = taxas ? `Meta em ${taxas.dataSelic || "data não informada"}` : "Série SGS 432";
  $("fin-cdi-data").textContent = taxas ? `CDI diário de ${taxas.dataCdi || "data não informada"}` : "Série SGS 12";
  $("fin-taxas-status").textContent = estado.financas.erro
    ? estado.financas.erro
    : taxas
      ? `${taxas.fonte} · consulte a oferta no banco`
      : "Consultando taxas oficiais no Banco Central…";
  $("btn-fin-atualizar").disabled = estado.financas.carregando;
  $("btn-fin-atualizar").classList.toggle("girando", estado.financas.carregando);
}

async function carregarTaxasFinancas(forcar = false) {
  if (estado.financas.carregando) return;
  estado.financas.carregando = true;
  estado.financas.erro = "";
  renderTaxasFinancas();
  try {
    const resposta = await fetch(`/api/financas/referencias${forcar ? "?forcar=1" : ""}`);
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) throw new Error(dados.erro || `Falha ao buscar taxas (HTTP ${resposta.status}).`);
    estado.financas.taxas = dados;
  } catch (erro) {
    estado.financas.erro = erro?.message || "Não foi possível carregar as taxas oficiais.";
    console.error("[Finanças] Falha ao consultar o Banco Central:", erro);
    toast(estado.financas.erro);
  } finally {
    estado.financas.carregando = false;
    renderTaxasFinancas();
  }
}

function renderFinancas() {
  renderTaxasFinancas();
  atualizarCamposProdutoFinancas();
  renderOpenFinance();
  if (!estado.financas.taxas && !estado.financas.carregando) carregarTaxasFinancas();
}

function atualizarCamposProdutoFinancas() {
  const produto = $("fin-produto").value;
  const taxa = $("fin-taxa-oferta");
  const produtoAnterior = taxa.dataset.produto;
  if (produtoAnterior) estado.financas.taxasUsuario[produtoAnterior] = taxa.value;

  const configuracoes = {
    cdb: ["Rentabilidade informada pelo banco", "% CDI", "Copie o percentual da oferta (por exemplo, 105% do CDI).", 0, 300, 100],
    lci: ["Rentabilidade informada pelo banco", "% CDI", "Copie o percentual da LCI no aplicativo ou contrato.", 0, 300, 100],
    lca: ["Rentabilidade informada pelo banco", "% CDI", "Copie o percentual da LCA no aplicativo ou contrato.", 0, 300, 100],
    tesouro: ["Spread sobre a Selic meta", "% a.a.", "Informe o ágio ou deságio anual do título; zero usa a Selic meta oficial.", -20, 20, 0],
    prefixado: ["Taxa anual contratada", "% a.a.", "Use a taxa anual indicada na oferta da instituição.", 0, 100, 12],
    poupanca: ["Taxa de referência", "% a.a.", "Estimativa pela regra vigente, sem adicionar a TR.", 0, 100, 0]
  };
  const [rotulo, unidade, ajuda, minimo, maximo, padrao] = configuracoes[produto] || configuracoes.cdb;
  $("fin-taxa-campo").hidden = produto === "poupanca";
  $("fin-taxa-rotulo").textContent = rotulo;
  $("fin-taxa-unidade").textContent = unidade;
  $("fin-taxa-ajuda").textContent = ajuda;
  taxa.min = String(minimo);
  taxa.max = String(maximo);
  taxa.value = estado.financas.taxasUsuario[produto] ?? String(padrao);
  taxa.dataset.produto = produto;
  if (produto === "tesouro" && $("fin-banco").value === "") $("fin-banco").value = "Tesouro Direto";
}

function calcularTaxaAnualFinancas(produto, valorTaxa) {
  const taxas = estado.financas.taxas;
  if (["cdb", "lci", "lca"].includes(produto)) {
    if (!taxas) throw new Error("A taxa CDI oficial ainda não está disponível. Tente atualizar as referências.");
    return (Math.pow(1 + (taxas.cdiDiario * (valorTaxa / 100)) / 100, 252) - 1) * 100;
  }
  if (produto === "tesouro") {
    if (!taxas) throw new Error("A taxa Selic oficial ainda não está disponível. Tente atualizar as referências.");
    return taxas.selicAnual + valorTaxa;
  }
  if (produto === "poupanca") {
    if (!taxas) throw new Error("A Selic oficial ainda não está disponível para estimar a poupança.");
    return taxas.selicAnual > 8.5 ? (Math.pow(1.005, 12) - 1) * 100 : taxas.selicAnual * 0.7;
  }
  return valorTaxa;
}

const CHAVE_CONTAS_IMPORTADAS = "willian_finance_statements_";

function chaveContasImportadas() {
  return `${CHAVE_CONTAS_IMPORTADAS}${estado.usuario?.uid || "local"}`;
}

function lerContasImportadas() {
  try {
    const registros = JSON.parse(localStorage.getItem(chaveContasImportadas()) || "[]");
    if (!Array.isArray(registros)) throw new TypeError("Os saldos locais não estão em uma lista.");
    return registros.filter((conta) =>
      conta &&
      typeof conta.institution === "string" &&
      typeof conta.name === "string" &&
      Number.isFinite(conta.balance) &&
      /^[A-Z]{3}$/.test(conta.currencyCode)
    ).slice(0, 100);
  } catch (erro) {
    console.error("[Finanças] Não foi possível ler os saldos importados:", erro);
    estado.openFinance.erro = "Não foi possível carregar os saldos salvos neste navegador.";
    return [];
  }
}

function salvarContasImportadas(contas) {
  try {
    localStorage.setItem(chaveContasImportadas(), JSON.stringify(contas.slice(0, 100)));
    return true;
  } catch (erro) {
    console.error("[Finanças] Não foi possível salvar os saldos importados:", erro);
    estado.openFinance.erro = "Não foi possível salvar os saldos neste navegador. Libere espaço e tente novamente.";
    return false;
  }
}

function renderOpenFinance() {
  const contas = lerContasImportadas();
  const total = contas
    .filter((conta) => conta.currencyCode === "BRL")
    .reduce((soma, conta) => soma + conta.balance, 0);
  const instituicoes = new Set(contas.map((conta) => conta.institution));
  $("fin-openfinance-total").textContent = moedaBr(total);
  $("fin-openfinance-banks").textContent = contas.length
    ? `${contas.length} ${contas.length === 1 ? "conta" : "contas"} · ${instituicoes.size} ${instituicoes.size === 1 ? "instituição" : "instituições"}`
    : "Nenhuma conta importada";
  $("btn-fin-openfinance-conectar").disabled = estado.openFinance.carregando;
  $("btn-fin-openfinance-conectar").classList.toggle("carregando", estado.openFinance.carregando);

  const status = $("fin-openfinance-status");
  status.textContent = estado.openFinance.erro
    ? estado.openFinance.erro
    : estado.openFinance.carregando
      ? "Lendo seu extrato localmente…"
      : contas.length
        ? "Saldos armazenados apenas neste navegador. Importe outro extrato para atualizar."
        : "Importe um extrato OFX ou CSV. O arquivo é lido no navegador e não é enviado a nenhum serviço.";

  const agrupadas = new Map();
  contas.forEach((conta) => {
    if (!agrupadas.has(conta.institution)) agrupadas.set(conta.institution, []);
    agrupadas.get(conta.institution).push(conta);
  });
  const lista = $("fin-openfinance-connections");
  if (!contas.length) {
    lista.innerHTML = `<div class="finance-openfinance-empty"><span class="finance-openfinance-empty-icon"><svg class="ico"><use href="#i-casa" /></svg></span><strong>Seus dados ficam no seu dispositivo</strong><p>Selecione um extrato OFX ou CSV com coluna Saldo ou Balance. A importação não acessa sua conta bancária.</p></div>`;
    return;
  }

  lista.innerHTML = Array.from(agrupadas, ([instituicao, contasInstituicao]) => {
    const atualizado = contasInstituicao
      .map((conta) => conta.updatedAt)
      .filter(Boolean)
      .sort()
      .pop();
    const linhas = contasInstituicao.map((conta) => `
      <li><span><strong>${escaparHtml(conta.name)}</strong><small>${escaparHtml([conta.type, conta.currencyCode].filter(Boolean).join(" · "))}</small></span>
      <b>${escaparHtml(moedaBr(conta.balance))}</b></li>`).join("");
    return `<article class="finance-connection-card">
      <header><span class="finance-bank-mark"><svg class="ico"><use href="#i-casa" /></svg></span>
        <div><strong>${escaparHtml(instituicao)}</strong><small>${atualizado ? `Importado em ${escaparHtml(formatarDataHoraBrasil(atualizado))}` : "Extrato local"}</small></div>
        <button type="button" class="finance-disconnect" data-openfinance-remover="${escaparHtml(instituicao)}" aria-label="Remover saldos de ${escaparHtml(instituicao)}" title="Remover saldos">Remover</button>
      </header>
      <ul>${linhas}</ul>
    </article>`;
  }).join("");
}

async function importarExtratoFinanceiro(evento) {
  const input = evento.currentTarget;
  const arquivo = input.files?.[0];
  if (!arquivo) return;
  if (arquivo.size > 5 * 1024 * 1024) {
    toast("O arquivo excede o limite de 5 MB.");
    input.value = "";
    return;
  }
  estado.openFinance.carregando = true;
  estado.openFinance.erro = "";
  renderOpenFinance();
  try {
    const extrato = interpretarExtratoFinanceiro(await arquivo.text(), arquivo.name);
    const contasExistentes = lerContasImportadas();
    const chaveConta = (conta) => [
      conta.institution,
      conta.name,
      conta.type || "",
      conta.currencyCode
    ].map((parte) => String(parte).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()).join("|");
    const porChave = new Map(contasExistentes.map((conta) => [chaveConta(conta), conta]));
    const atualizado = new Date().toISOString();
    extrato.forEach((conta) => porChave.set(chaveConta(conta), { ...conta, updatedAt: atualizado }));
    const contas = Array.from(porChave.values());
    if (contas.length > 100) throw new Error("O limite local é de 100 contas. Remova alguns saldos antes de importar.");
    if (!salvarContasImportadas(contas)) throw new Error(estado.openFinance.erro);
    estado.openFinance.erro = "";
    toast(`${extrato.length} ${extrato.length === 1 ? "conta importada" : "contas importadas"} com sucesso.`);
  } catch (erro) {
    estado.openFinance.erro = erro?.message || "Não foi possível importar este extrato.";
    console.error("[Finanças] Falha ao importar extrato:", erro);
    toast(estado.openFinance.erro);
  } finally {
    estado.openFinance.carregando = false;
    input.value = "";
    renderOpenFinance();
  }
}

function removerSaldosInstituicao(instituicao) {
  if (!window.confirm(`Remover os saldos importados de ${instituicao}?`)) return;
  const restantes = lerContasImportadas().filter((conta) => conta.institution !== instituicao);
  if (!salvarContasImportadas(restantes)) {
    toast(estado.openFinance.erro);
    renderOpenFinance();
    return;
  }
  estado.openFinance.erro = "";
  renderOpenFinance();
  toast(`Saldos de ${instituicao} removidos.`);
}

function simularInvestimento(evento) {
  evento.preventDefault();
  const produto = $("fin-produto").value;
  const banco = $("fin-banco").value;
  const tipo = PRODUTOS_FINANCEIROS[produto];
  const resultado = $("fin-investimento-resultado");
  if (!tipo) {
    resultado.innerHTML = `<p class="finance-error" role="alert">Selecione uma aplicação válida.</p>`;
    return;
  }

  try {
    const taxaAnual = calcularTaxaAnualFinancas(produto, Number($("fin-taxa-oferta").value));
    const simulacao = simularRendaFixa({
      capitalInicial: Number($("fin-capital-inicial").value),
      aporteMensal: Number($("fin-aporte-mensal").value),
      meses: Number($("fin-prazo-meses").value),
      taxaAnual,
      tributacao: tipo.tributacao
    });
    const impostoTotal = simulacao.impostoIR + simulacao.impostoIOF;
    const parteRendimento = simulacao.saldoLiquido
      ? Math.min(100, Math.max(0, (simulacao.rendimentoLiquido / simulacao.saldoLiquido) * 100))
      : 0;
    const taxaRotulo = produto === "cdb" || produto === "lci" || produto === "lca"
      ? `${numeroBr(Number($("fin-taxa-oferta").value), 2)}% do CDI`
      : produto === "tesouro"
        ? `Selic meta ${numeroBr(estado.financas.taxas.selicAnual, 2)}% ${Number($("fin-taxa-oferta").value) >= 0 ? "+" : ""}${numeroBr(Number($("fin-taxa-oferta").value), 2)} p.p.`
        : produto === "poupanca"
          ? "Regra da poupança, sem TR"
          : `${numeroBr(taxaAnual, 2)}% a.a.`;

    resultado.innerHTML = `
      <div class="finance-result-heading">
        <div><span class="finance-result-kicker">CENÁRIO ESTIMADO</span><h3>${escaparHtml(tipo.nome)} · ${escaparHtml(banco || "Instituição não informada")}</h3></div>
        <span class="finance-result-rate">${numeroBr(taxaAnual, 2)}% a.a. efetivos</span>
      </div>
      <div class="finance-result-grid">
        <article class="finance-result-main"><span>Saldo líquido estimado</span><strong>${moedaBr(simulacao.saldoLiquido)}</strong><small>Após impostos estimados</small></article>
        <article><span>Total investido</span><strong>${moedaBr(simulacao.totalInvestido)}</strong></article>
        <article><span>Rendimento líquido</span><strong>${moedaBr(simulacao.rendimentoLiquido)}</strong></article>
        <article><span>IR + IOF estimados</span><strong>${moedaBr(impostoTotal)}</strong></article>
      </div>
      <div class="finance-result-bar" role="img" aria-label="Rendimento líquido representa ${numeroBr(parteRendimento, 1)}% do saldo">
        <span style="width:${parteRendimento.toFixed(2)}%"></span>
      </div>
      <p class="finance-result-foot">${escaparHtml(taxaRotulo)} · ${Number($("fin-prazo-meses").value)} meses · aportes no fim de cada mês. Imposto de renda: ${moedaBr(simulacao.impostoIR)}; IOF: ${moedaBr(simulacao.impostoIOF)}.</p>`;
  } catch (erro) {
    resultado.innerHTML = `<p class="finance-error" role="alert">${escaparHtml(erro?.message || "Não foi possível calcular esta simulação.")}</p>`;
  }
}

function abrirFinTool(chave) {
  const meta = chave === "juros" ? { titulo: "Juros compostos", eyebrow: "Investimento" } : { titulo: "Parcela (PMT)", eyebrow: "Financiamento" };
  $("fin-titulo").textContent = meta.titulo;
  $("fin-eyebrow").textContent = meta.eyebrow;
  $("financas-painel").hidden = false;
  const corpo = $("fin-corpo");
  if (chave === "juros") {
    corpo.innerHTML = `<div class="agro-form">
      ${campoAgro({ chave: "principal", rotulo: "Capital inicial", valor: 1000, sufixo: "R$", prefixo: "fin" })}
      ${campoAgro({ chave: "taxa", rotulo: "Taxa mensal", valor: 1, sufixo: "%", prefixo: "fin" })}
      ${campoAgro({ chave: "meses", rotulo: "Meses", valor: 12, sufixo: "meses", prefixo: "fin" })}
    </div><div class="agro-resultado" id="fin-resultado"></div>`;
  } else {
    corpo.innerHTML = `<div class="agro-form">
      ${campoAgro({ chave: "pv", rotulo: "Valor financiado", valor: 10000, sufixo: "R$", prefixo: "fin" })}
      ${campoAgro({ chave: "taxa", rotulo: "Taxa mensal", valor: 1.5, sufixo: "%", prefixo: "fin" })}
      ${campoAgro({ chave: "n", rotulo: "Parcelas", valor: 12, sufixo: "meses", prefixo: "fin" })}
    </div><div class="agro-resultado" id="fin-resultado"></div>`;
  }
  corpo.dataset.fin = chave;
  atualizarFin();
}
function fecharFinTool() { $("financas-painel").hidden = true; $("fin-corpo").innerHTML = ""; }
function atualizarFin() {
  const corpo = $("fin-corpo");
  const chave = corpo.dataset.fin;
  const v = {};
  corpo.querySelectorAll("[data-campo]").forEach((campo) => {
    v[campo.dataset.campo] = campo.value;
  });
  if (chave === "juros") {
    const p = numeroCampo(v.principal); const i = numeroCampo(v.taxa) / 100; const n = numeroCampo(v.meses);
    const m = p * Math.pow(1 + i, n);
    $("fin-resultado").innerHTML = chipsResultado([["Montante final", moedaBr(m), true], ["Juros", moedaBr(m - p)], ["Capital", moedaBr(p)]]);
  } else {
    const pv = numeroCampo(v.pv); const i = numeroCampo(v.taxa) / 100; const n = numeroCampo(v.n);
    const pmt = i > 0 ? pv * (i * Math.pow(1+i,n)) / (Math.pow(1+i,n)-1) : pv / (n || 1);
    $("fin-resultado").innerHTML = chipsResultado([["Parcela mensal", moedaBr(pmt), true], ["Total pago", moedaBr(pmt * n)], ["Juros totais", moedaBr(pmt * n - pv)]]);
  }
}

/* ========================= Eventos ========================= */

function ligarEventos() {
  renderStudioToolsGrid();

  $("btn-tema-topo").addEventListener("click", () => {
    aplicarTema(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });

  $("select-tema").addEventListener("change", (evento) => aplicarTema(evento.target.value));

  $("paleta-cores").addEventListener("click", (evento) => {
    const swatch = evento.target.closest("[data-cor-tema]");
    if (!swatch) return;
    aplicarCor(swatch.dataset.corTema);
  });

  $("btn-modelo").addEventListener("click", (evento) => {
    evento.stopPropagation();
    const menu = $("menu-modelos");
    const abrir = menu.hidden;
    menu.hidden = !abrir;
    $("btn-modelo").setAttribute("aria-expanded", String(abrir));
    if (abrir) {
      requestAnimationFrame(() => ajustarMenuNaViewport(menu, $("btn-modelo"), { preferirCima: true }));
    } else {
      fecharSubmenuRaciocinio(menu);
      limparPosicaoMenu(menu);
    }
  });

  $("menu-modelos").addEventListener("click", (evento) => {
    const opcao = evento.target.closest(".model-option");
    if (opcao) selecionarModelo(opcao.dataset.modelo);
  });

  document.addEventListener("click", (evento) => {
    const menu = evento.target.closest(".model-menu");
    const alternador = evento.target.closest("[data-reasoning-toggle]");
    if (menu && alternador) {
      const submenu = alternador.nextElementSibling;
      submenu.hidden = !submenu.hidden;
      alternador.setAttribute("aria-expanded", String(!submenu.hidden));
      alternador.closest(".reasoning-control").classList.toggle("open", !submenu.hidden);
      return;
    }

    const nivel = evento.target.closest("[data-reasoning-level]");
    if (!menu || !nivel) return;
    estado.nivelPensamento = nivel.dataset.reasoningLevel;
    localStorage.setItem("willian_nivel_pensamento", estado.nivelPensamento);
    document.querySelectorAll("[data-reasoning-level]").forEach((opcao) => {
      const selecionado = opcao.dataset.reasoningLevel === estado.nivelPensamento;
      opcao.classList.toggle("selected", selecionado);
      opcao.setAttribute("aria-checked", String(selecionado));
    });
    document.querySelectorAll(".reasoning-current").forEach((rotulo) => {
      rotulo.textContent = nivel.querySelector("strong")?.textContent || nivel.textContent.trim();
    });
    menu.querySelectorAll("[data-reasoning-toggle]").forEach((botao) => {
      botao.setAttribute("aria-expanded", "false");
      botao.nextElementSibling.hidden = true;
      botao.closest(".reasoning-control").classList.remove("open");
    });
  });

  $("select-modelo-settings").addEventListener("change", (evento) => selecionarModelo(evento.target.value));

  document.addEventListener("click", (evento) => {
    if (!evento.target.closest(".model-picker")) {
      const menu = $("menu-modelos");
      fecharSubmenuRaciocinio(menu);
      menu.hidden = true;
      limparPosicaoMenu(menu);
      $("btn-modelo").setAttribute("aria-expanded", "false");
    }
    if (!evento.target.closest(".studio-model")) {
      const menuStudio = $("studio-modelo-menu");
      fecharSubmenuRaciocinio(menuStudio);
      menuStudio.hidden = true;
      limparPosicaoMenu(menuStudio);
      $("studio-modelo-btn").setAttribute("aria-expanded", "false");
    }
    if (!evento.target.closest(".studio-composer")) {
      $("studio-tools-menu").hidden = true;
      $("studio-attach-menu").hidden = true;
      $("studio-modo").setAttribute("aria-expanded", "false");
      $("studio-anexar").setAttribute("aria-expanded", "false");
    }
    if (!evento.target.closest("#studio-options")) {
      document.querySelectorAll("#studio-options .studio-opt-menu").forEach((item) => (item.hidden = true));
      document.querySelectorAll("[data-opt-toggle]").forEach((item) => item.setAttribute("aria-expanded", "false"));
    }
  });

  $("composer-mode").addEventListener("click", (evento) => {
    evento.stopPropagation();
    const menu = $("menu-anexos");
    menu.hidden = !menu.hidden;
    $("btn-anexar").setAttribute("aria-expanded", String(!menu.hidden));
  });

  $("btn-perfil").addEventListener("click", () => mudarView("settings"));

  $("btn-nova-conversa").addEventListener("click", () => {
    novaConversa();
    fecharSidebarMobile();
  });

  $("lista-conversas").addEventListener("click", (evento) => {
    const apagar = evento.target.closest("[data-apagar]");
    if (apagar) {
      apagarConversa(apagar.dataset.apagar);
      return;
    }
    const abrir = evento.target.closest("[data-abrir]");
    if (abrir) abrirConversa(abrir.dataset.abrir);
  });

  $("estudos-grid").addEventListener("click", (evento) => {
    const sugestao = evento.target.closest("[data-estudo]");
    if (sugestao) pedirEstudo(sugestao.dataset.estudo);
  });
  $("estudos-busca").addEventListener("input", filtrarEstudos);

  $("btn-estudos-copiar").addEventListener("click", () => {
    copiarTexto(markdownCardEstudos(), $("btn-estudos-copiar"));
  });

  $("musica-form").addEventListener("submit", (evento) => {
    evento.preventDefault();
    const termo = $("musica-busca").value.trim();
    if (termo.length < 2) {
      toast("Digite o nome da música ou do artista.");
      return;
    }
    buscarMusicasAula(termo);
  });

  $("musica-resultados").addEventListener("click", (evento) => {
    const botao = evento.target.closest(".musica-resultado");
    if (!botao) return;
    abrirAulaMusica(botao.dataset.artista, botao.dataset.titulo);
  });

  $("btn-musica-copiar").addEventListener("click", () => {
    if (!markdownAulaAtual) {
      toast("Monte uma aula antes de copiar.");
      return;
    }
    copiarTexto(markdownAulaAtual, $("btn-musica-copiar"));
  });

  const iniciarAulaAoVivo = () => {
    abrirVoz({
      modo: "violao",
      contexto: ultimaAulaMusica
        ? {
            titulo: ultimaAulaMusica.titulo,
            artista: ultimaAulaMusica.artista,
            acordes: ultimaAulaMusica.acordes
          }
        : null
    });
  };
  $("btn-musica-vivo").addEventListener("click", iniciarAulaAoVivo);
  $("btn-musica-vivo-opcao").addEventListener("click", iniciarAulaAoVivo);

  $("varzia-ligas").addEventListener("click", (evento) => {
    const aba = evento.target.closest("[data-liga]");
    if (!aba) return;
    estado.liga = aba.dataset.liga;
    $("varzia-escalacao").hidden = true;
    estado.escalacaoAtual = null;
    carregarEspn();
  });

  $("btn-atualizar-espn").addEventListener("click", () => carregarEspn(true));

  $("varzia-jogos").addEventListener("click", (evento) => {
    const escalacao = evento.target.closest("[data-escalacao]");
    if (escalacao) {
      abrirEscalacao(escalacao.dataset.escalacao);
      return;
    }
    const perguntar = evento.target.closest("[data-pergunta-evento]");
    if (perguntar) {
      const jogo = estado.eventosEspn[perguntar.dataset.perguntaEvento];
      if (!jogo) return;
      enviarMensagem(
        `Sobre ${jogo.Casa} x ${jogo.Fora} pela ${jogo.liga}: qual o contexto, o placar ou andamento e o que observar no jogo?`
      );
    }
  });

  $("varzia-escalacao").addEventListener("click", (evento) => {
    const aba = evento.target.closest("[data-time]");
    if (aba) {
      if (!estado.escalacaoAtual) return;
      estado.escalacaoAtual.timeIndice = Number(aba.dataset.time) || 0;
      renderEscalacao();
      return;
    }
    if (evento.target.closest("[data-analisar-escalacao]")) {
      const markdown = escalacaoEmMarkdown();
      if (markdown) {
        enviarMensagem(
          `Analise esta escalação como um comentarista de TV, destacando a formação, os pontos fortes e o que observar no jogo:\n\n${markdown}`
        );
      }
    }
  });
  $("btn-copiar-escalacao").addEventListener("click", copiarEscalacao);
  $("btn-fechar-escalacao").addEventListener("click", () => {
    $("varzia-escalacao").hidden = true;
    estado.escalacaoAtual = null;
  });

  $("agro-tiles").addEventListener("click", (evento) => {
    const tile = evento.target.closest("[data-ferramenta]");
    if (tile) abrirFerramenta(tile.dataset.ferramenta);
  });
  $("btn-ferramenta-fechar").addEventListener("click", fecharFerramenta);
  $("ferramenta-corpo").addEventListener("input", (evento) => {
    const campo = evento.target.dataset.campo;
    if (!campo) return;
    if (estado.agroFerramenta === "revisoes" && campo !== "tipo") salvarRevisaoAtual();
    atualizarFerramenta();
  });
  $("ferramenta-corpo").addEventListener("change", (evento) => {
    const campo = evento.target.dataset.campo;
    if (!campo) return;
    if (estado.agroFerramenta === "revisoes" && campo === "tipo") {
      salvarRevisaoAtual();
      estado.agroRevisaoTipo = evento.target.value;
      renderizarFerramentaAtual();
      return;
    }
    if (estado.agroFerramenta === "revisoes") salvarRevisaoAtual();
    atualizarFerramenta();
  });
  $("ferramenta-corpo").addEventListener("click", (evento) => {
    const botao = evento.target.closest("[data-acao-ferramenta]");
    if (botao) tratarAcaoFerramenta(botao.dataset.acaoFerramenta, botao.dataset.id);
  });

  $("varzia-sugestoes").addEventListener("click", (evento) => {
    const chip = evento.target.closest("[data-pergunta]");
    if (chip) enviarMensagem(chip.dataset.pergunta);
  });

  $("form-cidade").addEventListener("submit", (evento) => {
    evento.preventDefault();
    carregarAgro($("input-cidade").value);
  });

  $("btn-agro-ia").addEventListener("click", () => {
    if (!estado.agro) {
      toast("Consulte uma cidade primeiro.");
      return;
    }
    enviarMensagem(
      "Analise a chuva, a previsão e a umidade do solo desta janela e recomende a melhor janela para plantio, pulverização e colheita."
    );
  });

  $("feed-inner").addEventListener("click", (evento) => {
    const copiarMsg = evento.target.closest("[data-copiar]");
    if (copiarMsg) {
      const conversa = conversaAtual();
      const mensagem = conversa?.mensagens[Number(copiarMsg.dataset.copiar)];
      if (mensagem?.text) copiarTexto(mensagem.text, copiarMsg);
      return;
    }
    const copiarCodigo = evento.target.closest("[data-codigo]");
    if (copiarCodigo) copiarTexto(decodeURIComponent(copiarCodigo.dataset.codigo), copiarCodigo);
    const abrirNoCanvas = evento.target.closest("[data-canvas]");
    if (abrirNoCanvas) {
      const conversa = conversaAtual();
      const mensagem = conversa?.mensagens[Number(abrirNoCanvas.dataset.canvas)];
      if (mensagem?.text) abrirCanvas(mensagem.text);
    }
  });

  $("input-prompt").addEventListener("input", () => {
    ajustarAlturaInput();
    atualizarBotaoEnviar();
  });

  $("input-prompt").addEventListener("keydown", (evento) => {
    if (evento.key === "Enter" && !evento.shiftKey) {
      evento.preventDefault();
      enviarMensagem();
    }
  });

  $("btn-enviar").addEventListener("click", () => enviarMensagem());
  $("btn-parar").addEventListener("click", pararGeracao);

  $("btn-anexar").addEventListener("click", (evento) => {
    evento.stopPropagation();
    const menu = $("menu-anexos");
    menu.hidden = !menu.hidden;
    $("btn-anexar").setAttribute("aria-expanded", String(!menu.hidden));
  });

  $("menu-anexos").addEventListener("click", (evento) => {
    const view = evento.target.closest("[data-view]")?.dataset.view;
    const tool = evento.target.closest("[data-estudio]")?.dataset.estudio;
    const acao = evento.target.closest("[data-acao]")?.dataset.acao;
    if (!view && !tool && !acao) return;
    $("menu-anexos").hidden = true;
    $("btn-anexar").setAttribute("aria-expanded", "false");
    if (view) mudarView(view);
    else if (tool) {
      mudarView("estudio");
      abrirEstudioTool(tool);
    } else if (acao === "arquivo") $("input-arquivo").click();
    else if (acao === "codigo") abrirCriadorCodigo();
    else if (acao === "canvas") abrirCanvas($("input-prompt").value.trim());
  });

  $("input-arquivo").addEventListener("change", async (evento) => {
    await processarArquivos(evento.target.files);
    evento.target.value = "";
  });

  for (const id of ["anexos", "studio-anexos"]) {
    $(id).addEventListener("click", (evento) => {
      const botao = evento.target.closest("[data-remover-anexo]");
      if (!botao) return;
      estado.anexos = estado.anexos.filter((anexo) => String(anexo.id) !== String(botao.dataset.removerAnexo));
      renderAnexos();
      atualizarBotaoEnviar();
      atualizarStudioEnviar();
    });
  }

  $("btn-canvas-fechar").addEventListener("click", fecharCanvas);
  $("btn-canvas-usar").addEventListener("click", usarCanvasNoChat);
  $("btn-canvas-copiar").addEventListener("click", async () => {
    const texto = $("canvas-editor").value.trim();
    if (!texto) {
      toast("O canvas está vazio.");
      return;
    }
    try {
      await navigator.clipboard.writeText(texto);
      toast("Canvas copiado.");
    } catch {
      toast("Não foi possível copiar automaticamente.");
    }
  });
  $("canvas-editor").addEventListener("input", atualizarPreviewCanvas);
  $("canvas-panel").addEventListener("click", (evento) => {
    if (evento.target === $("canvas-panel")) fecharCanvas();
  });

  document.addEventListener("click", (evento) => {
    if (!evento.target.closest(".attach-wrap")) {
      $("menu-anexos").hidden = true;
      $("btn-anexar").setAttribute("aria-expanded", "false");
    }
  });

  $("btn-voz-rapida").addEventListener("click", abrirVoz);

  $("btn-limpar-modo-chat")?.addEventListener("click", desativarModoEstudioNoChat);

  $("btn-web-search")?.addEventListener("click", () => {
    estado.webSearch = !estado.webSearch;
    $("btn-web-search").classList.toggle("ativo", estado.webSearch);
    $("btn-web-search").setAttribute("aria-pressed", String(estado.webSearch));
    toast(estado.webSearch ? "Pesquisa profunda na Web ativada." : "Pesquisa na Web desativada.");
  });

  $("voz-modos")?.addEventListener("click", (evento) => {
    const btn = evento.target.closest(".voice-mode-btn");
    if (!btn) return;
    const modo = btn.dataset.vozModo;
    document.querySelectorAll("#voz-modos .voice-mode-btn").forEach((b) => {
      const ativo = b === btn;
      b.classList.toggle("active", ativo);
      b.setAttribute("aria-selected", String(ativo));
    });
    if (modo === "entrevista") {
      $("form-voz-entrevista").hidden = false;
      if (estado.voz) {
        estado.voz.encerrar("troca-modo");
        finalizarVoz();
      }
      $("voz-titulo").textContent = "Entrevista · Simulação";
      statusVoz("Configure a vaga acima e clique em Iniciar.");
      $("entrevista-cargo")?.focus();
    } else {
      $("form-voz-entrevista").hidden = true;
      if ($("voice-overlay").classList.contains("modo-entrevista")) {
        estado.voz?.encerrar("troca-modo");
        finalizarVoz();
        abrirVoz();
      }
    }
  });

  $("form-voz-entrevista")?.addEventListener("submit", (evento) => {
    evento.preventDefault();
    const cargo = $("entrevista-cargo").value.trim() || "Desenvolvedor(a) Full Stack";
    const nivel = $("entrevista-nivel").value;
    const estilo = $("entrevista-estilo").value;
    const empresa = $("entrevista-empresa").value.trim();
    if (estado.voz) {
      estado.voz.encerrar("troca-modo");
      finalizarVoz();
    }
    abrirVoz({
      modo: "entrevista",
      contexto: { cargo, nivel, estilo, empresa }
    });
  });
  $("btn-fechar-voz").addEventListener("click", fecharVoz);
  $("btn-encerrar-voz").addEventListener("click", fecharVoz);
  $("btn-mudo").addEventListener("click", () => {
    if (!estado.voz) return;
    mudo = estado.voz.definirMudo(!mudo);
    $("btn-mudo-texto").textContent = mudo ? "Ativar som" : "Silenciar";
    $("btn-mudo").classList.toggle("mudo-ativo", mudo);
    definirNivelVoz(0);
    if (estado.voz.estaConectado?.()) {
      statusVoz(mudo ? "Microfone silenciado. Toque em Ativar som para falar." : rotulosVoz.conectado);
    }
  });

  $("form-voz-texto").addEventListener("submit", (evento) => {
    evento.preventDefault();
    const entrada = $("input-voz-texto");
    if (enviarTextoVoz(entrada.value)) entrada.value = "";
  });

  $("btn-sair").addEventListener("click", sair);

  // Estúdio IA
  $("studio-input").addEventListener("input", () => {
    ajustarAlturaStudio();
    atualizarStudioEnviar();
  });

  $("studio-input").addEventListener("keydown", (evento) => {
    if (evento.key === "Enter" && !evento.shiftKey) {
      evento.preventDefault();
      executarEstudioGeral();
    }
  });

  $("studio-enviar").addEventListener("click", executarEstudioGeral);
  $("studio-mic").addEventListener("click", abrirVoz);

  $("studio-modo").addEventListener("click", (evento) => {
    evento.stopPropagation();
    const menu = $("studio-tools-menu");
    menu.hidden = !menu.hidden;
    $("studio-modo").setAttribute("aria-expanded", String(!menu.hidden));
    $("studio-attach-menu").hidden = true;
  });

  $("studio-anexar").addEventListener("click", (evento) => {
    evento.stopPropagation();
    const menu = $("studio-attach-menu");
    menu.hidden = !menu.hidden;
    $("studio-anexar").setAttribute("aria-expanded", String(!menu.hidden));
    $("studio-tools-menu").hidden = true;
  });

  $("studio-tools-menu").addEventListener("click", (evento) => {
    const botao = evento.target.closest("[data-estudio-tool]");
    if (!botao) return;
    $("studio-tools-menu").hidden = true;
    $("studio-modo").setAttribute("aria-expanded", "false");
    abrirEstudioTool(botao.dataset.estudioTool);
    $("studio-input").focus();
  });

  $("studio-attach-menu").addEventListener("click", (evento) => {
    const acao = evento.target.closest("[data-studio-acao]")?.dataset.studioAcao;
    $("studio-attach-menu").hidden = true;
    $("studio-anexar").setAttribute("aria-expanded", "false");
    if (acao === "arquivo") $("input-arquivo").click();
    else if (acao === "codigo") abrirCriadorCodigo();
    else if (acao === "canvas") abrirCanvas("");
  });

  $("studio-options").addEventListener("click", (evento) => {
    const escolha = evento.target.closest("[data-opt-escolher]");
    if (escolha) {
      const id = escolha.dataset.optEscolher;
      const valor = escolha.dataset.valor;
      estado.estudioOpcoes[id] = valor;
      const meta = ESTUDIO_TOOLS[estado.estudioTool];
      const opcao = meta?.opcoes.find((item) => item.id === id);
      const rotulo = opcao?.valores.find(([v]) => v === valor)?.[1] || valor;
      const alvo = document.querySelector(`[data-opt-valor="${id}"]`);
      if (alvo) alvo.textContent = rotulo;
      document
        .querySelectorAll(`[data-opt-escolher="${id}"]`)
        .forEach((botao) => botao.classList.toggle("ativo", botao.dataset.valor === valor));
      document.querySelector(`[data-opt-menu="${id}"]`).hidden = true;
      document.querySelector(`[data-opt-toggle="${id}"]`).setAttribute("aria-expanded", "false");
      return;
    }
    const toggle = evento.target.closest("[data-opt-toggle]");
    if (toggle) {
      const id = toggle.dataset.optToggle;
      const menu = document.querySelector(`[data-opt-menu="${id}"]`);
      if (!menu) return;
      const abrir = menu.hidden;
      document.querySelectorAll("#studio-options .studio-opt-menu").forEach((item) => (item.hidden = true));
      document.querySelectorAll("[data-opt-toggle]").forEach((item) => item.setAttribute("aria-expanded", "false"));
      menu.hidden = !abrir;
      toggle.setAttribute("aria-expanded", String(abrir));
    }
  });

  $("studio-gallery").addEventListener("click", (evento) => {
    const tile = evento.target.closest("[data-exemplo]");
    if (!tile) return;
    const exemplo = ESTUDIO_TOOLS[estado.estudioTool]?.exemplos[Number(tile.dataset.exemplo)];
    if (!exemplo) return;
    $("studio-input").value = exemplo.prompt;
    ajustarAlturaStudio();
    atualizarStudioEnviar();
    $("studio-input").focus();
  });

  $("studio-result").addEventListener("click", (evento) => {
    const opcaoFlash = evento.target.closest("[data-flash-opcao]");
    if (opcaoFlash) {
      responderFlashcard(opcaoFlash);
      return;
    }
    const revelarFlashcard = evento.target.closest("[data-flash-revelar]");
    if (revelarFlashcard) {
      const resposta = revelarFlashcard.closest(".flash-card")?.querySelector("[data-flash-resposta]");
      if (!resposta) return;
      resposta.hidden = !resposta.hidden;
      revelarFlashcard.textContent = resposta.hidden ? "Mostrar resposta" : "Ocultar resposta";
      revelarFlashcard.setAttribute("aria-expanded", String(!resposta.hidden));
      return;
    }
    const acaoFlash = evento.target.closest("[data-flash-acao]")?.dataset.flashAcao;
    if (acaoFlash === "reiniciar") {
      reiniciarFlashcards();
      return;
    }
    if (["quiz-anterior", "quiz-proximo", "rever"].includes(acaoFlash)) {
      navegarQuizEstudio(acaoFlash);
      return;
    }
    const acao = evento.target.closest("[data-studio-acao]")?.dataset.studioAcao;
    if (!acao) return;
    if (acao === "cancelar") {
      cancelarEstudio();
      return;
    }
    if (acao === "variacao") {
      const ultimo = estado.estudioUltimo;
      if (ultimo?.prompt) {
        estado.anexos = (ultimo.anexos || []).map((anexo) => ({ ...anexo }));
        renderAnexos();
        $("studio-input").value = ultimo.prompt;
        ajustarAlturaStudio();
        gerarImagemEstudio(ultimo.prompt);
      }
      return;
    }
    if (acao === "baixar-imagem") {
      baixarImagemPng(estado.estudioUltimo?.url);
      return;
    }
    if (acao === "copiar-prompt") {
      copiarTexto(estado.estudioUltimo?.prompt || "");
      return;
    }
    if (acao === "copiar") {
      copiarTexto(estado.estudioUltimo?.texto || $("studio-saida")?.textContent || "");
      return;
    }
    if (acao === "copiar-codigo") {
      copiarTexto(extrairCodigoEstudio(estado.estudioUltimo?.texto || $("studio-saida")?.textContent || ""));
      return;
    }
    if (acao === "abrir-email") {
      const { assunto, corpo } = partesEmailEstudio(estado.estudioUltimo?.texto || "");
      window.location.href = `mailto:?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`;
      return;
    }
    if (acao === "canvas") {
      abrirCanvas(estado.estudioUltimo?.texto || "");
      return;
    }
    if (acao === "regenerar") {
      const ultimo = estado.estudioUltimo;
      if (ultimo?.prompt) {
        estado.anexos = (ultimo.anexos || []).map((anexo) => ({ ...anexo }));
        renderAnexos();
        $("studio-input").value = ultimo.prompt;
        ajustarAlturaStudio();
        atualizarStudioEnviar();
        executarEstudioGeral();
      }
    }
  });

  $("studio-modelo-btn").addEventListener("click", (evento) => {
    evento.stopPropagation();
    const menu = $("studio-modelo-menu");
    const abrir = menu.hidden;
    menu.hidden = !abrir;
    $("studio-modelo-btn").setAttribute("aria-expanded", String(abrir));
    if (abrir) {
      requestAnimationFrame(() => ajustarMenuNaViewport(menu, $("studio-modelo-btn"), { preferirCima: false }));
    } else {
      fecharSubmenuRaciocinio(menu);
      limparPosicaoMenu(menu);
    }
  });

  $("studio-modelo-menu").addEventListener("click", (evento) => {
    const opcao = evento.target.closest(".model-option");
    if (opcao) {
      const tipo = opcao.dataset.tipoModelo || (estado.estudioTool === "imagens" ? "imagem" : "chat");
      selecionarModelo(opcao.dataset.modelo, tipo);
    }
  });

  $("chat-mode-suggestions").addEventListener("click", (evento) => {
    const modo = evento.target.closest("[data-view]");
    if (modo) {
      if (modo.dataset.view === "chat") desativarModoEstudioNoChat();
      mudarView(modo.dataset.view);
      return;
    }
    const ferramenta = evento.target.closest("[data-estudio-tool]");
    if (!ferramenta) return;
    estado.estudioTool = ferramenta.dataset.estudioTool;
    mudarView("estudio");
    $("studio-input").focus();
  });

  $("sidebar-nav").addEventListener("click", (evento) => {
    const botao = evento.target.closest("button");
    if (!botao) return;
    if (botao.dataset.view) {
      if (botao.dataset.view === "chat") desativarModoEstudioNoChat();
      mudarView(botao.dataset.view);
    }
  });

  // Biblioteca
  $("btn-bib-estudio").addEventListener("click", () => mudarView("estudio"));
  $("btn-bib-limpar").addEventListener("click", limparBiblioteca);
  $("bib-tabs").addEventListener("click", (evento) => {
    const aba = evento.target.closest("[data-bib-filtro]");
    if (!aba) return;
    estado.bibFiltro = aba.dataset.bibFiltro;
    renderBiblioteca();
  });
  $("bib-grid").addEventListener("click", (evento) => {
    if (evento.target.closest("[data-bib-abrir-estudio]")) {
      mudarView("estudio");
      return;
    }
    const apagar = evento.target.closest("[data-bib-apagar]");
    if (apagar) {
      apagarCriacao(apagar.dataset.bibApagar);
      return;
    }
    const copiar = evento.target.closest("[data-bib-copy]");
    if (copiar) {
      copiarCriacao(copiar.dataset.bibCopy);
      return;
    }
    const baixar = evento.target.closest("[data-bib-download]");
    if (baixar) {
      baixarCriacao(baixar.dataset.bibDownload);
      return;
    }
    const abrir = evento.target.closest("[data-bib-abrir]");
    if (abrir) abrirCriacao(abrir.dataset.bibAbrir);
  });

  // Notas
  $("btn-nota-nova")?.addEventListener("click", novaNota);
  $("notas-lista")?.addEventListener("click", (e) => {
    const criar = e.target.closest("[data-nota-criar]");
    if (criar) { novaNota(); return; }
    const editar = e.target.closest("[data-nota-editar]");
    if (editar) { abrirEditorNota(editar.dataset.notaEditar); return; }
    const copiar = e.target.closest("[data-nota-copiar]");
    if (copiar) { copiarNota(copiar.dataset.notaCopiar); return; }
    const fixar = e.target.closest("[data-nota-fixar]");
    if (fixar) { fixarNota(fixar.dataset.notaFixar); return; }
    const apagar = e.target.closest("[data-nota-apagar]");
    if (apagar) apagarNota(apagar.dataset.notaApagar);
  });
  $("form-nota")?.addEventListener("submit", salvarNotaFormulario);
  $("btn-nota-fechar")?.addEventListener("click", fecharEditorNota);
  $("btn-nota-cancelar")?.addEventListener("click", fecharEditorNota);
  $("nota-texto")?.addEventListener("input", () => {
    $("nota-contagem").textContent = `${$("nota-texto").value.length.toLocaleString("pt-BR")} caracteres`;
  });
  $("notas-busca")?.addEventListener("input", renderNotas);
  $("notas-filtro")?.addEventListener("change", renderNotas);

  // Pomodoro
  $("btn-pomodoro-toggle")?.addEventListener("click", togglePomodoro);
  $("btn-pomodoro-reset")?.addEventListener("click", resetPomodoro);
  $("btn-pomodoro-modo")?.addEventListener("click", alternarModoPomodoro);
  $("btn-pomodoro-aplicar")?.addEventListener("click", aplicarTemposPomodoro);

  // Finanças
  document.querySelectorAll("[data-fin]").forEach((tile) => {
    tile.addEventListener("click", () => abrirFinTool(tile.dataset.fin));
  });
  $("btn-fin-fechar")?.addEventListener("click", fecharFinTool);
  $("btn-fin-atualizar")?.addEventListener("click", () => carregarTaxasFinancas(true));
  $("btn-fin-openfinance-conectar")?.addEventListener("click", () => $("input-openfinance-extrato")?.click());
  $("input-openfinance-extrato")?.addEventListener("change", importarExtratoFinanceiro);
  $("fin-openfinance-connections")?.addEventListener("click", (evento) => {
    const remover = evento.target.closest("[data-openfinance-remover]");
    if (remover) removerSaldosInstituicao(remover.dataset.openfinanceRemover);
  });
  $("form-fin-investimento")?.addEventListener("submit", simularInvestimento);
  $("fin-produto")?.addEventListener("change", atualizarCamposProdutoFinancas);
  $("fin-taxa-oferta")?.addEventListener("input", (evento) => {
    const produto = evento.currentTarget.dataset.produto;
    if (produto) estado.financas.taxasUsuario[produto] = evento.currentTarget.value;
  });
  $("fin-corpo")?.addEventListener("input", atualizarFin);
  $("fin-corpo")?.addEventListener("change", atualizarFin);

  $("btn-limpar-historico").addEventListener("click", () => {
    if (!window.confirm("Apagar todas as conversas salvas neste navegador?")) return;
    localStorage.removeItem(chaveConversas());
    estado.conversas = [];
    estado.conversaAtualId = null;
    $("feed-inner").innerHTML = "";
    renderHistorico();
    atualizarVisibilidade();
    toast("Histórico local limpo.");
  });

  $("btn-abrir-sidebar").addEventListener("click", abrirSidebarMobile);
  $("btn-fechar-sidebar").addEventListener("click", fecharSidebarMobile);
  $("sidebar-backdrop").addEventListener("click", fecharSidebarMobile);
  $("btn-retrair-sidebar").addEventListener("click", () =>
    aplicarSidebarMinimizada(!$("sidebar").classList.contains("minimizada"))
  );

  window.addEventListener("resize", () => {
    const menu = $("menu-modelos");
    if (menu && !menu.hidden) ajustarMenuNaViewport(menu, $("btn-modelo"), { preferirCima: true });
    const menuStudio = $("studio-modelo-menu");
    if (menuStudio && !menuStudio.hidden) {
      ajustarMenuNaViewport(menuStudio, $("studio-modelo-btn"), { preferirCima: false });
    }
  });

  document.addEventListener("keydown", (evento) => {
    if (evento.key === "Escape") {
      const menu = $("menu-modelos");
      fecharSubmenuRaciocinio(menu);
      menu.hidden = true;
      $("btn-modelo").setAttribute("aria-expanded", "false");
      limparPosicaoMenu(menu);
      $("menu-anexos").hidden = true;
      $("studio-tools-menu").hidden = true;
      $("studio-attach-menu").hidden = true;
      const menuStudio = $("studio-modelo-menu");
      fecharSubmenuRaciocinio(menuStudio);
      menuStudio.hidden = true;
      limparPosicaoMenu(menuStudio);
      $("studio-modelo-btn")?.setAttribute("aria-expanded", "false");
      $("studio-modo")?.setAttribute("aria-expanded", "false");
      $("studio-anexar")?.setAttribute("aria-expanded", "false");
      document.querySelectorAll("#studio-options .studio-opt-menu").forEach((item) => (item.hidden = true));
      $("btn-anexar").setAttribute("aria-expanded", "false");
      fecharSidebarMobile();
      if (!$("canvas-panel").hidden) fecharCanvas();
      if (!$("voice-overlay").hidden) fecharVoz();
      if (!$("agro-ferramenta").hidden) fecharFerramenta();
    }
  });
}

/* ========================= Boot ========================= */

ligarEventos();
iniciarFluxoAuth();

/* ========================= Atalhos de teclado e Autocomplete (/) ========================= */
(() => {
  const COMANDOS_AC = [
    { cmd: "/imagens", desc: "Gerar imagem grátis", acao: () => ativarModoEstudioNoChat("imagens") },
    { cmd: "/codigo", desc: "Explicar ou gerar código", acao: () => ativarModoEstudioNoChat("codigo") },
    { cmd: "/tradutor", desc: "Traduzir texto", acao: () => ativarModoEstudioNoChat("tradutor") },
    { cmd: "/reescritor", desc: "Mudar o tom do texto", acao: () => ativarModoEstudioNoChat("reescritor") },
    { cmd: "/resumidor", desc: "Resumir texto", acao: () => ativarModoEstudioNoChat("resumidor") },
    { cmd: "/email", desc: "Escrever e-mail", acao: () => ativarModoEstudioNoChat("email") },
    { cmd: "/flashcards", desc: "Gerar cartões de estudo", acao: () => ativarModoEstudioNoChat("flashcards") },
    { cmd: "/quiz", desc: "Criar perguntas", acao: () => ativarModoEstudioNoChat("quiz") },
    { cmd: "/gramatica", desc: "Corrigir texto", acao: () => ativarModoEstudioNoChat("gramatica") },
    { cmd: "/shopping", desc: "Pesquisar produtos e preços", acao: () => ativarModoEstudioNoChat("shopping") },
    { cmd: "/web", desc: "Alternar pesquisa na web", acao: () => $("btn-web-search")?.click() },
    { cmd: "/voz", desc: "Abrir Gemini Live por voz", acao: () => abrirVoz() },
    { cmd: "/nova", desc: "Iniciar nova conversa", acao: () => $("btn-nova-conversa")?.click() }
  ];

  const ATALHOS_ALT = [
    "shopping", "imagens", "codigo", "tradutor", "reescritor",
    "resumidor", "email", "flashcards", "quiz", "gramatica"
  ];

  let acIndice = 0;
  let acFiltrados = [];

  function obterCaixaAc() {
    const input = $("input-prompt");
    if (!input || !input.parentElement) return null;
    let caixa = $("chat-autocomplete");
    if (!caixa) {
      input.parentElement.style.position = "relative";
      caixa = document.createElement("div");
      caixa.id = "chat-autocomplete";
      caixa.className = "chat-autocomplete";
      caixa.hidden = true;
      input.parentElement.appendChild(caixa);
    }
    return caixa;
  }

  function fecharAc() {
    const caixa = $("chat-autocomplete");
    if (caixa) caixa.hidden = true;
    acFiltrados = [];
  }

  function aplicarAc(item) {
    const input = $("input-prompt");
    if (input) input.value = "";
    fecharAc();
    item?.acao?.();
  }

  function renderAc(termo) {
    const caixa = obterCaixaAc();
    if (!caixa) return;
    const q = termo.toLowerCase();
    acFiltrados = COMANDOS_AC.filter((c) => c.cmd.startsWith(q) || c.desc.toLowerCase().includes(q.slice(1)));
    if (!acFiltrados.length) {
      fecharAc();
      return;
    }
    acIndice = Math.min(acIndice, acFiltrados.length - 1);
    caixa.innerHTML = acFiltrados
      .map(
        (c, i) => `<button type="button" class="chat-ac-item ${i === acIndice ? "ativo" : ""}" data-ac-i="${i}">
          <span class="chat-ac-cmd">${c.cmd}</span>
          <span class="chat-ac-desc">${c.desc}</span>
        </button>`
      )
      .join("");
    caixa.hidden = false;
    caixa.querySelectorAll(".chat-ac-item").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        aplicarAc(acFiltrados[Number(btn.dataset.acI)]);
      });
    });
  }

  const input = $("input-prompt");
  input?.addEventListener("input", () => {
    const val = input.value;
    if (val.startsWith("/") && !val.includes(" ") && !val.includes("\n")) {
      acIndice = 0;
      renderAc(val);
    } else {
      fecharAc();
    }
  });

  input?.addEventListener("keydown", (e) => {
    const caixa = $("chat-autocomplete");
    if (!caixa || caixa.hidden || !acFiltrados.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      acIndice = (acIndice + 1) % acFiltrados.length;
      renderAc(input.value);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      acIndice = (acIndice - 1 + acFiltrados.length) % acFiltrados.length;
      renderAc(input.value);
    } else if (e.key === "Tab" || e.key === "Enter") {
      e.preventDefault();
      e.stopImmediatePropagation();
      aplicarAc(acFiltrados[acIndice]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      fecharAc();
    }
  }, true);

  document.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "k") {
      e.preventDefault();
      mudarView("chat");
      $("input-prompt")?.focus();
    } else if (mod && e.shiftKey && e.key.toLowerCase() === "n") {
      e.preventDefault();
      $("btn-nova-conversa")?.click();
    } else if (mod && e.shiftKey && e.key.toLowerCase() === "v") {
      e.preventDefault();
      abrirVoz();
    } else if (mod && e.shiftKey && e.key.toLowerCase() === "w") {
      e.preventDefault();
      $("btn-web-search")?.click();
    } else if (mod && e.key.toLowerCase() === "b") {
      e.preventDefault();
      $("btn-retrair-sidebar")?.click();
    } else if (e.altKey && /^[0-9]$/.test(e.key)) {
      e.preventDefault();
      const chave = ATALHOS_ALT[Number(e.key)];
      if (chave) ativarModoEstudioNoChat(chave);
    } else if (e.key === "Escape") {
      fecharAc();
      if (estado.estudioChatModo) desativarModoEstudioNoChat();
    }
  });
})();
