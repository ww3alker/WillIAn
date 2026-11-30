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
} from "/APIS/ESPN/espnapi.js";
import { buscarPluviometriaOpenMeteo } from "/APIS/OpenMeteo/openmeteo.js";
import { iniciarVozAoVivo, vozDisponivelNoNavegador } from "/JS/gemini-live.js";

let firebase = null;
try {
  firebase = await import("/APIS/Firebase/FirebaseClient.js");
} catch (erro) {
  console.warn("[WillIAn] Firebase indisponível:", erro?.message || erro);
}

let unoRouter = null;
try {
  unoRouter = await import("/APIS/Unorouter/UnoRouter.js");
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
  appIniciado: false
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

function aplicarTema(tema, persistir = true) {
  document.documentElement.dataset.theme = tema;
  if (persistir) localStorage.setItem("willian_tema", tema);

  const uso = $("uso-tema");
  if (uso) uso.setAttribute("href", tema === "dark" ? ICONE_TEMA_ESCURO : ICONE_TEMA_CLARO);

  const select = $("select-tema");
  if (select) select.value = tema;

  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", tema === "dark" ? "#171717" : "#ffffff");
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

function renderizarBlocoCodigo({ lang, code }) {
  return `<div class="code-block"><div class="code-head"><span>${escaparHtml(lang || "código")}</span><button type="button" data-codigo="${encodeURIComponent(code)}">Copiar</button></div><pre><code>${escaparHtml(code)}</code></pre></div>`;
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

function renderHistorico(filtro = "") {
  const lista = $("lista-conversas");
  const vazio = $("historico-vazio");
  const termo = filtro.trim().toLowerCase();
  const ordenadas = [...estado.conversas].sort((a, b) => b.atualizadoEm - a.atualizadoEm);
  const filtradas = termo
    ? ordenadas.filter((c) => String(c.titulo || "").toLowerCase().includes(termo))
    : ordenadas;

  vazio.hidden = filtradas.length > 0;
  vazio.textContent = termo ? "Nenhuma conversa encontrada." : "Nenhuma conversa salva ainda.";

  lista.innerHTML = filtradas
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
  renderHistorico($("input-busca").value);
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
  renderHistorico($("input-busca").value);
  atualizarVisibilidade();
}

function novaConversa() {
  if (estado.gerando) pararGeracao();
  estado.conversaAtualId = null;
  $("feed-inner").innerHTML = "";
  renderHistorico($("input-busca").value);
  atualizarVisibilidade();
  $("input-prompt").value = "";
  ajustarAlturaInput();
  atualizarBotaoEnviar();
  $("input-prompt").focus();
}

/* ========================= Feed ========================= */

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
  const metaTags = [modeloNome, mensagem.provedor]
    .filter(Boolean)
    .map((t) => `<span>${escaparHtml(t)}</span>`)
    .join("");

  const corpo = mensagem.pendente
    ? `<p class="pendente">${escaparHtml(mensagem.pendente)}</p>`
    : renderizarMarkdown(mensagem.text || "");

  const acoes =
    !mensagem.streaming && mensagem.text
      ? `<div class="msg-actions">
          <button type="button" class="msg-action" data-copiar="${indice}">Copiar</button>
          <button type="button" class="msg-action" data-canvas="${indice}">Abrir no canvas</button>
        </div>`
      : "";

  return `<div class="msg msg-ai ${mensagem.erro ? "msg-error" : ""}" data-idx="${indice}">
    <div class="ai-avatar"><img src="/ASSETS/WILLIAN.png" alt="" /></div>
    <div class="msg-body">
      <div class="msg-meta"><strong>WillIAn</strong>${metaTags}</div>
      <div class="md ${mensagem.streaming ? "streaming" : ""}">${corpo}</div>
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
  alvo.innerHTML = mensagem.pendente
    ? `<p class="pendente">${escaparHtml(mensagem.pendente)}</p>`
    : renderizarMarkdown(mensagem.text || "");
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
      leitor.onload = () =>
        resolve({
          nome: arquivo.name,
          tipo: "texto",
          mime: arquivo.type || "text/plain",
          conteudo: String(leitor.result).slice(0, 30000),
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
}

function renderAnexos() {
  const caixa = $("anexos");
  caixa.hidden = estado.anexos.length === 0;
  caixa.innerHTML = estado.anexos
    .map(
      (anexo) => `<span class="anexo-chip" data-anexo="${anexo.id}" title="${escaparHtml(anexo.nome)}">
        ${anexo.tipo === "imagem" && anexo.dataUrl ? `<img src="${escaparHtml(anexo.dataUrl)}" alt="" />` : ""}
        <span class="nome">${escaparHtml(anexo.tipo === "codigo" ? `código · ${anexo.nome}` : anexo.nome)}</span>
        <span>${escaparHtml(formatarTamanho(anexo.tamanho))}</span>
        <button type="button" data-remover-anexo="${anexo.id}" aria-label="Remover ${escaparHtml(anexo.nome)}">×</button>
      </span>`
    )
    .join("");
}

function limparAnexos() {
  estado.anexos = [];
  renderAnexos();
  atualizarBotaoEnviar();
}

function montarPromptComAnexos(texto) {
  const blocos = estado.anexos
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

/* ========================= Modal de código ========================= */

function abrirModalCodigo() {
  $("modal-codigo").hidden = false;
  $("codigo-texto").focus();
}

function fecharModalCodigo() {
  $("modal-codigo").hidden = true;
}

function anexarCodigoDoModal() {
  const codigo = $("codigo-texto").value.trim();
  if (!codigo) {
    toast("Cole algum código antes de anexar.");
    return;
  }
  const linguagem = $("codigo-lang").value.trim() || "texto";
  adicionarAnexo({
    nome: `trecho.${linguagem}`,
    tipo: "codigo",
    mime: "text/plain",
    conteudo: codigo,
    lang: linguagem,
    tamanho: codigo.length
  });
  $("codigo-texto").value = "";
  fecharModalCodigo();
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

async function enviarChatLegado(prompt, historico, onChunk, signal) {
  const resposta = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({ prompt, model: estado.modelo, history: historico, stream: true })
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
      try {
        const evento = JSON.parse(payload);
        if (evento.error) throw new Error(evento.error);
        if (evento.modelo) modelo = evento.modelo;
        if (evento.provedor) provedor = evento.provedor;
        if (evento.delta) {
          texto += evento.delta;
          onChunk(evento.delta, texto, { modelo, provedor });
        }
      } catch {
        /* fragmento parcial */
      }
    }
  }
  return { texto, modelo, provedor };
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
      reasoningLevel: opcoes.reasoningLevel
    })
  });
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(dados.erro || `Falha na requisição (HTTP ${resposta.status}).`);
  const texto = dados.resposta || "";
  onChunk(texto, texto);
  return { texto, modelo: dados.modelo, provedor: dados.provedor || "Gemini" };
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

  conversa.mensagens.push({ role: "user", text: texto, anexos: anexosMensagem });
  const bolha = {
    role: "assistant",
    text: "",
    streaming: true,
    pendente: estado.view === "sports" ? "Consultando a ESPN Brasil…" : ""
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
  renderHistorico($("input-busca").value);
  renderFeed(true);
  atualizarVisibilidade();
  persistirMensagem(
    conversa,
    "user",
    texto || `Anexos: ${anexosMensagem.map((a) => a.nome).join(", ")}`
  );

  try {
    const systemInstruction = await montarInstrucaoSistema(texto || "análise dos anexos");
    bolha.pendente = "";
    atualizarBolhaStreaming(indiceBolha);

    const onChunk = (delta, completo) => {
      bolha.text = completo || bolha.text + delta;
      atualizarBolhaStreaming(indiceBolha);
    };
    const opcoes = {
      systemInstruction,
      signal: estado.abort.signal,
      reasoningLevel: "Alto",
      attachments: anexosMensagem
        .filter((anexo) => anexo.tipo === "imagem" && anexo.dataUrl)
        .map((anexo) => ({ nome: anexo.nome, tipo: "imagem", mime: anexo.mime, dataUrl: anexo.dataUrl }))
    };

    const resultado = opcoes.attachments.length
      ? await enviarChatComImagens(promptEnviado, historico, opcoes.attachments, onChunk, opcoes)
      : unoRouter
        ? await unoRouter.enviarChatUnoRouterStream(promptEnviado, estado.modelo, historico, onChunk, opcoes)
        : await enviarChatLegado(promptEnviado, historico, onChunk, estado.abort.signal);

    bolha.text = resultado?.texto || bolha.text || "Sem resposta textual retornada.";
    bolha.modelo = resultado?.modelo || estado.modelo;
    bolha.provedor = resultado?.provedor || "";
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
    estado.gerando = false;
    estado.abort = null;
    conversa.atualizadoEm = Date.now();
    salvarConversas();
    renderFeed();
    renderHistorico($("input-busca").value);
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

function renderMenuModelos() {
  const menu = $("menu-modelos");
  const grupos = new Map();
  for (const modelo of estado.modelos) {
    const grupo = modelo.subProvedor || "Modelos";
    if (!grupos.has(grupo)) grupos.set(grupo, []);
    grupos.get(grupo).push(modelo);
  }

  let html = "";
  for (const [grupo, modelos] of grupos) {
    html += `<div class="model-group">${escaparHtml(grupo)}</div>`;
    html += modelos
      .map(
        (m) => `<button type="button" class="model-option ${m.id === estado.modelo ? "selected" : ""}" data-modelo="${escaparHtml(m.id)}">
          <span class="mo-info">
            <span class="mo-name">${escaparHtml(m.nome)}</span>
            <span class="mo-desc">${escaparHtml(m.descricao || m.provedor || "")}</span>
          </span>
          <span class="mo-ctx">${escaparHtml(m.contexto || "")}</span>
        </button>`
      )
      .join("");
  }

  menu.innerHTML = html || `<div class="model-group">Nenhum modelo disponível</div>`;
  $("modelo-atual").textContent = nomeModelo(estado.modelo);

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

function selecionarModelo(id) {
  estado.modelo = id;
  localStorage.setItem("willian_modelo", id);
  $("modelo-atual").textContent = nomeModelo(id);
  $("menu-modelos").hidden = true;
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
  document.querySelectorAll(".nav-item[data-view]").forEach((botao) => {
    botao.classList.toggle("active", botao.dataset.view === estado.view);
  });
}

function atualizarVisibilidade() {
  const emConfig = estado.view === "settings";
  const emEstudos = estado.view === "estudos";
  const conversa = conversaAtual();
  const temConversa = Boolean(conversa && conversa.mensagens.length);
  const vozAberta = !$("voice-overlay").hidden;

  for (const view of ["chat", "sports", "agro", "estudos", "settings"]) {
    const secao = $(`view-${view}`);
    if (!secao) continue;
    const ativa = view === estado.view;
    secao.hidden = !ativa || (view !== "settings" && view !== "estudos" && temConversa);
  }

  $("feed").hidden = emConfig || emEstudos || !temConversa;
  $("composer").hidden = emConfig || emEstudos || vozAberta;

  const rotulos = {
    chat: ["#i-chat", "Chat", "Pergunte qualquer coisa"],
    sports: ["#i-trofeu", "VarzIA", "Pergunte sobre jogos, tabelas e análise"],
    agro: ["#i-folha", "Agro", "Pergunte sobre clima, solo e campo"],
    estudos: ["#i-livro", "Estudos", ""],
    settings: ["#i-config", "Configurações", ""]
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
  estado.view = view;
  atualizarNav();

  if (view !== "settings") {
    estado.conversaAtualId = null;
    $("feed-inner").innerHTML = "";
    renderHistorico($("input-busca").value);
    if (view === "sports") carregarEspn();
    if (view === "agro" && !estado.agro) carregarAgro($("input-cidade").value);
    if (view === "estudos") renderCardEstudos();
  } else {
    renderConfiguracoes();
  }

  atualizarVisibilidade();
  fecharSidebarMobile();
  if (view === "chat" || view === "sports" || view === "agro") {
    $("input-prompt").focus();
  }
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

function campoAgro({ chave, rotulo, valor = "", tipo = "number", passo = "any", sufixo = "", opcoes = null, dica = "" }) {
  const id = `campo-agro-${chave}`;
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
  preencherAvatar($("avatar-usuario"), perfil);
  $("nome-usuario").textContent = perfil.nome || "Visitante";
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
  $("estudos-grid").innerHTML = MATERIAS_ESTUDO.map((grupo, indice) => {
    const chips = grupo.itens
      .map(
        (item) =>
          `<button type="button" class="study-sugestao" data-estudo="${slugMateria(item)}">${escaparHtml(item)}</button>`
      )
      .join("");
    return `<article class="study-card">
      <div class="study-art art-${indice}">
        <img src="/ASSETS/estudos/${IMAGENS_ESTUDO[indice]}.jpg" alt="" loading="lazy" decoding="async" />
      </div>
      <div class="study-body">
        <div class="study-titulo"><strong>${escaparHtml(grupo.area)}</strong><span>${grupo.itens.length} matérias</span></div>
        <div class="study-chips">${chips}</div>
      </div>
    </article>`;
  }).join("");
  $("estudos-total").textContent = `${TOTAL_MATERIAS_ESTUDO} matérias`;
}

function pedirEstudo(slug) {
  const materia = materiasPorSlug.get(slug);
  if (!materia) return;
  mudarView("chat");
  enviarMensagem(
    `Quero estudar ${materia}. Monte um plano com objetivos, tópicos essenciais em ordem de aprendizado, uma trilha de 7 dias, 3 exercícios com gabarito e como acompanhar meu progresso.`
  );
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
  pararTimerVoz();
  $("orb-voz").classList.remove("ativo", "falando");
  $("voz-medidor").classList.remove("ativo");
  Array.from($("voz-medidor").children).forEach((barra) => {
    barra.style.height = "";
  });
  $("btn-mudo").classList.remove("mudo-ativo");
  $("btn-mudo-texto").textContent = "Silenciar";
}

async function abrirVoz() {
  if (estado.voz || estado.vozIniciando) return;
  if (!vozDisponivelNoNavegador()) {
    toast("Este navegador não suporta voz em tempo real.");
    return;
  }

  estado.vozIniciando = true;
  falanteAtual = "";
  $("voz-transcript").innerHTML = "";
  $("input-voz-texto").value = "";
  $("voice-overlay").hidden = false;
  $("orb-voz").classList.add("ativo");
  atualizarBadgeVoz();
  iniciarTimerVoz();
  statusVoz("Preparando microfone…");
  atualizarVisibilidade();

  try {
    estado.voz = await iniciarVozAoVivo({
      onStatus: (situacao, detalhe, sessao) => {
        if (situacao === "erro") {
          statusVoz(detalhe || "Falha na conversa de voz.", true);
          $("orb-voz").classList.remove("ativo", "falando");
        } else if (situacao === "conectado") {
          atualizarBadgeVoz(sessao);
          statusVoz(rotulosVoz.conectado);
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

  aplicarTema(
    localStorage.getItem("willian_tema") ||
      (window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark"),
    false
  );

  carregarConversas();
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

/* ========================= Eventos ========================= */

function ligarEventos() {
  $("btn-tema-topo").addEventListener("click", () => {
    aplicarTema(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });

  $("select-tema").addEventListener("change", (evento) => aplicarTema(evento.target.value));

  $("btn-modelo").addEventListener("click", (evento) => {
    evento.stopPropagation();
    const menu = $("menu-modelos");
    menu.hidden = !menu.hidden;
    $("btn-modelo").setAttribute("aria-expanded", String(!menu.hidden));
  });

  $("menu-modelos").addEventListener("click", (evento) => {
    const opcao = evento.target.closest(".model-option");
    if (opcao) selecionarModelo(opcao.dataset.modelo);
  });

  $("select-modelo-settings").addEventListener("change", (evento) => selecionarModelo(evento.target.value));

  document.addEventListener("click", (evento) => {
    if (!evento.target.closest(".model-picker")) {
      $("menu-modelos").hidden = true;
      $("btn-modelo").setAttribute("aria-expanded", "false");
    }
  });

  document.querySelectorAll(".nav-item[data-view]").forEach((botao) => {
    botao.addEventListener("click", () => mudarView(botao.dataset.view));
  });
  $("btn-nav-voz").addEventListener("click", abrirVoz);
  $("btn-perfil").addEventListener("click", () => mudarView("settings"));

  $("btn-nova-conversa").addEventListener("click", () => {
    novaConversa();
    fecharSidebarMobile();
  });

  $("input-busca").addEventListener("input", (evento) => renderHistorico(evento.target.value));

  $("lista-conversas").addEventListener("click", (evento) => {
    const apagar = evento.target.closest("[data-apagar]");
    if (apagar) {
      apagarConversa(apagar.dataset.apagar);
      return;
    }
    const abrir = evento.target.closest("[data-abrir]");
    if (abrir) abrirConversa(abrir.dataset.abrir);
  });

  $("sugestoes-chat").addEventListener("click", (evento) => {
    const sugestao = evento.target.closest(".suggestion");
    if (!sugestao) return;
    if (sugestao.dataset.atalho) {
      mudarView(sugestao.dataset.atalho);
      return;
    }
    enviarMensagem(sugestao.dataset.prompt || "");
  });

  $("estudos-grid").addEventListener("click", (evento) => {
    const sugestao = evento.target.closest("[data-estudo]");
    if (sugestao) pedirEstudo(sugestao.dataset.estudo);
  });

  $("btn-estudos-copiar").addEventListener("click", () => {
    copiarTexto(markdownCardEstudos(), $("btn-estudos-copiar"));
  });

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
    const acao = evento.target.closest("[data-acao]")?.dataset.acao;
    $("menu-anexos").hidden = true;
    $("btn-anexar").setAttribute("aria-expanded", "false");
    if (acao === "arquivo") $("input-arquivo").click();
    else if (acao === "codigo") abrirModalCodigo();
    else if (acao === "canvas") abrirCanvas($("input-prompt").value.trim());
  });

  $("input-arquivo").addEventListener("change", async (evento) => {
    await processarArquivos(evento.target.files);
    evento.target.value = "";
  });

  $("anexos").addEventListener("click", (evento) => {
    const botao = evento.target.closest("[data-remover-anexo]");
    if (!botao) return;
    estado.anexos = estado.anexos.filter((anexo) => String(anexo.id) !== String(botao.dataset.removerAnexo));
    renderAnexos();
    atualizarBotaoEnviar();
  });

  $("btn-codigo-fechar").addEventListener("click", fecharModalCodigo);
  $("btn-codigo-cancelar").addEventListener("click", fecharModalCodigo);
  $("btn-codigo-add").addEventListener("click", anexarCodigoDoModal);
  $("modal-codigo").addEventListener("click", (evento) => {
    if (evento.target === $("modal-codigo")) fecharModalCodigo();
  });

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

  document.addEventListener("keydown", (evento) => {
    if ((evento.metaKey || evento.ctrlKey) && evento.key.toLowerCase() === "k") {
      evento.preventDefault();
      abrirSidebarMobile();
      $("input-busca").focus();
    }
    if (evento.key === "Escape") {
      $("menu-modelos").hidden = true;
      $("menu-anexos").hidden = true;
      $("btn-anexar").setAttribute("aria-expanded", "false");
      fecharSidebarMobile();
      if (!$("canvas-panel").hidden) fecharCanvas();
      if (!$("modal-codigo").hidden) fecharModalCodigo();
      if (!$("voice-overlay").hidden) fecharVoz();
      if (!$("agro-ferramenta").hidden) fecharFerramenta();
    }
  });
}

/* ========================= Boot ========================= */

ligarEventos();
iniciarFluxoAuth();
