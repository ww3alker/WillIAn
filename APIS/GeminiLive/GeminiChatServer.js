const MODELO_GEMINI_CHAT_PADRAO = "gemini-2.5-flash";

function normalizarHistorico(historico) {
  if (!Array.isArray(historico)) return [];
  return historico
    .filter((item) => item && typeof item.texto === "string" && item.texto.trim())
    .slice(-20)
    .map((item) => ({
      role: item.papel === "model" || item.papel === "assistant" ? "model" : "user",
      parts: [{ text: item.texto }]
    }));
}

function partesDosAnexos(attachments) {
  if (!Array.isArray(attachments)) return [];
  return attachments
    .slice(0, 6)
    .flatMap((anexo) => {
      if (!anexo || anexo.tipo !== "imagem" || typeof anexo.dataUrl !== "string") return [];
      const match = anexo.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) return [];
      return [{ inlineData: { mimeType: match[1], data: match[2] } }];
    });
}

export async function enviarChatGeminiServidor({
  prompt,
  historico = [],
  systemInstruction = "",
  reasoningLevel = "Alto",
  attachments = [],
  webSearch = false,
  env = {}
}) {
  const apiKey = env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.VITE_GEMINI_API_KEY || "";
  if (!apiKey) {
    const erro = new Error("O Gemini de texto não está configurado no servidor.");
    erro.status = 503;
    throw erro;
  }

  const model = env.GEMINI_CHAT_MODEL || MODELO_GEMINI_CHAT_PADRAO;
  const temperatura = reasoningLevel === "Baixo" ? 0.4 : reasoningLevel === "Médio" ? 0.7 : 0.9;
  const partesAnexos = partesDosAnexos(attachments);
  const contents = [
    ...normalizarHistorico(historico),
    { role: "user", parts: [{ text: String(prompt || "Analise os anexos enviados.") }, ...partesAnexos] }
  ];

  const corpo = {
    contents,
    generationConfig: {
      temperature: temperatura,
      maxOutputTokens: 4096
    }
  };

  if (systemInstruction) {
    corpo.systemInstruction = { parts: [{ text: systemInstruction }] };
  }
  if (webSearch) {
    corpo.tools = [{ google_search: {} }];
  }

  let resposta;
  try {
    resposta = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(30000)
    });
  } catch (erro) {
    if (erro?.name === "TimeoutError" || erro?.name === "AbortError") {
      const erroTimeout = new Error("O Gemini demorou para responder. Tente novamente.");
      erroTimeout.status = 504;
      throw erroTimeout;
    }
    const erroRede = new Error("Não foi possível conectar ao Gemini. Verifique a internet do servidor.");
    erroRede.status = 502;
    throw erroRede;
  }

  if (!resposta.ok) {
    const detalhe = await resposta.json().catch(() => null);
    const mensagem = detalhe?.error?.message || "";
    console.warn(`[Gemini Chat] Falha HTTP ${resposta.status}: ${mensagem}`);

    if (resposta.status === 429) {
      const erroLimite = new Error("O limite gratuito do Gemini foi atingido. Tente novamente mais tarde.");
      erroLimite.status = 429;
      throw erroLimite;
    }
    if (resposta.status === 403) {
      const erroPermissao = new Error("A chave Gemini não tem permissão para usar este modelo.");
      erroPermissao.status = 403;
      throw erroPermissao;
    }
    const erroGemini = new Error("O Gemini não conseguiu gerar a resposta.");
    erroGemini.status = 502;
    throw erroGemini;
  }

  const dados = await resposta.json().catch(() => null);
  const texto = dados?.candidates?.[0]?.content?.parts
    ?.map((parte) => parte.text || "")
    .join("")
    .trim();

  if (!texto) {
    const erroVazio = new Error("O Gemini retornou uma resposta vazia.");
    erroVazio.status = 502;
    throw erroVazio;
  }

  return {
    provedor: "Gemini",
    modelo: model,
    resposta: texto,
    usage: dados?.usageMetadata || null
  };
}
