import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  criarTokenGeminiLive,
  permitirCriarTokenGemini,
  obterConfiguracaoGeminiLive
} from "./APIS/GeminiLive/GeminiLiveServer.js";
import { enviarChatGeminiServidor } from "./APIS/GeminiLive/GeminiChatServer.js";
import {
  pesquisarWebProfunda,
  montarInstrucaoPesquisaShopping,
  montarInstrucaoPesquisaWeb
} from "./APIS/WebSearch/WebSearchServer.js";
import { buscarTaxasBCB } from "./APIS/Finance/FinanceServer.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = __dirname;

const argumentoPort = process.argv.find((argumento) => argumento.startsWith("--port="));
const PORT = Number(argumentoPort?.slice("--port=".length) || process.env.PORT) || 4145;
const HOST = "localhost";
const EM_VERCEL = Boolean(process.env.VERCEL);
const SINGLE_URL = EM_VERCEL
  ? "https://" + (process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || "willian-w3labs.vercel.app")
  : "http://" + HOST + ":" + PORT;

// =========================================================================
// 1. LEITURA DINÂMICA DO .ENV EM TEMPO REAL (APENAS NO SERVIDOR)
// =========================================================================
function carregarEnvDinamico() {
  const envPath = path.join(ROOT_DIR, ".env");
  const vars = Object.assign({}, process.env);

  if (fs.existsSync(envPath)) {
    const conteudo = fs.readFileSync(envPath, "utf-8");
    const linhas = conteudo.split(/\r?\n/);

    for (const linhaBruta of linhas) {
      const linha = linhaBruta.trim();
      if (!linha || linha.startsWith("#")) continue;

      const idxIgual = linha.indexOf("=");
      if (idxIgual === -1) continue;

      const chave = linha.slice(0, idxIgual).trim();
      let valor = linha.slice(idxIgual + 1).trim();

      if (
        (valor.startsWith('"') && valor.endsWith('"')) ||
        (valor.startsWith("'") && valor.endsWith("'"))
      ) {
        valor = valor.slice(1, -1);
      }

      vars[chave] = valor;
    }
  }

  return vars;
}

// =========================================================================
// 2. INDEXAÇÃO DINÂMICA SEGURA DE ARQUIVOS (BLOQUEIA .ENV E ARQUIVOS SENSÍVEIS)
// =========================================================================
const PASTAS_IGNORADAS = new Set([
  "node_modules",
  ".git",
  ".vscode",
  ".idea",
  "dist",
  "build",
  "coverage",
  "apac"
]);

const CHAVES_PUBLICAS_FRONTEND = new Set([
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_STORAGE_BUCKET",
  "VITE_FIREBASE_MESSAGING_SENDER_ID",
  "VITE_FIREBASE_APP_ID",
  "VITE_FIREBASE_MEASUREMENT_ID",
  "VITE_UNOROUTER_BASE_URL"
]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8"
};

const EXTENSOES_SERVIVEIS = new Set(Object.keys(MIME_TYPES));

const NOMES_ARQUIVOS_BLOQUEADOS = new Set([
  "server.js",
  "package.json",
  "package-lock.json",
  "vercel.json",
  "vercelignore"
]);

const EXTENSOES_BLOQUEADAS = new Set([
  ".keystore",
  ".jks",
  ".properties",
  ".pem",
  ".key",
  ".crt",
  ".p12",
  ".pfx",
  ".apk",
  ".aab",
  ".zip",
  ".sql",
  ".gradle",
  ".bat",
  ".cmd",
  ".ps1"
]);

function extensaoDoNome(nome) {
  const indice = String(nome || "").lastIndexOf(".");
  return indice === -1 ? "" : nome.slice(indice).toLowerCase();
}

function caminhoEhSensivel(pathname) {
  const normalizado = decodeURIComponent(pathname || "/").toLowerCase();
  const segmentos = normalizado.split("/").filter(Boolean);
  for (const seg of segmentos) {
    if (
      seg.startsWith(".") ||
      PASTAS_IGNORADAS.has(seg) ||
      NOMES_ARQUIVOS_BLOQUEADOS.has(seg) ||
      EXTENSOES_BLOQUEADAS.has(extensaoDoNome(seg))
    ) {
      return true;
    }
  }
  return false;
}

function mapearArquivosDoProjeto(dirAtual = ROOT_DIR, mapa = new Map()) {
  const entradas = fs.readdirSync(dirAtual, { withFileTypes: true });

  for (const entrada of entradas) {
    if (PASTAS_IGNORADAS.has(entrada.name) || entrada.name.startsWith(".")) continue;

    const caminhoCompleto = path.join(dirAtual, entrada.name);
    if (entrada.isDirectory()) {
      mapearArquivosDoProjeto(caminhoCompleto, mapa);
    } else if (
      entrada.isFile() &&
      caminhoCompleto.toLowerCase() !== __filename.toLowerCase()
    ) {
      const relativo = "/" + path.relative(ROOT_DIR, caminhoCompleto).replace(/\\/g, "/");
      mapa.set(relativo.toLowerCase(), caminhoCompleto);

      const chaveArquivo = "file:" + entrada.name.toLowerCase();
      if (!mapa.has(chaveArquivo)) {
        mapa.set(chaveArquivo, caminhoCompleto);
      }
    }
  }

  return mapa;
}

function temSessaoAtiva(req) {
  const cookieHeader = req.headers.cookie || "";
  return cookieHeader.split(";").some((cookie) => cookie.trim() === "ws_session=active");
}

function origemPermitida(req) {
  if (req.headers["sec-fetch-site"] === "cross-site") return false;
  const origem = req.headers.origin;
  if (!origem) return true;

  try {
    return new URL(origem).host === req.headers.host;
  } catch {
    return false;
  }
}

function identificarCliente(req) {
  return String(req.socket.remoteAddress || "local").replace("::ffff:", "");
}

function resolverArquivoDinamico(pathname) {
  if (caminhoEhSensivel(pathname)) {
    return null;
  }

  const mapa = mapearArquivosDoProjeto();
  const limpo = decodeURIComponent(pathname).replace(/\/+$/, "") || "/";

  // 1ª tentativa: caminho direto relativo à raiz
  const caminhoDireto = path.resolve(ROOT_DIR, "." + limpo);
  if (
    caminhoDireto.startsWith(ROOT_DIR) &&
    !path.basename(caminhoDireto).startsWith(".") &&
    EXTENSOES_SERVIVEIS.has(path.extname(caminhoDireto).toLowerCase()) &&
    fs.existsSync(caminhoDireto) &&
    fs.statSync(caminhoDireto).isFile()
  ) {
    return caminhoDireto;
  }

  // 2ª tentativa: índice relativo case-insensitive
  const peloRelativo = mapa.get(limpo.toLowerCase());
  if (peloRelativo && EXTENSOES_SERVIVEIS.has(path.extname(peloRelativo).toLowerCase())) {
    return peloRelativo;
  }

  // 3ª tentativa: busca dinâmica pelo nome do arquivo em qualquer subpasta
  const baseName = path.basename(limpo).toLowerCase();
  const peloNome = mapa.get("file:" + baseName);
  if (peloNome && EXTENSOES_SERVIVEIS.has(path.extname(peloNome).toLowerCase())) {
    return peloNome;
  }

  return null;
}

// =========================================================================
// 3. INJEÇÃO SEGURA DE CONFIGURAÇÕES PÚBLICAS NO FRONTEND (SEM CHAVES DE IA)
// =========================================================================
function injetarVariaveisAmbienteNoJS(codigoJS, env) {
  const envPublico = {};
  for (const [chave, valor] of Object.entries(env)) {
    if (CHAVES_PUBLICAS_FRONTEND.has(chave)) {
      envPublico[chave] = valor;
    }
  }

  const cabecalhoEnv =
    'if (typeof import.meta !== "undefined") { import.meta.env = Object.assign(import.meta.env || {}, ' +
    JSON.stringify(envPublico) +
    "); }\n";

  return cabecalhoEnv + codigoJS;
}

// =========================================================================
// 4. CATÁLOGO DINÂMICO DE MODELOS UNOROUTER
// =========================================================================
const MODELOS_BASE_UNOROUTER = [
  { id: "gpt-6-luna:free", nome: "GPT-6 Luna", contexto: "1.1M", familia: "OpenAI" },
  { id: "gpt-6:free", nome: "GPT-6", contexto: "1.1M", familia: "OpenAI" },
  { id: "gpt-5.4:free", nome: "GPT-5.4", contexto: "1.1M", familia: "OpenAI" },
  { id: "gpt-5.4-mini:free", nome: "GPT-5.4 Mini", contexto: "400K", familia: "OpenAI" },
  { id: "gpt-5-mini:free", nome: "GPT-5 Mini", contexto: "400K", familia: "OpenAI" },
  { id: "gpt-4o:free", nome: "GPT-4o", contexto: "128K", familia: "OpenAI" },
  { id: "gpt-oss-120b:free", nome: "GPT-OSS 120B", contexto: "131K", familia: "OpenAI" },
  { id: "gpt-oss-20b:free", nome: "GPT-OSS 20B", contexto: "128K", familia: "OpenAI" },
  { id: "gpt-oss-safeguard-20b:free", nome: "GPT-OSS Safeguard 20B", contexto: "131K", familia: "OpenAI" },
  { id: "deepseek-v4.1-flash:free", nome: "DeepSeek V4.1 Flash", contexto: "1M", familia: "DeepSeek" },
  { id: "deepseek-v4.1-flash-1017:free", nome: "DeepSeek V4.1 Flash (1017)", contexto: "1M", familia: "DeepSeek" },
  { id: "deepseek-v4-flash:free", nome: "DeepSeek V4 Flash", contexto: "1M", familia: "DeepSeek" }
];

function formatarNomeModeloDinamico(id) {
  return String(id || "")
    .replace(/:free$/i, "")
    .split(/[-_/]+/)
    .filter(Boolean)
    .map((parte) => {
      if (/^(gpt|oss|ai|pro|lite)$/i.test(parte)) return parte.toUpperCase();
      if (/^v\d/i.test(parte)) return parte.toUpperCase();
      return parte.charAt(0).toUpperCase() + parte.slice(1);
    })
    .join(" ");
}

function detectarFamiliaUnoRouter(id) {
  const lower = String(id || "").toLowerCase();
  if (lower.includes("gpt")) return "OpenAI";
  if (lower.includes("deepseek")) return "DeepSeek";
  if (lower.includes("claude")) return "Anthropic";
  if (lower.includes("llama")) return "Meta";
  if (lower.includes("qwen")) return "Qwen";
  return "UnoRouter";
}

async function montarCatalogoDinamicoModelos(env) {
  const unoRouterAtivo = Boolean((env.VITE_UNOROUTER_API_KEY || "").trim());
  const firebaseAtivo = Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID);

  const mapaModelos = new Map();

  // 1. Modo Auto Inteligente (sempre disponível se houver pelo menos 1 provedor)
  if (unoRouterAtivo) {
    mapaModelos.set("auto", {
      id: "auto",
      nome: "Auto (Inteligente)",
      provedor: "auto",
      subProvedor: "Roteamento Dinâmico",
      contexto: "Dinâmico",
      descricao: "Escolhe automaticamente o melhor modelo para cada pergunta",
      badge: "Auto",
      gratuito: true,
      disponivel: true,
      ordem: 1
    });
  }

  // Modelos UnoRouter (:free)
  if (unoRouterAtivo) {
    let ordemUno = 100;
    for (const m of MODELOS_BASE_UNOROUTER) {
      mapaModelos.set(m.id, {
        id: m.id,
        nome: m.nome,
        provedor: "unorouter",
        subProvedor: `UnoRouter • ${m.familia}`,
        contexto: m.contexto,
        descricao: `${m.familia} gratuito • Contexto ${m.contexto}`,
        badge: ":free",
        gratuito: true,
        disponivel: true,
        ordem: ordemUno++
      });
    }

    try {
      const baseUrl = (env.VITE_UNOROUTER_BASE_URL || "https://api.unorouter.com/v1").replace(/\/+$/, "");
      const respUno = await fetch(baseUrl + "/models", {
        headers: { Authorization: "Bearer " + env.VITE_UNOROUTER_API_KEY.trim() },
        signal: AbortSignal.timeout(2500)
      });
      if (respUno.ok) {
        const dadosUno = await respUno.json();
        const listaUno = Array.isArray(dadosUno?.data) ? dadosUno.data : [];
        for (const item of listaUno) {
          const id = String(item.id || "").trim();
          if (!id || !id.endsWith(":free")) continue;
          if (/gemini/i.test(id)) continue;
          if (/embedding|whisper|tts|moderation|dall-e|imagen/i.test(id)) continue;
          const endpoints = Array.isArray(item.supported_endpoint_types) ? item.supported_endpoint_types : [];
          if (endpoints.length > 0 && (!endpoints.includes("openai") || endpoints.includes("image-generation"))) continue;
          if (!mapaModelos.has(id)) {
            const familia = detectarFamiliaUnoRouter(id);
            const ctxLen = item.context_length
              ? item.context_length >= 1000000
                ? `${(item.context_length / 1000000).toFixed(1).replace(/\.0$/, "")}M`
                : `${Math.round(item.context_length / 1000)}K`
              : "128K";
            mapaModelos.set(id, {
              id,
              nome: item.name || formatarNomeModeloDinamico(id),
              provedor: "unorouter",
              subProvedor: `UnoRouter • ${familia}`,
              contexto: ctxLen,
              descricao: `${familia} gratuito ao vivo • Contexto ${ctxLen}`,
              badge: ":free",
              gratuito: true,
              disponivel: true,
              ordem: ordemUno++
            });
          }
        }
      }
    } catch {
      // Fallback silencioso para o catálogo curado
    }
  }

  const modelosOrdenados = Array.from(mapaModelos.values()).sort((a, b) => a.ordem - b.ordem);
  const modeloPadrao = "gpt-5.4:free";

  return {
    ok: true,
    providers: {
      firebase: firebaseAtivo,
      unoRouter: unoRouterAtivo
    },
    defaultModel: modeloPadrao,
    models: modelosOrdenados,
    timestamp: new Date().toISOString()
  };
}

function resolverModeloExecucao(modeloSolicitado, prompt, reasoningLevel) {
  const mapaRaciocinio = {
    Auto: { temperature: 0.7 },
    Baixo: { temperature: 0.5 },
    Médio: { temperature: 0.7 },
    Alto: { temperature: 0.85 }
  };
  const cfgRac = mapaRaciocinio[reasoningLevel] || mapaRaciocinio.Alto;

  let alvo = String(modeloSolicitado || "gpt-5.4:free").trim();
  const lower = alvo.toLowerCase();

  if (lower === "auto") {
    const complexo =
      String(prompt || "").length > 260 ||
      /\b(c[oó]digo|arquitetura|debug|analis[ae]|compare|gr[aá]fico|equa[cç][aã]o|estrat[eé]gia|relat[oó]rio|sql|api|refator|imagem|gerar|t[aá]tica)\b/i.test(
        String(prompt || "")
      );
    alvo = complexo ? "deepseek-v4.1-flash:free" : "gpt-5.4:free";
  }

  const modelosRemovidos = ["hydrogen", "4-hydrogen", "4-neon", "neon"];
  if (/gemini/i.test(alvo) || modelosRemovidos.includes(alvo.toLowerCase()) || !alvo.endsWith(":free")) {
    alvo = "gpt-5.4:free";
  }

  return {
    provedor: "UnoRouter",
    modeloReal: alvo,
    rotulo: formatarNomeModeloDinamico(alvo),
    temperature: cfgRac.temperature
  };
}

// =========================================================================
// 5. UTILITÁRIOS HTTP E ENDPOINTS INTERNOS (/api/*)
// =========================================================================
function enviarJson(res, statusCode, dados) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(dados, null, 2));
}

function enviarEventoSse(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function lerCorpoJson(req) {
  return new Promise((resolve, reject) => {
    let bruto = "";
    req.on("data", (chunk) => {
      bruto += chunk;
      if (bruto.length > 5 * 1024 * 1024) {
        reject(new Error("Payload excedeu o limite de 5MB."));
      }
    });
    req.on("end", () => {
      if (!bruto.trim()) return resolve({});
      try {
        resolve(JSON.parse(bruto));
      } catch {
        reject(new Error("JSON inválido no corpo da requisição."));
      }
    });
    req.on("error", reject);
  });
}

async function executarChatUnoRouter(reqBody, rota, env, resSse = null) {
  const baseUrl = (env.VITE_UNOROUTER_BASE_URL || "https://api.unorouter.com/v1").replace(/\/+$/, "");
  const apiKey = (env.VITE_UNOROUTER_API_KEY || "").trim();
  if (!apiKey) {
    throw Object.assign(new Error("VITE_UNOROUTER_API_KEY não configurada no .env."), { status: 500 });
  }

  const messages = [];
  if (reqBody.systemInstruction && String(reqBody.systemInstruction).trim()) {
    messages.push({ role: "system", content: String(reqBody.systemInstruction).trim() });
  }
  for (const h of reqBody.history || []) {
    const role = h.role || (h.papel === "user" ? "user" : "assistant");
    const content = h.content || h.texto || "";
    if (content) messages.push({ role, content });
  }
  messages.push({ role: "user", content: reqBody.prompt });

  const stream = Boolean(resSse);
  const candidatosModelo = [
    rota.modeloReal,
    ...["gpt-4o:free", "deepseek-v4.1-flash:free", "gpt-5.4-mini:free"].filter((m) => m !== rota.modeloReal)
  ];

  let respUno = null;
  let modeloUsado = rota.modeloReal;
  let ultimoErro = null;

  for (const candidato of candidatosModelo) {
    modeloUsado = candidato;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("Timeout ao aguardar resposta da UnoRouter.")), 15000);
    try {
      respUno = await fetch(baseUrl + "/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + apiKey
        },
        body: JSON.stringify({
          model: candidato,
          messages,
          temperature: reqBody.temperature ?? rota.temperature,
          max_tokens: reqBody.maxTokens ?? 4096,
          stream
        }),
        signal: controller.signal
      });
    } catch (errFetch) {
      clearTimeout(timer);
      ultimoErro = Object.assign(new Error(errFetch?.message || "Timeout ao conectar à UnoRouter."), { status: 504 });
      respUno = null;
      continue;
    }
    clearTimeout(timer);

    if (respUno.ok) break;

    const errJson = await respUno.json().catch(() => ({}));
    const codigo = errJson?.error?.code || "";
    let mensagem = errJson?.error?.message || `Erro na UnoRouter (HTTP ${respUno.status})`;
    if (codigo === "own_purpose_objected") {
      mensagem = `O modelo ${candidato} está bloqueado pelo "Objection switch" da conta UnoRouter. Desative a opção em https://unorouter.com/consents e tente novamente.`;
    } else if (codigo === "consent_required" || codigo === "consent_business") {
      mensagem = `É necessário aceitar os termos da UnoRouter para usar ${candidato}. Ajuste em https://unorouter.com/consents`;
    }
    ultimoErro = Object.assign(new Error(mensagem), {
      status: respUno.status,
      codigo,
      link: "https://unorouter.com/consents"
    });

    if (![429, 500, 502, 503, 504].includes(respUno.status)) {
      throw ultimoErro;
    }
  }

  if (!respUno || !respUno.ok) {
    throw ultimoErro || Object.assign(new Error("Nenhum modelo da UnoRouter respondeu."), { status: 503 });
  }

  if (!stream) {
    const dadosUno = await respUno.json();
    const conteudo = dadosUno?.choices?.[0]?.message?.content || "";
    return {
      provedor: "UnoRouter",
      modelo: dadosUno?.model || modeloUsado,
      resposta: conteudo
    };
  }

  const reader = respUno.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let textoCompleto = "";
  let buffer = "";
  let modeloFinal = rota.modeloReal;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const linhas = buffer.split("\n");
    buffer = linhas.pop() || "";

    for (const linha of linhas) {
      const limpa = linha.trim();
      if (!limpa || !limpa.startsWith("data:")) continue;
      const payloadStr = limpa.replace(/^data:\s*/, "");
      if (payloadStr === "[DONE]") continue;
      try {
        const json = JSON.parse(payloadStr);
        if (json?.model) modeloFinal = json.model;
        const delta = json?.choices?.[0]?.delta?.content || "";
        if (delta) {
          textoCompleto += delta;
          enviarEventoSse(resSse, {
            delta,
            texto: textoCompleto,
            provedor: "UnoRouter",
            modelo: modeloFinal
          });
        }
      } catch {
        // Ignora fragmentos JSON parciais
      }
    }
  }

  return {
    provedor: "UnoRouter",
    modelo: modeloFinal,
    resposta: textoCompleto
  };
}

const MODELO_NANO_BANANA = "gemini-2.5-flash-image";
const MODELO_IMAGEM_GRATUITO_PADRAO = "agnes-image-2.5-flash:free";

async function executarImagemUnoRouter(reqBody, env, signal) {
  const baseUrl = (env.VITE_UNOROUTER_BASE_URL || "https://api.unorouter.com/v1").replace(/\/+$/, "");
  const apiKey = (env.VITE_UNOROUTER_API_KEY || "").trim();
  if (!apiKey) {
    throw Object.assign(new Error("VITE_UNOROUTER_API_KEY não configurada no .env."), { status: 503 });
  }

  const prompt = String(reqBody.prompt || "").trim();
  if (!prompt) {
    throw Object.assign(new Error("O campo 'prompt' é obrigatório."), { status: 400 });
  }
  const modelo = String(reqBody.model || "agnes-image-2.5-flash:free").trim();
  if (!modelo.endsWith(":free")) {
    throw Object.assign(new Error("A rota UnoRouter aceita somente modelos identificados como :free."), { status: 400 });
  }
  const largura = Math.min(2048, Math.max(256, Number(reqBody.width) || 1024));
  const altura = Math.min(2048, Math.max(256, Number(reqBody.height) || 1024));

  let respUno;
  try {
    respUno = await fetch(baseUrl + "/images/generations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + apiKey
      },
      body: JSON.stringify({ model: modelo, prompt, n: 1, size: `${largura}x${altura}` }),
      // Reserva tempo para o fallback dentro do maxDuration de 60s da Vercel
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(32000)]) : AbortSignal.timeout(32000)
    });
  } catch (erroFetch) {
    if (signal?.aborted) throw erroFetch;
    if (erroFetch?.name === "TimeoutError" || erroFetch?.name === "AbortError") {
      throw Object.assign(
        new Error("A UnoRouter demorou demais para gerar a imagem. Tente novamente ou escolha um modelo Agnes, que é mais rápido."),
        { status: 504 }
      );
    }
    throw erroFetch;
  }

  if (!respUno.ok) {
    const errJson = await respUno.json().catch(() => ({}));
    const codigo = errJson?.error?.code || "";
    const upstream = errJson?.error?.message || `Erro na UnoRouter (HTTP ${respUno.status})`;
    let erro = upstream;
    let link = "";
    if (codigo === "own_purpose_objected") {
      erro = `O modelo ${modelo} está bloqueado pelo "Objection switch" da conta UnoRouter. Desative a opção em unorouter.com/consents e tente novamente.`;
      link = "https://unorouter.com/consents";
    } else if (codigo === "consent_required" || codigo === "consent_business") {
      link = `https://unorouter.com/consents?model=${encodeURIComponent(modelo)}`;
    } else if (respUno.status === 503 || /rate limit|are busy/i.test(upstream)) {
      erro = `Todos os provedores do modelo ${modelo} estão ocupados agora. Tente novamente em alguns instantes ou escolha outro modelo.`;
    } else if (/unusual activity|temporarily restricted/i.test(upstream)) {
      erro = "A UnoRouter restringiu temporariamente o acesso da conta por suspeita de atividade incomum. Aguarde alguns minutos e tente novamente; se o problema persistir, contate o suporte da UnoRouter.";
    }
    throw Object.assign(new Error(erro), { status: respUno.status, codigo, link });
  }

  const dados = await respUno.json().catch(() => ({}));
  const item = dados?.data?.[0] || {};
  const url = item.url || (item.b64_json ? "data:image/png;base64," + item.b64_json : "");
  if (!url) {
    throw Object.assign(new Error("A UnoRouter não retornou uma imagem válida."), { status: 502 });
  }

  return {
    provedor: "UnoRouter",
    modelo: dados?.model || modelo,
    url,
    urlPersistivel: Boolean(item.url)
  };
}

function decodificarImagemReferencia(anexo) {
  const mime = String(anexo?.mime || "").toLowerCase();
  const dataUrl = String(anexo?.dataUrl || "");
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/=]+)$/i);
  if (!match || match[1].toLowerCase() !== mime) {
    throw Object.assign(new Error("Uma imagem de referência tem formato inválido. Use PNG, JPEG ou WebP."), { status: 400 });
  }
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) {
    throw Object.assign(new Error("Cada imagem de referência deve ter até 2 MB."), { status: 413 });
  }
  return { mime, data: bytes.toString("base64") };
}

async function executarImagemNanoBanana(reqBody, env, signal) {
  if (env.NANO_BANANA_ENABLED !== "true" || !String(env.GEMINI_IMAGE_API_KEY || "").trim()) {
    throw Object.assign(
      new Error("Nano Banana está desativado. Configure NANO_BANANA_ENABLED=true e GEMINI_IMAGE_API_KEY no servidor; o modelo pode gerar cobrança."),
      { status: 503, codigo: "nano_banana_nao_configurado" }
    );
  }
  const prompt = String(reqBody.prompt || "").trim();
  if (!prompt) {
    throw Object.assign(new Error("O campo 'prompt' é obrigatório."), { status: 400 });
  }
  const referencias = Array.isArray(reqBody.referenceImages) ? reqBody.referenceImages : [];
  if (referencias.length > 6) {
    throw Object.assign(new Error("Envie no máximo 6 imagens de referência."), { status: 400 });
  }
  const aspectRatio = String(reqBody.aspectRatio || "1:1");
  if (!["1:1", "16:9", "9:16", "4:3"].includes(aspectRatio)) {
    throw Object.assign(new Error("A proporção solicitada não é suportada."), { status: 400 });
  }

  const parts = [{ text: prompt }];
  for (const anexo of referencias) {
    const imagem = decodificarImagemReferencia(anexo);
    parts.push({ inline_data: { mime_type: imagem.mime, data: imagem.data } });
  }

  let resposta;
  try {
    const timeoutSignal = AbortSignal.timeout(45000);
    resposta = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODELO_NANO_BANANA}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": String(env.GEMINI_IMAGE_API_KEY).trim()
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"],
            imageConfig: { aspectRatio }
          }
        }),
        signal: signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
      }
    );
  } catch (erroFetch) {
    if (signal?.aborted) throw erroFetch;
    if (erroFetch?.name === "TimeoutError" || erroFetch?.name === "AbortError") {
      throw Object.assign(new Error("Nano Banana demorou demais para gerar a imagem. Tente novamente."), { status: 504 });
    }
    throw erroFetch;
  }

  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    const mensagem = dados?.error?.message || `Erro na API Gemini (HTTP ${resposta.status}).`;
    throw Object.assign(new Error(mensagem), { status: resposta.status, codigo: dados?.error?.status || "" });
  }

  const partes = dados?.candidates?.[0]?.content?.parts || [];
  const imagem = partes.find((parte) => parte?.inlineData?.data || parte?.inline_data?.data);
  const inlineData = imagem?.inlineData || imagem?.inline_data;
  if (!inlineData?.data) {
    throw Object.assign(new Error("Nano Banana não retornou uma imagem. Tente ajustar o prompt."), { status: 502 });
  }
  const mime = /^image\/(?:png|jpeg|webp)$/i.test(inlineData.mimeType || inlineData.mime_type)
    ? inlineData.mimeType || inlineData.mime_type
    : "image/png";
  return {
    provedor: "Google Gemini",
    modelo: MODELO_NANO_BANANA,
    url: `data:${mime};base64,${inlineData.data}`,
    urlPersistivel: false
  };
}

function erroPermiteFallbackImagem(erro) {
  if (!erro) return false;
  if (erro.codigo === "nano_banana_nao_configurado" || erro.name === "AbortError") return false;
  if (["own_purpose_objected", "consent_required", "consent_business"].includes(erro.codigo)) {
    return false;
  }
  return [403, 429, 502, 503, 504].includes(erro.status);
}

async function executarImagemPollinations(reqBody, signal) {
  const prompt = String(reqBody.prompt || "").trim();
  if (!prompt) return null;
  const largura = Math.min(1280, Math.max(256, Number(reqBody.width) || 1024));
  const altura = Math.min(1280, Math.max(256, Number(reqBody.height) || 1024));
  const seed = Math.floor(Math.random() * 1e9);
  const url =
    "https://image.pollinations.ai/prompt/" +
    encodeURIComponent(prompt.slice(0, 1800)) +
    `?width=${largura}&height=${altura}&seed=${seed}&nologo=true&model=z-image`;

  // O limite anônimo do Pollinations é por IP (1 imagem a cada 45s). Se o IP do
  // servidor estiver esgotado, devolvemos a URL mesmo assim: o navegador baixa a
  // imagem pelo IP do próprio usuário, que costuma ter cota livre.
  let verificado = false;
  try {
    const timeoutSignal = AbortSignal.timeout(15000);
    const resp = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal });
    const tipo = resp.headers.get("content-type") || "";
    if (resp.ok && tipo.startsWith("image/")) {
      await resp.arrayBuffer().catch(() => null);
      verificado = true;
    } else if (resp.status !== 429 && ![502, 503, 504].includes(resp.status)) {
      throw Object.assign(
        new Error(`Pollinations recusou a geração da imagem (HTTP ${resp.status}).`),
        { status: 502, codigo: "pollinations_rejected" }
      );
    }
  } catch (erro) {
    if (signal?.aborted) throw erro;
    if (erro.codigo === "pollinations_rejected") throw erro;
    // Sem verificação: deixa o navegador tentar carregar a URL direta
  }

  return { provedor: "Pollinations", modelo: "z-image", url, urlPersistivel: true, verificado };
}

async function gerarImagemGratuitaComFallback(reqBody, env, signal) {
  try {
    return await executarImagemUnoRouter(reqBody, env, signal);
  } catch (erroUno) {
    if (signal?.aborted) throw erroUno;
    if (!erroPermiteFallbackImagem(erroUno)) throw erroUno;
    const alternativa = await executarImagemPollinations(reqBody, signal);
    if (!alternativa) throw erroUno;
    console.log(
      `[imagem] UnoRouter indisponível (${erroUno.status || "erro"}); fallback Pollinations (${alternativa.verificado ? "verificado" : "direto no navegador"}).`
    );
    return alternativa;
  }
}

async function gerarImagemComFallback(reqBody, env, signal) {
  if (String(reqBody.model || "") !== MODELO_NANO_BANANA) {
    return gerarImagemGratuitaComFallback(reqBody, env, signal);
  }
  try {
    return await executarImagemNanoBanana(reqBody, env, signal);
  } catch (erroNano) {
    if (signal?.aborted || reqBody.referenceImages?.length || !erroPermiteFallbackImagem(erroNano)) {
      throw erroNano;
    }
    try {
      const resultado = await gerarImagemGratuitaComFallback(
        { ...reqBody, model: MODELO_IMAGEM_GRATUITO_PADRAO },
        env,
        signal
      );
      return { ...resultado, fallback: true };
    } catch (erroFallback) {
      throw Object.assign(
        new Error(`Nano Banana falhou: ${erroNano.message} O fallback gratuito também falhou: ${erroFallback.message}`),
        { status: erroFallback.status || erroNano.status || 502, codigo: erroNano.codigo || "" }
      );
    }
  }
}

// =========================================================================
// Música: busca de músicas, cifra (Cifra Club) e letra (Lyrics.ovh)
// =========================================================================

const CABECALHOS_MUSICA = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept-Language": "pt-BR,pt;q=0.9"
};

const CACHE_MUSICA_MS = 30 * 60 * 1000;
const cacheMusica = new Map();

const PALAVRAS_IGNORADAS_MUSICA = new Set([
  "a", "as", "o", "os", "de", "da", "das", "do", "dos", "e", "em", "na", "nas",
  "no", "nos", "para", "pra", "por", "com", "que", "um", "uma", "the", "of",
  "ao", "aos", "feat", "part", "versao", "ao-vivo", "remaster", "live"
]);

function lerCacheMusica(chave) {
  const item = cacheMusica.get(chave);
  if (!item) return undefined;
  if (Date.now() - item.em > CACHE_MUSICA_MS) {
    cacheMusica.delete(chave);
    return undefined;
  }
  return item.valor;
}

function salvarCacheMusica(chave, valor) {
  if (cacheMusica.size >= 150) {
    cacheMusica.delete(cacheMusica.keys().next().value);
  }
  cacheMusica.set(chave, { em: Date.now(), valor });
}

function slugMusica(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " e ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function tokensMusica(texto) {
  return slugMusica(texto)
    .split("-")
    .filter((token) => token && !PALAVRAS_IGNORADAS_MUSICA.has(token));
}

function decodificarEntidadesHtml(texto) {
  return String(texto)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return "";
      }
    })
    .replace(/&#(\d+);/g, (_, num) => {
      try {
        return String.fromCodePoint(Number(num));
      } catch {
        return "";
      }
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function extrairCifraDoHtml(html) {
  const marcador = html.indexOf('data-chord-content="true"');
  if (marcador === -1) return null;
  const inicio = html.lastIndexOf("<pre", marcador);
  const fim = html.indexOf("</pre>", marcador);
  if (inicio === -1 || fim === -1) return null;

  const pre = html.slice(inicio, fim + 6);
  const acordes = Array.from(
    new Set(Array.from(pre.matchAll(/data-chord-name="([^"]+)"/g), (m) => m[1]))
  );

  const texto = decodificarEntidadesHtml(
    pre
      .replace(/<div class="tabs">[\s\S]*?<\/div>/g, "")
      .replace(/<b[^>]*data-chord-name="[^"]*"[^>]*>[^<]*<\/b>/g, (tag) => {
        const nome = tag.match(/data-chord-name="([^"]*)"/);
        return nome ? nome[1] : "";
      })
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/div>/gi, "\n")
      .replace(/<[^>]+>/g, "")
  )
    .replace(/(\p{L})_+(\p{L})/gu, "$1$2")
    .replace(/\r/g, "")
    .split("\n")
    .map((linha) => linha.replace(/[ \t]+$/, "").replace(/^\u200b+/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!texto) return null;
  return { cifra: texto, acordes };
}

async function buscarMusicasOnline(termo) {
  const chave = "busca:" + termo.toLowerCase();
  const cache = lerCacheMusica(chave);
  if (cache !== undefined) return cache;

  let resp;
  try {
    resp = await fetch("https://api.lyrics.ovh/suggest/" + encodeURIComponent(termo), {
      headers: CABECALHOS_MUSICA,
      signal: AbortSignal.timeout(12000)
    });
  } catch {
    throw Object.assign(new Error("A busca de músicas não respondeu. Tente novamente."), { status: 502 });
  }
  if (!resp.ok) {
    throw Object.assign(new Error("A busca de músicas está indisponível agora."), { status: 502 });
  }

  const json = await resp.json().catch(() => ({}));
  const vistos = new Set();
  const resultados = [];
  for (const item of Array.isArray(json.data) ? json.data : []) {
    const titulo = String(item.title_short || item.title || "").trim();
    const artista = String(item.artist?.name || "").trim();
    if (!titulo || !artista) continue;
    const id = (artista + "|" + titulo).toLowerCase();
    if (vistos.has(id)) continue;
    vistos.add(id);
    resultados.push({ titulo, artista });
    if (resultados.length >= 10) break;
  }

  salvarCacheMusica(chave, resultados);
  return resultados;
}

async function localizarCifraClube(artista, titulo) {
  const chave = "cifra:" + artista.toLowerCase() + "|" + titulo.toLowerCase();
  const cache = lerCacheMusica(chave);
  if (cache !== undefined) return cache;

  const artistaSlug = slugMusica(artista);
  const alvo = tokensMusica(titulo);
  const candidatos = [];

  if (artistaSlug && alvo.length) {
    try {
      const resp = await fetch(`https://www.cifraclub.com.br/${artistaSlug}/`, {
        headers: CABECALHOS_MUSICA,
        signal: AbortSignal.timeout(12000)
      });
      if (resp.ok) {
        const html = await resp.text();
        const regex = new RegExp(`href="/${artistaSlug}/([a-z0-9-]+)/"`, "g");
        const vistos = new Set();
        let melhor = "";
        let melhorNota = 0;
        for (const m of html.matchAll(regex)) {
          const slug = m[1];
          if (vistos.has(slug)) continue;
          vistos.add(slug);
          const partes = new Set(
            slug.split("-").filter((t) => t && !PALAVRAS_IGNORADAS_MUSICA.has(t))
          );
          const nota = alvo.filter((t) => partes.has(t)).length / alvo.length;
          if (nota > melhorNota) {
            melhorNota = nota;
            melhor = slug;
          }
        }
        if (melhor && melhorNota >= 0.6) candidatos.push(melhor);
      }
    } catch {
      // Segue para as tentativas de URL direta
    }
  }

  for (const slug of [slugMusica(titulo), alvo.join("-")]) {
    if (slug && !candidatos.includes(slug)) candidatos.push(slug);
  }

  for (const slugTitulo of candidatos.slice(0, 4)) {
    const url = `https://www.cifraclub.com.br/${artistaSlug}/${slugTitulo}/`;
    try {
      const resp = await fetch(url, {
        headers: CABECALHOS_MUSICA,
        signal: AbortSignal.timeout(12000)
      });
      if (!resp.ok) continue;
      const html = await resp.text();
      const extraido = extrairCifraDoHtml(html);
      if (!extraido) continue;
      const achado = { cifra: extraido.cifra, acordes: extraido.acordes, url };
      salvarCacheMusica(chave, achado);
      return achado;
    } catch {
      // Tenta o próximo candidato
    }
  }

  salvarCacheMusica(chave, null);
  return null;
}

async function obterLetraOnline(artista, titulo) {
  const chave = "letra:" + artista.toLowerCase() + "|" + titulo.toLowerCase();
  const cache = lerCacheMusica(chave);
  if (cache !== undefined) return cache;

  let letra = "";
  try {
    const resp = await fetch(
      "https://api.lyrics.ovh/v1/" + encodeURIComponent(artista) + "/" + encodeURIComponent(titulo),
      { headers: CABECALHOS_MUSICA, signal: AbortSignal.timeout(12000) }
    );
    if (resp.ok) {
      const json = await resp.json().catch(() => ({}));
      letra = String(json.lyrics || "")
        .replace(/\r/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    }
  } catch {
    letra = "";
  }

  salvarCacheMusica(chave, letra);
  return letra;
}

async function montarAulaMusica(artista, titulo) {
  const [cifra, letra] = await Promise.all([
    localizarCifraClube(artista, titulo),
    obterLetraOnline(artista, titulo)
  ]);

  if (!cifra && !letra) {
    throw Object.assign(
      new Error(`Não encontrei cifra nem letra para "${titulo}" (${artista}). Tente buscar pelo nome exato da música.`),
      { status: 404 }
    );
  }

  return {
    titulo,
    artista,
    cifra: cifra?.cifra || "",
    acordes: cifra?.acordes || [],
    urlCifra: cifra?.url || "",
    letra,
    fonte: cifra ? "Cifra Club" : "Lyrics.ovh"
  };
}

async function tratarRotasApi(req, res, urlObj, env) {
  const pathname = urlObj.pathname;

  if (req.method === "GET" && pathname === "/api/status") {
    const mapa = mapearArquivosDoProjeto();
    const arquivosConectados = Array.from(mapa.entries())
      .filter(([chave]) => !chave.startsWith("file:"))
      .map(([rota]) => rota)
      .sort();

    const geminiLive = obterConfiguracaoGeminiLive(env);
    enviarJson(res, 200, {
      status: "online",
      url: SINGLE_URL,
      timestamp: new Date().toISOString(),
      integracoesEnv: {
        firebaseConfigurado: Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID),
        unoRouterConfigurado: Boolean(env.VITE_UNOROUTER_API_KEY),
        geminiLiveConfigurado: geminiLive.configurado,
        geminiChatConfigurado: geminiLive.configurado,
        geminiLiveModel: geminiLive.model,
        geminiLiveModeloNome: geminiLive.displayName,
        geminiLiveVoz: geminiLive.voice,
        envProtegido: true
      },
      arquivosConectados
    });
    return true;
  }

  if (pathname === "/api/gemini/live-token") {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      enviarJson(res, 405, { erro: "Use POST para criar uma sessão do Gemini Live." });
      return true;
    }

    if (!origemPermitida(req)) {
      enviarJson(res, 403, { erro: "Origem não permitida para iniciar o Gemini Live." });
      return true;
    }

    let opcoesVoz = {};
    try {
      const corpo = await lerCorpoJson(req);
      if (corpo.modo === "violao") {
        opcoesVoz = {
          modo: "violao",
          contexto: {
            titulo: String(corpo.contexto?.titulo || ""),
            artista: String(corpo.contexto?.artista || ""),
            acordes: Array.isArray(corpo.contexto?.acordes) ? corpo.contexto.acordes : []
          }
        };
      } else if (corpo.modo === "entrevista") {
        opcoesVoz = {
          modo: "entrevista",
          contexto: {
            cargo: String(corpo.contexto?.cargo || ""),
            nivel: String(corpo.contexto?.nivel || ""),
            estilo: String(corpo.contexto?.estilo || ""),
            empresa: String(corpo.contexto?.empresa || "")
          }
        };
      }
    } catch {
      opcoesVoz = {};
    }

    if (!permitirCriarTokenGemini(identificarCliente(req))) {
      enviarJson(res, 429, { erro: "Muitas sessões iniciadas. Aguarde alguns minutos e tente novamente." });
      return true;
    }

    try {
      const sessao = await criarTokenGeminiLive(env, opcoesVoz);
      enviarJson(res, 200, sessao);
    } catch (erro) {
      enviarJson(res, erro.status || 500, { erro: erro.message || "Falha ao criar sessão do Gemini Live." });
    }
    return true;
  }

  if (pathname === "/api/gemini/chat") {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      enviarJson(res, 405, { erro: "Use POST para conversar com o Gemini." });
      return true;
    }
    if (!origemPermitida(req)) {
      enviarJson(res, 403, { erro: "Origem não permitida para usar o Gemini." });
      return true;
    }

    try {
      const corpo = await lerCorpoJson(req);
      if (!corpo.prompt) {
        enviarJson(res, 400, { erro: "O campo 'prompt' é obrigatório." });
        return true;
      }
      const shopping =
        corpo.shopping && typeof corpo.shopping === "object" && !Array.isArray(corpo.shopping)
          ? corpo.shopping
          : null;
      let pesquisa = null;
      let systemInstruction = corpo.systemInstruction;
      if (shopping && corpo.webSearch) {
        pesquisa = await pesquisarWebProfunda(corpo.prompt, { maxPaginas: 6, shopping });
        systemInstruction = montarInstrucaoPesquisaShopping(
          pesquisa.contextoWeb,
          systemInstruction,
          shopping
        );
      }
      const resultado = await enviarChatGeminiServidor({
        prompt: corpo.prompt,
        historico: corpo.history,
        systemInstruction,
        reasoningLevel: corpo.reasoningLevel,
        attachments: corpo.attachments,
        webSearch: Boolean(corpo.webSearch && !shopping),
        env
      });
      enviarJson(res, 200, {
        ...resultado,
        ...(pesquisa ? { fontes: pesquisa.fontes, buscasWeb: pesquisa.buscasWeb } : {})
      });
    } catch (erro) {
      enviarJson(res, erro.status || 500, { erro: erro.message || "Falha ao conversar com o Gemini." });
    }
    return true;
  }

  if (req.method === "GET" && pathname === "/api/financas/referencias") {
    try {
      const taxas = await buscarTaxasBCB({ forcar: urlObj.searchParams.get("forcar") === "1" });
      enviarJson(res, 200, taxas);
    } catch (erro) {
      enviarJson(res, 502, { erro: erro.message || "Não foi possível consultar as taxas do Banco Central." });
    }
    return true;
  }

  if (req.method === "GET" && pathname === "/api/models") {
    const catalogo = await montarCatalogoDinamicoModelos(env);
    enviarJson(res, 200, catalogo);
    return true;
  }

  if (req.method === "GET" && pathname === "/api/proxy/espn") {
    const target = urlObj.searchParams.get("url") || "";
    try {
      const parsed = new URL(target);
      const allowedHosts = new Set([
        "site.api.espn.com",
        "site.web.api.espn.com",
        "sports.core.api.espn.com",
        "cdn.espn.com"
      ]);
      if (parsed.protocol !== "https:" || !allowedHosts.has(parsed.hostname)) {
        enviarJson(res, 403, { erro: "Host ESPN não permitido." });
        return true;
      }
      const resp = await fetch(parsed.toString(), {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8000)
      });
      const text = await resp.text();
      res.writeHead(resp.status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(text);
      return true;
    } catch (err) {
      enviarJson(res, 502, { erro: "Falha ao consultar ESPN: " + err.message });
      return true;
    }
  }

  if (req.method === "GET" && pathname === "/api/musica/buscar") {
    const termo = (urlObj.searchParams.get("q") || "").trim();
    if (termo.length < 2) {
      enviarJson(res, 400, { erro: "Digite o nome da música ou do artista." });
      return true;
    }
    try {
      const resultados = await buscarMusicasOnline(termo);
      enviarJson(res, 200, { resultados });
    } catch (erro) {
      enviarJson(res, erro.status || 502, { erro: erro.message || "Falha ao buscar músicas." });
    }
    return true;
  }

  if (req.method === "GET" && pathname === "/api/musica/aula") {
    const artista = (urlObj.searchParams.get("artista") || "").trim();
    const titulo = (urlObj.searchParams.get("titulo") || "").trim();
    if (!artista || !titulo) {
      enviarJson(res, 400, { erro: "Informe o artista e a música." });
      return true;
    }
    try {
      const aula = await montarAulaMusica(artista, titulo);
      enviarJson(res, 200, aula);
    } catch (erro) {
      enviarJson(res, erro.status || 502, { erro: erro.message || "Falha ao montar a aula." });
    }
    return true;
  }

  if (req.method === "POST" && pathname === "/api/chat") {
    let emModoStream = false;
    try {
      const corpo = await lerCorpoJson(req);
      const prompt = corpo.prompt;
      const model = corpo.model || "gpt-5.4:free";
      const reasoningLevel = corpo.reasoningLevel || "Alto";
      emModoStream = Boolean(corpo.stream);

      if (!prompt) {
        enviarJson(res, 400, { erro: "O campo 'prompt' é obrigatório." });
        return true;
      }

      const rota = resolverModeloExecucao(model, prompt, reasoningLevel);
      const usarWebSearch = Boolean(corpo.webSearch);
      const shopping =
        corpo.shopping && typeof corpo.shopping === "object" && !Array.isArray(corpo.shopping)
          ? corpo.shopping
          : null;

      if (emModoStream) {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive"
        });
      }

      let pesquisa = null;
      if (usarWebSearch) {
        pesquisa = await pesquisarWebProfunda(prompt, {
          maxPaginas: shopping ? 6 : 4,
          shopping: shopping || undefined
        });
        if (emModoStream) {
          enviarEventoSse(res, {
            fase: "fontes_prontas",
            fontes: pesquisa.fontes,
            buscasWeb: pesquisa.buscasWeb
          });
        }
        corpo.systemInstruction = shopping
          ? montarInstrucaoPesquisaShopping(pesquisa.contextoWeb, corpo.systemInstruction, shopping)
          : montarInstrucaoPesquisaWeb(pesquisa.contextoWeb, corpo.systemInstruction);
        corpo.maxTokens = corpo.maxTokens || 6144;
        if (corpo.temperature == null) corpo.temperature = 0.45;
      }

      if (emModoStream) {
        const resultado = await executarChatUnoRouter(corpo, rota, env, res);
        enviarEventoSse(res, {
          done: true,
          provedor: resultado.provedor,
          modelo: resultado.modelo,
          texto: resultado.resposta,
          fontes: pesquisa?.fontes || [],
          buscasWeb: pesquisa?.buscasWeb || []
        });
        res.write("data: [DONE]\n\n");
        res.end();
        return true;
      }

      const resultado = await executarChatUnoRouter(corpo, rota, env, null);
      enviarJson(res, 200, {
        ...resultado,
        fontes: pesquisa?.fontes || [],
        buscasWeb: pesquisa?.buscasWeb || []
      });
      return true;
    } catch (err) {
      if (emModoStream && res.headersSent) {
        enviarEventoSse(res, { error: err.message || "Erro ao gerar resposta." });
        res.write("data: [DONE]\n\n");
        res.end();
      } else {
        enviarJson(res, err.status || 500, { erro: err.message });
      }
      return true;
    }
  }

  if (req.method === "POST" && pathname === "/api/imagem") {
    const controlador = new AbortController();
    req.once("aborted", () => controlador.abort());
    res.once("close", () => {
      if (!res.writableEnded) controlador.abort();
    });
    try {
      const corpo = await lerCorpoJson(req);
      const resultado = await gerarImagemComFallback(corpo, env, controlador.signal);
      enviarJson(res, 200, resultado);
    } catch (err) {
      if (!controlador.signal.aborted && !res.destroyed) {
        enviarJson(res, err.status || 500, {
          erro: err.message || "Erro ao gerar imagem.",
          codigo: err.codigo || "",
          link: err.link || ""
        });
      }
    }
    return true;
  }

  return false;
}

// =========================================================================
// 6. SERVIDOR ÚNICO EM http://localhost:4145
// =========================================================================
const tratarRequisicao = async (req, res) => {
  const envAtual = carregarEnvDinamico();
  const urlObj = new URL(req.url || "/", SINGLE_URL);
  const pathname = urlObj.pathname;

  // Bloqueio explícito contra qualquer tentativa de acesso ao .env ou dotfiles
  if (caminhoEhSensivel(pathname)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("403 - Acesso bloqueado a arquivo protegido.");
    return;
  }

  if (pathname === "/dashboard" || pathname === "/dashboard.html") {
    res.writeHead(302, {
      "Set-Cookie": "ws_session=active; Path=/; SameSite=Lax",
      Location: "/"
    });
    res.end();
    return;
  }

  if (pathname === "/login" || pathname === "/login.html") {
    res.writeHead(302, {
      "Set-Cookie": "ws_session=; Path=/; Max-Age=0; SameSite=Lax",
      Location: "/"
    });
    res.end();
    return;
  }

  // Endpoints de API internos
  if (pathname.startsWith("/api/")) {
    const atendido = await tratarRotasApi(req, res, urlObj, envAtual);
    if (atendido) return;
    enviarJson(res, 404, { erro: "Endpoint " + pathname + " não encontrado." });
    return;
  }

  // Entrega da tela ativa e dos arquivos estáticos do projeto
  const caminhoTela = pathname === "/"
    ? temSessaoAtiva(req) ? "/HTML/dashboard.html" : "/HTML/login.html"
    : pathname;
  const arquivoLocal = resolverArquivoDinamico(caminhoTela);

  if (!arquivoLocal) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("404 - Recurso não encontrado: " + pathname);
    return;
  }

  const ext = path.extname(arquivoLocal).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";

  if (ext === ".js" || ext === ".mjs") {
    const codigoOriginal = fs.readFileSync(arquivoLocal, "utf-8");
    const codigoComEnv = injetarVariaveisAmbienteNoJS(codigoOriginal, envAtual);
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-cache"
    });
    res.end(codigoComEnv);
    return;
  }

  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "no-cache"
  });
  fs.createReadStream(arquivoLocal).pipe(res);
};

const server = http.createServer(tratarRequisicao);

if (!EM_VERCEL) {
  server.listen(PORT, HOST, () => {
    console.log("\nServidor ativo em: " + SINGLE_URL + "\n");
  });
}

export { tratarRequisicao, executarImagemNanoBanana, gerarImagemComFallback };
