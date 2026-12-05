import { enviarChatServidorStream } from "../Firebase/FirebaseClient.js";

const SUFIXO_GRATUITO = ":free";

export const NIVEIS_PENSAMENTO_PROFUNDO = {
  desligado: { id: "desligado", label: "Desligado", effort: null, orcamentoTokens: 0 },
  baixo: { id: "baixo", label: "Baixo", effort: "low", orcamentoTokens: 2048 },
  medio: { id: "medio", label: "Médio", effort: "medium", orcamentoTokens: 6144 },
  alto: { id: "alto", label: "Alto", effort: "high", orcamentoTokens: 16384 },
  maximo: { id: "maximo", label: "Máximo", effort: "high", orcamentoTokens: 32768 }
};

export const CONFIG_PESQUISA_WEB_PADRAO = {
  ativo: false,
  profundidade: "basica", // "basica" | "completa"
  maxResultados: 5,
  recencia: "qualquer", // "qualquer" | "dia" | "semana" | "mes"
  idioma: "pt-BR",
  incluirFontes: true,
  usarEndpointLocal: false, // true para buscar em /api/pesquisa-web antes de enviar ao modelo
  endpoint: "/api/pesquisa-web"
};

export const MODELOS_GRATUITOS_UNOROUTER = {
  gpt: [
    {
      id: "gpt-6-luna:free",
      nome: "GPT-6 Luna",
      contexto: "1.1M",
      contextoTokens: 1100000,
      tipo: "chat",
      categoria: "gpt",
      capacidades: { visao: true, pensamentoProfundo: true, pesquisaWeb: true, codigo: true },
      nivelPensamentoPadrao: "alto",
      recomendadoPara: ["raciocinio", "pesquisa", "contexto-longo"]
    },
    {
      id: "gpt-6:free",
      nome: "GPT-6",
      contexto: "1.1M",
      contextoTokens: 1100000,
      tipo: "chat",
      categoria: "gpt",
      capacidades: { visao: true, pensamentoProfundo: true, pesquisaWeb: true, codigo: true },
      nivelPensamentoPadrao: "alto",
      recomendadoPara: ["raciocinio", "pesquisa", "geral"]
    },
    {
      id: "gpt-5.4:free",
      nome: "GPT-5.4",
      contexto: "1.1M",
      contextoTokens: 1100000,
      tipo: "chat",
      categoria: "gpt",
      capacidades: { visao: true, pensamentoProfundo: true, pesquisaWeb: true, codigo: true },
      nivelPensamentoPadrao: "medio",
      recomendadoPara: ["geral", "pesquisa", "codigo"]
    },
    {
      id: "gpt-5.4-mini:free",
      nome: "GPT-5.4 Mini",
      contexto: "400K",
      contextoTokens: 400000,
      tipo: "chat",
      categoria: "gpt",
      capacidades: { visao: true, pensamentoProfundo: true, pesquisaWeb: true, codigo: true },
      nivelPensamentoPadrao: "baixo",
      recomendadoPara: ["rapido", "pesquisa"]
    },
    {
      id: "gpt-5-mini:free",
      nome: "GPT-5 Mini",
      contexto: "400K",
      contextoTokens: 400000,
      tipo: "chat",
      categoria: "gpt",
      capacidades: { visao: false, pensamentoProfundo: true, pesquisaWeb: true, codigo: true },
      nivelPensamentoPadrao: "baixo",
      recomendadoPara: ["rapido", "geral"]
    },
    {
      id: "gpt-4o:free",
      nome: "GPT-4o",
      contexto: "128K",
      contextoTokens: 128000,
      tipo: "chat",
      categoria: "gpt",
      capacidades: { visao: true, pensamentoProfundo: false, pesquisaWeb: true, codigo: true },
      nivelPensamentoPadrao: "desligado",
      recomendadoPara: ["geral", "visao"]
    },
    {
      id: "gpt-oss-120b:free",
      nome: "GPT-OSS 120B",
      contexto: "131K",
      contextoTokens: 131000,
      tipo: "chat",
      categoria: "gpt",
      capacidades: { visao: false, pensamentoProfundo: true, pesquisaWeb: true, codigo: true },
      nivelPensamentoPadrao: "alto",
      recomendadoPara: ["raciocinio", "codigo"]
    },
    {
      id: "gpt-oss-20b:free",
      nome: "GPT-OSS 20B",
      contexto: "128K",
      contextoTokens: 128000,
      tipo: "chat",
      categoria: "gpt",
      capacidades: { visao: false, pensamentoProfundo: true, pesquisaWeb: true, codigo: false },
      nivelPensamentoPadrao: "medio",
      recomendadoPara: ["rapido", "raciocinio"]
    }
  ],
  deepseek: [
    {
      id: "deepseek-v4.1-flash-1017:free",
      nome: "DeepSeek V4.1 Flash (1017)",
      contexto: "1M",
      contextoTokens: 1000000,
      tipo: "chat",
      categoria: "deepseek",
      capacidades: { visao: false, pensamentoProfundo: true, pesquisaWeb: true, codigo: true },
      nivelPensamentoPadrao: "alto",
      recomendadoPara: ["raciocinio", "codigo", "contexto-longo"]
    },
    {
      id: "deepseek-v4.1-flash:free",
      nome: "DeepSeek V4.1 Flash",
      contexto: "1M",
      contextoTokens: 1000000,
      tipo: "chat",
      categoria: "deepseek",
      capacidades: { visao: false, pensamentoProfundo: true, pesquisaWeb: true, codigo: true },
      nivelPensamentoPadrao: "alto",
      recomendadoPara: ["raciocinio", "codigo", "pesquisa"]
    },
    {
      id: "deepseek-v4-flash:free",
      nome: "DeepSeek V4 Flash",
      contexto: "1M",
      contextoTokens: 1000000,
      tipo: "chat",
      categoria: "deepseek",
      capacidades: { visao: false, pensamentoProfundo: true, pesquisaWeb: true, codigo: true },
      nivelPensamentoPadrao: "medio",
      recomendadoPara: ["raciocinio", "rapido"]
    }
  ],
  visao: [
    {
      id: "nemotron-3.5-super-vl:free",
      nome: "Nemotron 3.5 Super VL",
      contexto: "128K",
      contextoTokens: 128000,
      tipo: "chat",
      categoria: "visao",
      capacidades: { visao: true, pensamentoProfundo: true, pesquisaWeb: true, codigo: false },
      nivelPensamentoPadrao: "medio",
      recomendadoPara: ["visao", "raciocinio"]
    },
    {
      id: "llama-3.2-11b-vision:free",
      nome: "Llama 3.2 Vision",
      contexto: "128K",
      contextoTokens: 128000,
      tipo: "chat",
      categoria: "visao",
      capacidades: { visao: true, pensamentoProfundo: false, pesquisaWeb: true, codigo: false },
      nivelPensamentoPadrao: "desligado",
      recomendadoPara: ["visao"]
    },
    {
      id: "qwen2.5-vl-7b-instruct-awq:free",
      nome: "Qwen2.5 VL",
      contexto: "128K",
      contextoTokens: 128000,
      tipo: "chat",
      categoria: "visao",
      capacidades: { visao: true, pensamentoProfundo: false, pesquisaWeb: true, codigo: false },
      nivelPensamentoPadrao: "desligado",
      recomendadoPara: ["visao", "rapido"]
    }
  ],
  geral: [
    {
      id: "qwen2.5-coder-32b:free",
      nome: "Qwen2.5 Coder",
      contexto: "32K",
      contextoTokens: 32000,
      tipo: "chat",
      categoria: "geral",
      capacidades: { visao: false, pensamentoProfundo: true, pesquisaWeb: true, codigo: true },
      nivelPensamentoPadrao: "medio",
      recomendadoPara: ["codigo"]
    },
    {
      id: "mistral-small:free",
      nome: "Mistral Small",
      contexto: "128K",
      contextoTokens: 128000,
      tipo: "chat",
      categoria: "geral",
      capacidades: { visao: false, pensamentoProfundo: false, pesquisaWeb: true, codigo: true },
      nivelPensamentoPadrao: "desligado",
      recomendadoPara: ["rapido", "geral"]
    },
    {
      id: "gemma-4-12b:free",
      nome: "Gemma 4 12B",
      contexto: "128K",
      contextoTokens: 128000,
      tipo: "chat",
      categoria: "geral",
      capacidades: { visao: true, pensamentoProfundo: true, pesquisaWeb: true, codigo: false },
      nivelPensamentoPadrao: "baixo",
      recomendadoPara: ["rapido", "geral", "visao"]
    }
  ]
};

export const MODELO_PADRAO_UNOROUTER = "gpt-5.4:free";
export const MODELO_PENSAMENTO_PROFUNDO_PADRAO = "gpt-6-luna:free";
export const MODELO_PESQUISA_WEB_PADRAO = "gpt-5.4:free";
export const MODELO_VISAO_PADRAO = "nemotron-3.5-super-vl:free";
export const MODELO_CODIGO_PADRAO = "qwen2.5-coder-32b:free";

export const FILA_FALLBACK_GRATUITOS = [
  "gpt-5.4:free",
  "gpt-6-luna:free",
  "deepseek-v4.1-flash:free",
  "gpt-5.4-mini:free",
  "gpt-oss-120b:free",
  "gemma-4-12b:free"
];

export const MODELOS_IMAGEM_GRATUITOS_UNOROUTER = {
  agnes: [
    { id: "agnes-image-2.5-flash:free", nome: "Agnes 2.5 Flash", provedor: "agnes", descricao: "Rápido · grátis" },
    { id: "agnes-image-2.1-flash:free", nome: "Agnes 2.1 Flash", provedor: "agnes", descricao: "Rápido · grátis" },
    { id: "agnes-image-2.0-flash:free", nome: "Agnes 2.0 Flash", provedor: "agnes", descricao: "Rápido · grátis" }
  ],
  horde: [
    { id: "juggernaut-xl:free", nome: "Juggernaut XL", provedor: "horde", descricao: "Fotorrealista · AI Horde" },
    { id: "dreamshaper:free", nome: "DreamShaper", provedor: "horde", descricao: "Uso geral · AI Horde" },
    { id: "absolutereality:free", nome: "AbsoluteReality", provedor: "horde", descricao: "Fotorrealista · AI Horde" },
    { id: "albedobase-xl-sdxl:free", nome: "AlbedoBase XL", provedor: "horde", descricao: "Uso geral · AI Horde" },
    { id: "anything-v5:free", nome: "Anything V5", provedor: "horde", descricao: "Anime · AI Horde" },
    { id: "icbinp-i-cant-believe-its-not-photography:free", nome: "ICBINP", provedor: "horde", descricao: "Fotografia · AI Horde" }
  ]
};

export const MODELO_IMAGEM_PADRAO_UNOROUTER = "agnes-image-2.5-flash:free";

// ============================================================================
// VALIDAÇÃO ESTRITA DE MODELOS :FREE E CONSULTAS AO CATÁLOGO
// ============================================================================

export function ehModeloGratuito(modeloId) {
  return typeof modeloId === "string" && modeloId.trim().toLowerCase().endsWith(SUFIXO_GRATUITO);
}

export function listarModelosChatGratuitos(filtros = {}) {
  const todos = Object.values(MODELOS_GRATUITOS_UNOROUTER)
    .flat()
    .filter((modelo) => modelo.tipo === "chat" && ehModeloGratuito(modelo.id));

  return todos.filter((modelo) => {
    if (filtros.categoria && modelo.categoria !== filtros.categoria) return false;
    if (filtros.visao && !modelo.capacidades?.visao) return false;
    if (filtros.pensamentoProfundo && !modelo.capacidades?.pensamentoProfundo) return false;
    if (filtros.pesquisaWeb && !modelo.capacidades?.pesquisaWeb) return false;
    if (filtros.codigo && !modelo.capacidades?.codigo) return false;
    if (filtros.contextoMinimo && (modelo.contextoTokens || 0) < filtros.contextoMinimo) return false;
    return true;
  });
}

export function listarModelosImagemGratuitos(provedor = null) {
  const lista = provedor
    ? MODELOS_IMAGEM_GRATUITOS_UNOROUTER[provedor] || []
    : Object.values(MODELOS_IMAGEM_GRATUITOS_UNOROUTER).flat();
  return lista.filter((modelo) => ehModeloGratuito(modelo.id));
}

export function listarModelosPensamentoProfundo() {
  return listarModelosChatGratuitos({ pensamentoProfundo: true });
}

export function listarModelosPesquisaWeb() {
  return listarModelosChatGratuitos({ pesquisaWeb: true });
}

export function listarModelosVisao() {
  return listarModelosChatGratuitos({ visao: true });
}

export function buscarModeloGratuitoPorId(modeloId) {
  if (!ehModeloGratuito(modeloId)) return null;
  const chat = listarModelosChatGratuitos().find((m) => m.id === modeloId);
  if (chat) return chat;
  return listarModelosImagemGratuitos().find((m) => m.id === modeloId) || null;
}

export function garantirModeloChatGratuito(modeloId, fallback = MODELO_PADRAO_UNOROUTER) {
  const catalogado = listarModelosChatGratuitos().find((m) => m.id === modeloId);
  if (catalogado) return catalogado.id;
  if (ehModeloGratuito(modeloId)) return modeloId.trim();
  return fallback;
}

export function garantirModeloImagemGratuito(modeloId, fallback = MODELO_IMAGEM_PADRAO_UNOROUTER) {
  const catalogado = listarModelosImagemGratuitos().find((m) => m.id === modeloId);
  if (catalogado) return catalogado.id;
  if (ehModeloGratuito(modeloId)) return modeloId.trim();
  return fallback;
}

export function selecionarMelhorModeloGratuito({
  pensamentoProfundo = false,
  pesquisaWeb = false,
  visao = false,
  codigo = false
} = {}) {
  if (visao) return MODELO_VISAO_PADRAO;
  if (codigo && !pensamentoProfundo) return MODELO_CODIGO_PADRAO;
  if (pensamentoProfundo) return MODELO_PENSAMENTO_PROFUNDO_PADRAO;
  if (pesquisaWeb) return MODELO_PESQUISA_WEB_PADRAO;
  return MODELO_PADRAO_UNOROUTER;
}

// ============================================================================
// PESQUISA NA WEB E PENSAMENTO PROFUNDO
// ============================================================================

export function normalizarConfigPesquisaWeb(pesquisaWeb) {
  if (!pesquisaWeb) {
    return { ...CONFIG_PESQUISA_WEB_PADRAO, ativo: false };
  }
  if (pesquisaWeb === true) {
    return { ...CONFIG_PESQUISA_WEB_PADRAO, ativo: true };
  }
  return {
    ...CONFIG_PESQUISA_WEB_PADRAO,
    ...pesquisaWeb,
    ativo: pesquisaWeb.ativo !== false
  };
}

export function normalizarConfigPensamentoProfundo(pensamentoProfundo, modeloInfo = null) {
  if (!pensamentoProfundo || pensamentoProfundo === "desligado") {
    return {
      ativo: false,
      ...NIVEIS_PENSAMENTO_PROFUNDO.desligado,
      incluirPensamentoNaResposta: false
    };
  }

  let nivelKey = "alto";
  let incluirPensamentoNaResposta = true;
  let orcamentoCustom = null;

  if (typeof pensamentoProfundo === "string" && NIVEIS_PENSAMENTO_PROFUNDO[pensamentoProfundo]) {
    nivelKey = pensamentoProfundo;
  } else if (typeof pensamentoProfundo === "object") {
    if (pensamentoProfundo.ativo === false) {
      return {
        ativo: false,
        ...NIVEIS_PENSAMENTO_PROFUNDO.desligado,
        incluirPensamentoNaResposta: false
      };
    }
    nivelKey =
      (pensamentoProfundo.nivel && NIVEIS_PENSAMENTO_PROFUNDO[pensamentoProfundo.nivel]
        ? pensamentoProfundo.nivel
        : modeloInfo?.nivelPensamentoPadrao) || "alto";
    incluirPensamentoNaResposta = pensamentoProfundo.incluirPensamentoNaResposta !== false;
    orcamentoCustom = pensamentoProfundo.orcamentoTokens || null;
  } else if (modeloInfo?.nivelPensamentoPadrao && modeloInfo.nivelPensamentoPadrao !== "desligado") {
    nivelKey = modeloInfo.nivelPensamentoPadrao;
  }

  const base = NIVEIS_PENSAMENTO_PROFUNDO[nivelKey] || NIVEIS_PENSAMENTO_PROFUNDO.alto;
  return {
    ativo: base.id !== "desligado",
    ...base,
    orcamentoTokens: orcamentoCustom || base.orcamentoTokens,
    incluirPensamentoNaResposta
  };
}

export function extrairPensamentoEResposta(textoBruto = "", pensamentoExterno = "") {
  const texto = String(textoBruto || "");
  const blocosPensamento = [];

  if (pensamentoExterno) {
    blocosPensamento.push(String(pensamentoExterno).trim());
  }

  const regexBlocoFechado = /<(think|thought|raciocinio)>([\s\S]*?)<\/\1>/gi;
  let respostaLimpa = texto.replace(regexBlocoFechado, (_, __, conteudo) => {
    const limpo = conteudo.trim();
    if (limpo) blocosPensamento.push(limpo);
    return "";
  });

  // Trata tag aberta durante streaming em tempo real
  const matchAberto = respostaLimpa.match(/<(think|thought|raciocinio)>([\s\S]*)$/i);
  let emPensamento = false;
  if (matchAberto) {
    emPensamento = true;
    const parcial = matchAberto[2].trim();
    if (parcial) blocosPensamento.push(parcial);
    respostaLimpa = respostaLimpa.slice(0, matchAberto.index);
  }

  return {
    pensamento: blocosPensamento.join("\n\n").trim(),
    respostaFinal: respostaLimpa.trim(),
    emPensamento
  };
}

export async function pesquisarNaWebUnoRouter(consulta, opcoes = {}) {
  const config = normalizarConfigPesquisaWeb(opcoes);
  const resposta = await fetch(config.endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      query: consulta,
      maxResults: config.maxResultados,
      depth: config.profundidade,
      recency: config.recencia,
      language: config.idioma
    }),
    signal: opcoes.signal
  });

  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    const erro = new Error(dados.erro || `Falha na pesquisa web (HTTP ${resposta.status}).`);
    erro.codigo = dados.codigo || "ERRO_PESQUISA_WEB";
    throw erro;
  }

  const resultados = Array.isArray(dados.resultados)
    ? dados.resultados
    : Array.isArray(dados.results)
      ? dados.results
      : [];

  return {
    consulta,
    resultados: resultados.map((item) => ({
      titulo: item.titulo || item.title || "Sem título",
      url: item.url || item.link || "",
      trecho: item.trecho || item.snippet || item.content || "",
      data: item.data || item.publishedDate || ""
    }))
  };
}

export function formatarContextoPesquisaWeb(resultados = []) {
  if (!Array.isArray(resultados) || resultados.length === 0) return "";
  const linhas = resultados.map((item, idx) => {
    const data = item.data ? ` (${item.data})` : "";
    return `[${idx + 1}] ${item.titulo}${data}\nURL: ${item.url}\nResumo: ${item.trecho}`;
  });
  return [
    "CONTEXTO DE PESQUISA NA WEB ATUALIZADO:",
    linhas.join("\n\n"),
    "Use os dados acima para responder com precisão e cite as fontes relevantes ao final."
  ].join("\n\n");
}

function montarInstrucoesSistemaExtras(configWeb, configPensamento, sistemaAtual = "") {
  const blocos = [];
  if (sistemaAtual) blocos.push(sistemaAtual.trim());

  if (configPensamento.ativo) {
    blocos.push(
      `Modo Pensamento Profundo (${configPensamento.label}): analise o problema passo a passo, verifique premissas e inconsistências antes de concluir. Se estruturar seu raciocínio no texto, envolva-o em <think>...</think> e apresente a resposta final clara fora das tags.`
    );
  }

  if (configWeb.ativo && configWeb.incluirFontes) {
    blocos.push(
      "Modo Pesquisa na Web ativo: priorize informações verificáveis e atualizadas, indicando claramente as fontes/links utilizados."
    );
  }

  return blocos.join("\n\n");
}

async function prepararRequisicaoChat(prompt, modelo, opcoes = {}) {
  const configWeb = normalizarConfigPesquisaWeb(opcoes.pesquisaWeb ?? opcoes.webSearch);
  const configPensamento = normalizarConfigPensamentoProfundo(
    opcoes.pensamentoProfundo ?? opcoes.deepThinking ?? opcoes.reasoning
  );

  // Escolhe automaticamente um modelo :free compatível se nenhum for passado
  const modoAuto = String(modelo || "").toLowerCase() === "auto";
  const perguntaExigeRaciocinio =
    modoAuto &&
    (String(prompt || "").length > 260 ||
      /\b(c[oó]digo|arquitetura|debug|analis[ae]|compare|gr[aá]fico|equa[cç][aã]o|estrat[eé]gia|relat[oó]rio|sql|api|refator|imagem|gerar|t[aá]tica)\b/i.test(
        String(prompt || "")
      ));

  let modeloResolvido = modelo && !modoAuto
    ? garantirModeloChatGratuito(modelo)
    : selecionarMelhorModeloGratuito({
        pensamentoProfundo: modoAuto ? perguntaExigeRaciocinio : configPensamento.ativo,
        pesquisaWeb: configWeb.ativo,
        visao: Boolean(opcoes.imagens?.length || opcoes.visao),
        codigo: Boolean(opcoes.codigo)
      });

  let modeloInfo = buscarModeloGratuitoPorId(modeloResolvido);

  // Se o usuário pediu pensamento profundo mas o modelo escolhido não suporta,
  // redireciona automaticamente para um modelo :free compatível (se autoAjustarModelo !== false)
  if (
    configPensamento.ativo &&
    modeloInfo &&
    !modeloInfo.capacidades?.pensamentoProfundo &&
    opcoes.autoAjustarModelo !== false
  ) {
    modeloResolvido = MODELO_PENSAMENTO_PROFUNDO_PADRAO;
    modeloInfo = buscarModeloGratuitoPorId(modeloResolvido);
  }

  const configPensamentoFinal = normalizarConfigPensamentoProfundo(
    opcoes.pensamentoProfundo ?? opcoes.deepThinking ?? opcoes.reasoning,
    modeloInfo
  );

  let promptFinal = prompt;
  let fontesPesquisa = [];

  if (configWeb.ativo && configWeb.usarEndpointLocal) {
    try {
      const busca = await pesquisarNaWebUnoRouter(prompt, {
        ...configWeb,
        signal: opcoes.signal
      });
      fontesPesquisa = busca.resultados;
      if (fontesPesquisa.length > 0) {
        promptFinal = `${formatarContextoPesquisaWeb(fontesPesquisa)}\n\nPERGUNTA DO USUÁRIO:\n${prompt}`;
      }
    } catch (erroBusca) {
      if (opcoes.exigirPesquisaLocal) throw erroBusca;
    }
  }

  const plugins = Array.isArray(opcoes.plugins) ? [...opcoes.plugins] : [];
  if (configWeb.ativo && !configWeb.usarEndpointLocal) {
    plugins.push({
      id: "web",
      max_results: configWeb.maxResultados
    });
  }

  const opcoesServidor = {
    ...opcoes,
    somenteGratuito: true,
    sistema: montarInstrucoesSistemaExtras(configWeb, configPensamentoFinal, opcoes.sistema || opcoes.systemPrompt),
    pesquisaWeb: configWeb.ativo,
    web_search: configWeb.ativo,
    web_search_options: configWeb.ativo
      ? {
          search_context_size: configWeb.profundidade === "completa" ? "high" : "medium",
          max_results: configWeb.maxResultados,
          recency: configWeb.recencia,
          language: configWeb.idioma
        }
      : undefined,
    pensamentoProfundo: configPensamentoFinal.ativo,
    reasoning: configPensamentoFinal.ativo
      ? {
          enabled: true,
          effort: configPensamentoFinal.effort,
          max_tokens: configPensamentoFinal.orcamentoTokens,
          exclude: !configPensamentoFinal.incluirPensamentoNaResposta
        }
      : { enabled: false },
    plugins: plugins.length > 0 ? plugins : undefined
  };

  return {
    promptFinal,
    modeloResolvido,
    opcoesServidor,
    configWeb,
    configPensamento: configPensamentoFinal,
    fontesPesquisa
  };
}

// ============================================================================
// CHAT (NORMAL, STREAMING, FALLBACK E ATALHOS)
// ============================================================================

export async function enviarChatUnoRouter(prompt, modelo, historico = [], opcoes = {}) {
  const {
    promptFinal,
    modeloResolvido,
    opcoesServidor,
    fontesPesquisa
  } = await prepararRequisicaoChat(prompt, modelo, opcoes);

  const resultado = await enviarChatServidorStream(promptFinal, modeloResolvido, historico, null, {
    ...opcoesServidor,
    stream: false
  });

  const extraido = extrairPensamentoEResposta(
    resultado.texto,
    resultado.pensamento || resultado.reasoning || ""
  );

  return {
    texto: extraido.respostaFinal || resultado.texto,
    textoBruto: resultado.texto,
    pensamento: extraido.pensamento,
    fontes: resultado.fontes || resultado.citations || fontesPesquisa,
    modeloUtilizado: resultado.modelo || modeloResolvido,
    usoTokens: resultado.tokens
  };
}

export async function enviarChatUnoRouterStream(prompt, modelo, historico = [], onChunk, opcoes = {}) {
  const {
    promptFinal,
    modeloResolvido,
    opcoesServidor,
    fontesPesquisa
  } = await prepararRequisicaoChat(prompt, modelo, opcoes);

  if (fontesPesquisa.length > 0 && typeof opcoes.onFontes === "function") {
    opcoes.onFontes(fontesPesquisa);
  }

  let acumuladoBruto = "";
  let ultimoPensamento = "";
  let ultimaResposta = "";

  const interceptarChunk = (chunk, textoCompleto = "", metadados = null) => {
    // Suporta servidores que enviam string pura ou objeto { texto, pensamento, fontes }
    if (chunk && typeof chunk === "object") {
      if (chunk.fontes && typeof opcoes.onFontes === "function") {
        opcoes.onFontes(chunk.fontes);
      }
      if (chunk.pensamento && typeof opcoes.onPensamento === "function") {
        opcoes.onPensamento(chunk.pensamento);
      }
      if (chunk.texto && typeof onChunk === "function") {
        onChunk(chunk.texto, chunk.texto, metadados || chunk);
      }
      return;
    }

    const trecho = String(chunk || "");
    if (typeof textoCompleto === "string" && textoCompleto.length >= acumuladoBruto.length) {
      acumuladoBruto = textoCompleto;
    } else {
      acumuladoBruto += trecho;
    }

    const { pensamento, respostaFinal } = extrairPensamentoEResposta(acumuladoBruto);

    if (pensamento.length > ultimoPensamento.length) {
      const deltaPensamento = pensamento.slice(ultimoPensamento.length);
      ultimoPensamento = pensamento;
      if (typeof opcoes.onPensamento === "function") {
        opcoes.onPensamento(deltaPensamento);
      }
    }

    if (respostaFinal.length > ultimaResposta.length) {
      const deltaResposta = respostaFinal.slice(ultimaResposta.length);
      ultimaResposta = respostaFinal;
      if (typeof onChunk === "function") {
        onChunk(deltaResposta, respostaFinal, metadados);
      }
    } else if (
      typeof onChunk === "function" &&
      metadados &&
      (Array.isArray(metadados.fontes) || Array.isArray(metadados.buscasWeb))
    ) {
      onChunk("", respostaFinal, metadados);
    }
  };

  const resultado = await enviarChatServidorStream(
    promptFinal,
    modeloResolvido,
    historico,
    interceptarChunk,
    {
      ...opcoesServidor,
      stream: true
    }
  );

  const extraido = extrairPensamentoEResposta(
    resultado?.texto || acumuladoBruto,
    resultado?.pensamento || resultado?.reasoning || ultimoPensamento
  );

  const fontesFinais = resultado?.fontes || resultado?.citations || fontesPesquisa;
  if (fontesFinais.length > 0 && typeof opcoes.onFontes === "function") {
    opcoes.onFontes(fontesFinais);
  }

  return {
    ...resultado,
    texto: extraido.respostaFinal || resultado?.texto || ultimaResposta,
    pensamento: extraido.pensamento,
    fontes: fontesFinais,
    modelo: resultado?.modelo || modeloResolvido
  };
}

export async function enviarChatComFallbackGratuito(prompt, modelo, historico = [], onChunk = null, opcoes = {}) {
  const modeloInicial = garantirModeloChatGratuito(modelo || MODELO_PADRAO_UNOROUTER);
  const fila = [
    modeloInicial,
    ...FILA_FALLBACK_GRATUITOS.filter((id) => id !== modeloInicial && ehModeloGratuito(id))
  ];

  let ultimoErro = null;
  for (const candidato of fila) {
    try {
      if (typeof onChunk === "function") {
        return await enviarChatUnoRouterStream(prompt, candidato, historico, onChunk, opcoes);
      }
      return await enviarChatUnoRouter(prompt, candidato, historico, opcoes);
    } catch (erro) {
      if (erro?.name === "AbortError") throw erro;
      ultimoErro = erro;
      if (typeof opcoes.onFallback === "function") {
        opcoes.onFallback({ modeloFalhou: candidato, erro });
      }
    }
  }

  throw ultimoErro || new Error("Nenhum modelo :free disponível respondeu no momento.");
}

// Atalhos prontos para UI
export function enviarChatPesquisaWeb(prompt, modelo = MODELO_PESQUISA_WEB_PADRAO, historico = [], onChunk = null, opcoes = {}) {
  const opcoesWeb = {
    ...opcoes,
    pesquisaWeb: {
      ...CONFIG_PESQUISA_WEB_PADRAO,
      ...(typeof opcoes.pesquisaWeb === "object" ? opcoes.pesquisaWeb : {}),
      ativo: true
    }
  };
  return typeof onChunk === "function"
    ? enviarChatUnoRouterStream(prompt, modelo, historico, onChunk, opcoesWeb)
    : enviarChatUnoRouter(prompt, modelo, historico, opcoesWeb);
}

export function enviarChatPensamentoProfundo(prompt, modelo = MODELO_PENSAMENTO_PROFUNDO_PADRAO, historico = [], onChunk = null, opcoes = {}) {
  const opcoesPensamento = {
    ...opcoes,
    pensamentoProfundo: opcoes.pensamentoProfundo || { ativo: true, nivel: "alto" }
  };
  return typeof onChunk === "function"
    ? enviarChatUnoRouterStream(prompt, modelo, historico, onChunk, opcoesPensamento)
    : enviarChatUnoRouter(prompt, modelo, historico, opcoesPensamento);
}

// ============================================================================
// GERAÇÃO DE IMAGEM (SOMENTE :FREE)
// ============================================================================

export async function gerarImagemUnoRouter(prompt, modelo = MODELO_IMAGEM_PADRAO_UNOROUTER, opcoes = {}) {
  const modeloGratuito = garantirModeloImagemGratuito(modelo);
  const resposta = await fetch("/api/imagem", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt,
      model: modeloGratuito,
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
  return {
    ...dados,
    modeloUtilizado: modeloGratuito
  };
}