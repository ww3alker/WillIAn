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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = __dirname;

const argumentoPort = process.argv.find((argumento) => argumento.startsWith("--port="));
const PORT = Number(argumentoPort?.slice("--port=".length) || process.env.PORT) || 4145;
const HOST = "localhost";
const EM_VERCEL = Boolean(process.env.VERCEL);
const SINGLE_URL = EM_VERCEL
  ? "https://" + (process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || "w3labs-willian.vercel.app")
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
  "coverage"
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

function caminhoEhSensivel(pathname) {
  const normalizado = decodeURIComponent(pathname || "/").toLowerCase();
  const segmentos = normalizado.split("/").filter(Boolean);
  for (const seg of segmentos) {
    if (
      seg.startsWith(".") ||
      seg === "server.js" ||
      seg === "package.json" ||
      seg === "package-lock.json"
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
    fs.existsSync(caminhoDireto) &&
    fs.statSync(caminhoDireto).isFile()
  ) {
    return caminhoDireto;
  }

  // 2ª tentativa: índice relativo case-insensitive
  const peloRelativo = mapa.get(limpo.toLowerCase());
  if (peloRelativo) return peloRelativo;

  // 3ª tentativa: busca dinâmica pelo nome do arquivo em qualquer subpasta
  const baseName = path.basename(limpo).toLowerCase();
  if (baseName && mapa.has("file:" + baseName)) {
    return mapa.get("file:" + baseName);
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
      /\b(c[oó]digo|arquitetura|debug|analis[ae]|compare|gr[aá]fico|equa[cç][aã]o|estrat[eé]gia|relat[oó]rio|sql|api|refator|agro|t[aá]tica)\b/i.test(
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
  const respUno = await fetch(baseUrl + "/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + apiKey
    },
    body: JSON.stringify({
      model: rota.modeloReal,
      messages,
      temperature: reqBody.temperature ?? rota.temperature,
      max_tokens: reqBody.maxTokens ?? 4096,
      stream
    })
  });

  if (!respUno.ok) {
    const errJson = await respUno.json().catch(() => ({}));
    throw Object.assign(
      new Error(errJson?.error?.message || `Erro na UnoRouter (HTTP ${respUno.status})`),
      { status: respUno.status }
    );
  }

  if (!stream) {
    const dadosUno = await respUno.json();
    const conteudo = dadosUno?.choices?.[0]?.message?.content || "";
    return {
      provedor: "UnoRouter",
      modelo: dadosUno?.model || rota.modeloReal,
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

    req.resume();
    if (!permitirCriarTokenGemini(identificarCliente(req))) {
      enviarJson(res, 429, { erro: "Muitas sessões iniciadas. Aguarde alguns minutos e tente novamente." });
      return true;
    }

    try {
      const sessao = await criarTokenGeminiLive(env);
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
      const resultado = await enviarChatGeminiServidor({
        prompt: corpo.prompt,
        historico: corpo.history,
        systemInstruction: corpo.systemInstruction,
        reasoningLevel: corpo.reasoningLevel,
        attachments: corpo.attachments,
        env
      });
      enviarJson(res, 200, resultado);
    } catch (erro) {
      enviarJson(res, erro.status || 500, { erro: erro.message || "Falha ao conversar com o Gemini." });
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

      if (emModoStream) {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive"
        });

        const resultado = await executarChatUnoRouter(corpo, rota, env, res);
        enviarEventoSse(res, {
          done: true,
          provedor: resultado.provedor,
          modelo: resultado.modelo,
          texto: resultado.resposta
        });
        res.write("data: [DONE]\n\n");
        res.end();
        return true;
      }

      const resultado = await executarChatUnoRouter(corpo, rota, env, null);
      enviarJson(res, 200, resultado);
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

export { tratarRequisicao };
