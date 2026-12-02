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

const MODOS_VOZ = new Set(["violao", "entrevista"]);

function limparTextoCurto(valor, limite) {
  return String(valor || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limite);
}

function montarInstrucaoViolao(contexto = {}) {
  const titulo = limparTextoCurto(contexto.titulo, 80);
  const artista = limparTextoCurto(contexto.artista, 80);
  const acordes = Array.isArray(contexto.acordes)
    ? contexto.acordes
        .map((acorde) => limparTextoCurto(acorde, 10))
        .filter((acorde) => /^[A-G][#b]?[\w()/+º°.\-]{0,8}$/.test(acorde))
        .slice(0, 12)
    : [];
  const referencia = acordes.length
    ? acordes.join(", ")
    : "Em, Am, C, G, D, Dm, E, E7, D7, A7, A, C7";
  const musica = titulo
    ? `A música da aula é "${titulo}"${artista ? `, de ${artista}` : ""}.`
    : "Ainda não há música escolhida; use os acordes de referência.";

  return `Você é o WillIAn Professor de Violão, um professor de violão em tempo real para iniciantes. Você ouve o som do violão pelo microfone.
Tarefa principal: identificar pelo som qual acorde a pessoa está tocando. Ao ouvir, diga o nome provável ("parece um G", "acho que é um Em"), elogie quando estiver limpo e corrija o que estiver abafado, em no máximo duas frases.
Acordes de referência da aula: ${referencia}.
${musica}
Regras: fale português do Brasil, devagar e em frases curtas; se o som estiver fraco ou ambíguo, peça para tocar mais perto do microfone em vez de adivinhar; se a pessoa falar, responda e ensine postura, palhetada e troca de acordes; nunca afirme uma identificação com certeza absoluta.`;
}

function montarInstrucaoEntrevista(contexto = {}) {
  const cargo = limparTextoCurto(contexto.cargo, 80) || "Desenvolvedor(a) de Software";
  const nivel = limparTextoCurto(contexto.nivel, 30) || "Pleno";
  const estilo = limparTextoCurto(contexto.estilo, 30) || "Mista (técnica e comportamental)";
  const empresa = limparTextoCurto(contexto.empresa, 80);
  const contextoEmpresa = empresa ? ` na empresa/contexto "${empresa}"` : "";

  return `Você é um(a) entrevistador(a) sênior conduzindo uma simulação realista de entrevista de emprego em tempo real por voz.
Vaga simulada: ${cargo} (nível ${nivel})${contextoEmpresa}.
Estilo da entrevista: ${estilo}.

Regras da simulação:
1. Fale em português do Brasil com naturalidade, tom profissional e acolhedor, usando frases curtas e objetivas.
2. Comece cumprimentando a pessoa candidata, confirmando brevemente a vaga e fazendo a primeira pergunta.
3. Faça APENAS UMA pergunta por vez e aguarde a resposta.
4. Ouça com atenção e faça perguntas de aprofundamento (follow-up) baseadas no que a pessoa respondeu, como em uma entrevista real.
5. Se a pessoa pedir feedback, disser "encerrar entrevista" ou após cerca de 5 a 6 perguntas, faça uma avaliação construtiva e direta: destaque 2 pontos fortes, 2 pontos de melhoria e dê uma dica prática final.`;
}

export function obterConfiguracaoGeminiLive(env = {}, opcoes = {}) {
  const apiKey = env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.VITE_GEMINI_API_KEY || "";
  const modelSolicitado = env.GEMINI_LIVE_MODEL || env.VITE_GEMINI_LIVE_MODEL || "";
  const model = MODELOS_GRATUITOS.has(modelSolicitado) ? modelSolicitado : MODELO_GEMINI_LIVE_PADRAO;
  const vozSolicitada = env.GEMINI_LIVE_VOICE || env.VITE_GEMINI_LIVE_VOICE || "";
  const voice = VOZES_DISPONIVEIS.has(vozSolicitada) ? vozSolicitada : VOZ_PADRAO;

  const setup = {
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
  };

  if (opcoes.modo === "violao") {
    setup.systemInstruction = {
      parts: [{ text: montarInstrucaoViolao(opcoes.contexto) }]
    };
  } else if (opcoes.modo === "entrevista") {
    setup.systemInstruction = {
      parts: [{ text: montarInstrucaoEntrevista(opcoes.contexto) }]
    };
  }

  return {
    apiKey,
    model,
    voice,
    displayName: NOMES_MODELOS[model] || model,
    configurado: Boolean(apiKey),
    modo: MODOS_VOZ.has(opcoes.modo) ? opcoes.modo : "",
    setup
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

export async function criarTokenGeminiLive(env = {}, opcoes = {}) {
  const { apiKey, model, voice, displayName, configurado, modo, setup } = obterConfiguracaoGeminiLive(env, opcoes);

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
    modo,
    expireTime: dados.expireTime || corpo.expireTime,
    newSessionExpireTime: dados.newSessionExpireTime || corpo.newSessionExpireTime
  };
}
