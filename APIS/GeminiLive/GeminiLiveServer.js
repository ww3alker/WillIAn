// Modelo padrão verificado no nível gratuito em 2026-11-30 (áudio real funcionando).
export const MODELO_GEMINI_LIVE_PADRAO = "gemini-3.8-live";
const MODELOS_GRATUITOS = new Set([MODELO_GEMINI_LIVE_PADRAO, "gemini-3.1-flash-live-preview"]);
const VOZES_DISPONIVEIS = new Set(["Aoede", "Kore", "Puck", "Charon", "Fenrir", "Leda", "Orus", "Zephyr"]);
const VOZ_PADRAO = "Aoede";
const NOMES_MODELOS = {
  "gemini-3.8-live": "Gemini 3.8 Live",
  "gemini-3.1-flash-live-preview": "Gemini 3.1 Flash Live Preview"
};
const JANELA_LIMITE_MS = 10 * 60 * 1000;
const LIMITE_TOKENS_POR_JANELA = 12;
const tentativas = new Map();

class ErroGeminiLive extends Error {
  constructor(mensagem, status = 502) {
    super(mensagem);
    this.name = "ErroGeminiLive";
    this.status = status;
  }
}

export function obterConfiguracaoGeminiLive(env = {}) {
  const apiKey = env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.VITE_GEMINI_API_KEY || "";
  const modelSolicitado = env.GEMINI_LIVE_MODEL || env.VITE_GEMINI_LIVE_MODEL || "";
  const model = MODELOS_GRATUITOS.has(modelSolicitado) ? modelSolicitado : MODELO_GEMINI_LIVE_PADRAO;
  const vozSolicitada = env.GEMINI_LIVE_VOICE || env.VITE_GEMINI_LIVE_VOICE || "";
  const voice = VOZES_DISPONIVEIS.has(vozSolicitada) ? vozSolicitada : VOZ_PADRAO;

  return {
    apiKey,
    model,
    voice,
    displayName: NOMES_MODELOS[model] || model,
    configurado: Boolean(apiKey),
    setup: {
      model: `models/${model}`,
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          languageCode: "pt-BR",
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice }
          }
        }
      },
      realtimeInputConfig: {
        automaticActivityDetection: {
          disabled: false,
          prefixPaddingMs: 300,
          silenceDurationMs: 700,
          startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
          endOfSpeechSensitivity: "END_SENSITIVITY_LOW"
        }
      },
      contextWindowCompression: {
        slidingWindow: {}
      },
      systemInstruction: {
        parts: [
          {
            text: "Você é o WillIAn, assistente de voz em tempo real do painel WillIAn. Fale português do Brasil com naturalidade, frases curtas e uma ideia por vez. Você ajuda com estudos (planos, resumos, exercícios e mais de 60 matérias), agro (clima, plantio, pulverização, estoque e talhões), esportes (VarzIA) e tarefas do dia a dia. Se o pedido depender de dados ao vivo do painel, oriente a pessoa a consultar o card correspondente; nunca invente placares, chuvas, preços ou estoques. Não prometa funcionalidades que não existem."
          }
        ]
      },
      inputAudioTranscription: {
        languageCodes: ["pt-BR"]
      },
      outputAudioTranscription: {
        languageCodes: ["pt-BR"]
      }
    }
  };
}

export function permitirCriarTokenGemini(chave) {
  const agora = Date.now();

  for (const [chaveExistente, registro] of tentativas) {
    if (registro.expiraEm <= agora) tentativas.delete(chaveExistente);
  }

  const registro = tentativas.get(chave) || { quantidade: 0, expiraEm: agora + JANELA_LIMITE_MS };
  registro.quantidade += 1;
  tentativas.set(chave, registro);

  return registro.quantidade <= LIMITE_TOKENS_POR_JANELA;
}

export async function criarTokenGeminiLive(env = {}) {
  const { apiKey, model, voice, displayName, configurado, setup } = obterConfiguracaoGeminiLive(env);

  if (!configurado) {
    throw new ErroGeminiLive(
      "O Gemini Live ainda não está configurado. Adicione GEMINI_API_KEY ao arquivo .env do servidor.",
      503
    );
  }

  const agora = Date.now();
  const corpo = {
    bidiGenerateContentSetup: setup,
    uses: 1,
    expireTime: new Date(agora + 30 * 60 * 1000).toISOString(),
    newSessionExpireTime: new Date(agora + 60 * 1000).toISOString()
  };

  let resposta;

  try {
    resposta = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(10000)
    });
  } catch (erro) {
    if (erro?.name === "TimeoutError" || erro?.name === "AbortError") {
      throw new ErroGeminiLive("O Gemini demorou para responder. Tente novamente.", 504);
    }
    throw new ErroGeminiLive("Não foi possível conectar ao Gemini. Verifique a internet do servidor.", 502);
  }

  if (!resposta.ok) {
    const detalhe = await resposta.json().catch(() => null);
    const mensagemGoogle = detalhe?.error?.message || "";
    console.warn(`[Gemini Live] Falha ao criar token: HTTP ${resposta.status} ${mensagemGoogle}`.trim());

    if (resposta.status === 429) {
      throw new ErroGeminiLive("O limite gratuito do Gemini foi atingido. Tente novamente mais tarde.", 429);
    }
    if (resposta.status === 403) {
      throw new ErroGeminiLive("A chave Gemini não tem permissão para usar o Gemini Live.", 403);
    }
    if (resposta.status === 400) {
      throw new ErroGeminiLive("A configuração do modelo Gemini Live foi recusada pelo Google.", 502);
    }
    throw new ErroGeminiLive("O Gemini não conseguiu criar a sessão de voz.", 502);
  }

  const dados = await resposta.json().catch(() => null);
  if (!dados?.name) {
    throw new ErroGeminiLive("O Gemini retornou uma sessão inválida. Tente novamente.", 502);
  }

  return {
    token: dados.name,
    model,
    displayName,
    voice,
    expireTime: dados.expireTime || corpo.expireTime,
    newSessionExpireTime: dados.newSessionExpireTime || corpo.newSessionExpireTime
  };
}
