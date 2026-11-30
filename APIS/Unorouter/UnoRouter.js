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
