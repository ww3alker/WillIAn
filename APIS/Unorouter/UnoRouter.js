import { enviarChatServidorStream } from "../Firebase/FirebaseClient.js";

export const MODELOS_GRATUITOS_UNOROUTER = {
  gpt: [
    { id: "gpt-6-luna:free", nome: "GPT-6 Luna", contexto: "1.1M", tipo: "chat" },
    { id: "gpt-6:free", nome: "GPT-6", contexto: "1.1M", tipo: "chat" },
    { id: "gpt-5.4-mini:free", nome: "GPT-5.4 Mini", contexto: "400K", tipo: "chat" },
    { id: "gpt-5.4:free", nome: "GPT-5.4", contexto: "1.1M", tipo: "chat" },
    { id: "gpt-5-mini:free", nome: "GPT-5 Mini", contexto: "400K", tipo: "chat" },
    { id: "gpt-4o:free", nome: "GPT-4o", contexto: "128K", tipo: "chat" },
    { id: "gpt-oss-120b:free", nome: "GPT-OSS 120B", contexto: "131K", tipo: "chat" },
    { id: "gpt-oss-20b:free", nome: "GPT-OSS 20B", contexto: "128K", tipo: "chat" }
  ],
  deepseek: [
    { id: "deepseek-v4.1-flash-1017:free", nome: "DeepSeek V4.1 Flash (1017)", contexto: "1M", tipo: "chat" },
    { id: "deepseek-v4.1-flash:free", nome: "DeepSeek V4.1 Flash", contexto: "1M", tipo: "chat" },
    { id: "deepseek-v4-flash:free", nome: "DeepSeek V4 Flash", contexto: "1M", tipo: "chat" }
  ],
  visao: [
    { id: "llama-3.2-11b-vision:free", nome: "Llama 3.2 Vision", contexto: "128K", tipo: "chat" },
    { id: "qwen2.5-vl-7b-instruct-awq:free", nome: "Qwen2.5 VL", contexto: "128K", tipo: "chat" },
    { id: "nemotron-3.5-super-vl:free", nome: "Nemotron 3.5 Super VL", contexto: "128K", tipo: "chat" }
  ],
  geral: [
    { id: "qwen2.5-coder-32b:free", nome: "Qwen2.5 Coder", contexto: "32K", tipo: "chat" },
    { id: "mistral-small:free", nome: "Mistral Small", contexto: "128K", tipo: "chat" },
    { id: "gemma-4-12b:free", nome: "Gemma 4 12B", contexto: "128K", tipo: "chat" }
  ]
};

export const MODELO_PADRAO_UNOROUTER = "gpt-5.4:free";

export const MODELOS_IMAGEM_GRATUITOS_UNOROUTER = {
  agnes: [
    { id: "agnes-image-2.5-flash:free", nome: "Agnes 2.5 Flash", descricao: "Rápido · grátis" },
    { id: "agnes-image-2.1-flash:free", nome: "Agnes 2.1 Flash", descricao: "Rápido · grátis" },
    { id: "agnes-image-2.0-flash:free", nome: "Agnes 2.0 Flash", descricao: "Rápido · grátis" }
  ],
  horde: [
    { id: "juggernaut-xl:free", nome: "Juggernaut XL", descricao: "Fotorrealista · AI Horde" },
    { id: "dreamshaper:free", nome: "DreamShaper", descricao: "Uso geral · AI Horde" },
    { id: "absolutereality:free", nome: "AbsoluteReality", descricao: "Fotorrealista · AI Horde" },
    { id: "albedobase-xl-sdxl:free", nome: "AlbedoBase XL", descricao: "Uso geral · AI Horde" },
    { id: "anything-v5:free", nome: "Anything V5", descricao: "Anime · AI Horde" },
    { id: "icbinp-i-cant-believe-its-not-photography:free", nome: "ICBINP", descricao: "Fotografia · AI Horde" }
  ]
};

export const MODELO_IMAGEM_PADRAO_UNOROUTER = "agnes-image-2.5-flash:free";

export function listarModelosImagemGratuitos() {
  return Object.values(MODELOS_IMAGEM_GRATUITOS_UNOROUTER).flat();
}


export function listarModelosChatGratuitos() {
  return Object.values(MODELOS_GRATUITOS_UNOROUTER)
    .flat()
    .filter((modelo) => modelo.tipo === "chat");
}

export async function enviarChatUnoRouter(prompt, modelo, historico = [], opcoes = {}) {
  const resultado = await enviarChatServidorStream(prompt, modelo, historico, null, {
    ...opcoes,
    stream: false
  });
  return {
    texto: resultado.texto,
    modeloUtilizado: resultado.modelo,
    usoTokens: resultado.tokens
  };
}

export async function enviarChatUnoRouterStream(prompt, modelo, historico = [], onChunk, opcoes = {}) {
  return enviarChatServidorStream(prompt, modelo, historico, onChunk, {
    ...opcoes,
    stream: true
  });
}

export async function gerarImagemUnoRouter(prompt, modelo, opcoes = {}) {
  const resposta = await fetch("/api/imagem", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt,
      model: modelo,
      width: opcoes.width,
      height: opcoes.height
    }),
    signal: opcoes.signal
  });
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    const erro = new Error(dados.erro || `Falha ao gerar imagem (HTTP ${resposta.status}).`);
    erro.codigo = dados.codigo || "";
    erro.link = dados.link || "";
    throw erro;
  }
  return dados;
}

