// =========================================================================
// Gemini Live — voz em tempo real no navegador
// Token efêmero obtido do servidor (/api/gemini/live-token); a chave nunca
// chega ao cliente. Áudio: entrada PCM16 16 kHz, saída PCM16 24 kHz.
// =========================================================================

const URL_WEBSOCKET =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";

const TAXA_ENTRADA = 16000;
const TAXA_SAIDA = 24000;
const AMOSTRAS_POR_BLOCO = 1600; // 100 ms a 16 kHz
const TEMPO_LIMITE_SETUP_MS = 12000;

const CODIGO_CAPTURA = `
class CapturaWillian extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / ${TAXA_ENTRADA};
    this.posicao = 0;
    this.soma = 0;
    this.contagem = 0;
    this.bloco = new Float32Array(${AMOSTRAS_POR_BLOCO});
    this.indice = 0;
    this.energia = 0;
    this.amostrasBloco = 0;
  }
  process(inputs) {
    const canal = inputs[0] && inputs[0][0];
    if (!canal) return true;
    for (let i = 0; i < canal.length; i++) {
      const amostra = canal[i];
      this.soma += amostra;
      this.energia += amostra * amostra;
      this.amostrasBloco += 1;
      this.contagem += 1;
      this.posicao += 1;
      if (this.posicao >= this.ratio) {
        this.posicao -= this.ratio;
        this.bloco[this.indice++] = this.soma / this.contagem;
        this.soma = 0;
        this.contagem = 0;
        if (this.indice >= this.bloco.length) {
          const copia = this.bloco.slice(0);
          const nivel = Math.sqrt(this.energia / Math.max(1, this.amostrasBloco));
          this.port.postMessage({ audio: copia, nivel }, [copia.buffer]);
          this.indice = 0;
          this.energia = 0;
          this.amostrasBloco = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("captura-willian", CapturaWillian);
`;

export function vozDisponivelNoNavegador() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  return Boolean(
    AudioCtx &&
      navigator.mediaDevices?.getUserMedia &&
      typeof AudioWorkletNode !== "undefined" &&
      typeof WebSocket !== "undefined"
  );
}

async function solicitarSessaoServidor({ modo = "", contexto = null } = {}) {
  const corpo = {};
  if (modo) corpo.modo = modo;
  if (contexto) corpo.contexto = contexto;
  const resposta = await fetch("/api/gemini/live-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo)
  });
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    throw new Error(dados.erro || `Não foi possível iniciar a voz (HTTP ${resposta.status}).`);
  }
  if (!dados.token) {
    throw new Error("O servidor não devolveu um token válido para a voz.");
  }
  return dados;
}

function floatParaBase64Pcm16(amostras) {
  const pcm = new Int16Array(amostras.length);
  for (let i = 0; i < amostras.length; i++) {
    const s = Math.max(-1, Math.min(1, amostras[i]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binario = "";
  const passo = 0x8000;
  for (let i = 0; i < bytes.length; i += passo) {
    binario += String.fromCharCode.apply(null, bytes.subarray(i, i + passo));
  }
  return btoa(binario);
}

function base64ParaFloat32Pcm16(base64) {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  const pcm = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
  const amostras = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) amostras[i] = pcm[i] / 0x8000;
  return amostras;
}

/**
 * Inicia uma conversa por voz com o Gemini Live.
 * Resolve quando o WebSocket abriu e o microfone está pronto.
 * A confirmação de setup chega pelo callback onStatus("conectado").
 *
 * @param {{
 *   modo?: "" | "violao",
 *   contexto?: { titulo?: string, artista?: string, acordes?: string[] },
 *   onStatus?: (estado: string, detalhe?: string, sessao?: object) => void,
 *   onTranscricao?: (evento: { tipo: "usuario" | "willian", texto: string }) => void,
 *   onEncerrar?: (motivo: string) => void,
 *   onNivel?: (nivel: number) => void,
 *   onFalante?: (falante: "usuario" | "willian") => void
 * }} opcoes
 */
export async function iniciarVozAoVivo({
  modo = "",
  contexto = null,
  onStatus = () => {},
  onTranscricao = () => {},
  onEncerrar = () => {},
  onNivel = () => {},
  onFalante = () => {}
} = {}) {
  if (!vozDisponivelNoNavegador()) {
    throw new Error("Seu navegador não suporta áudio em tempo real (AudioWorklet/WebSocket).");
  }

  onStatus("solicitando-microfone");
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
  } catch {
    throw new Error("Permissão de microfone negada. Autorize o acesso ao microfone e tente novamente.");
  }

  let sessao;
  try {
    onStatus("solicitando-token");
    sessao = await solicitarSessaoServidor({ modo, contexto });
  } catch (erro) {
    stream.getTracks().forEach((t) => t.stop());
    throw erro;
  }

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const contextoEntrada = new AudioCtx();
  const contextoSaida = new AudioCtx({ sampleRate: TAXA_SAIDA });

  let finalizado = false;
  let muteado = false;
  let conectado = false;
  let falanteAtual = "";
  let proximoInicio = 0;
  let timeoutSetup = null;
  const fontesAtivas = new Set();
  let ws;

  const anunciarFalante = (falante) => {
    if (falanteAtual === falante) return;
    falanteAtual = falante;
    onFalante(falante);
  };

  const limpar = () => {
    if (finalizado) return;
    finalizado = true;
    clearTimeout(timeoutSetup);
    try {
      stream.getTracks().forEach((t) => t.stop());
    } catch {}
    try {
      if (ws && ws.readyState <= 1) ws.close();
    } catch {}
    for (const fonte of fontesAtivas) {
      try {
        fonte.stop();
      } catch {}
    }
    fontesAtivas.clear();
    contextoEntrada.close().catch(() => {});
    contextoSaida.close().catch(() => {});
  };

  const encerrar = (motivo = "encerrado") => {
    const jaFinalizado = finalizado;
    limpar();
    if (!jaFinalizado) onEncerrar(motivo);
  };

  const pararReproducao = () => {
    for (const fonte of fontesAtivas) {
      try {
        fonte.stop();
      } catch {}
    }
    fontesAtivas.clear();
    proximoInicio = contextoSaida.currentTime;
  };

  const tocarPcm = (base64) => {
    if (!base64) return;
    const amostras = base64ParaFloat32Pcm16(base64);
    if (!amostras.length) return;
    const buffer = contextoSaida.createBuffer(1, amostras.length, TAXA_SAIDA);
    buffer.getChannelData(0).set(amostras);
    const fonte = contextoSaida.createBufferSource();
    fonte.buffer = buffer;
    fonte.connect(contextoSaida.destination);

    const inicio = Math.max(contextoSaida.currentTime + 0.06, proximoInicio);
    proximoInicio = inicio + buffer.duration;
    fontesAtivas.add(fonte);
    fonte.onended = () => fontesAtivas.delete(fonte);
    fonte.start(inicio);
  };

  // --- Captura de microfone ---
  const urlWorklet = URL.createObjectURL(new Blob([CODIGO_CAPTURA], { type: "application/javascript" }));
  try {
    await contextoEntrada.audioWorklet.addModule(urlWorklet);
  } finally {
    URL.revokeObjectURL(urlWorklet);
  }

  const fonteMicrofone = contextoEntrada.createMediaStreamSource(stream);
  const captura = new AudioWorkletNode(contextoEntrada, "captura-willian");
  const silenciador = contextoEntrada.createGain();
  silenciador.gain.value = 0;
  fonteMicrofone.connect(captura);
  captura.connect(silenciador);
  silenciador.connect(contextoEntrada.destination);

  const enviarAudio = (amostras) => {
    if (muteado || !conectado || ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        realtimeInput: {
          audio: { mimeType: "audio/pcm;rate=16000", data: floatParaBase64Pcm16(amostras) }
        }
      })
    );
  };
  captura.port.onmessage = (evento) => {
    const dados = evento.data;
    if (dados && dados.audio) {
      onNivel(dados.nivel || 0);
      enviarAudio(dados.audio);
    } else if (dados instanceof Float32Array) {
      enviarAudio(dados);
    }
  };

  await contextoEntrada.resume();
  await contextoSaida.resume();

  // --- WebSocket ---
  ws = new WebSocket(`${URL_WEBSOCKET}?access_token=${encodeURIComponent(sessao.token)}`);

  ws.onopen = () => {
    try {
      ws.send(JSON.stringify({ setup: { model: `models/${sessao.model}` } }));
    } catch (erro) {
      onStatus("erro", erro.message);
      encerrar("falha-setup");
      return;
    }
    onStatus("abrindo-sessao");
    timeoutSetup = setTimeout(() => {
      if (!conectado) {
        onStatus("erro", "A sessão de voz demorou para responder. Tente novamente.");
        encerrar("timeout-setup");
      }
    }, TEMPO_LIMITE_SETUP_MS);
  };

  ws.onmessage = async (evento) => {
    let bruto = evento.data;
    if (bruto instanceof Blob) bruto = await bruto.text();
    let mensagem;
    try {
      mensagem = JSON.parse(bruto);
    } catch {
      return;
    }

    if (mensagem.setupComplete) {
      conectado = true;
      clearTimeout(timeoutSetup);
      onStatus("conectado", undefined, {
        model: sessao.model,
        displayName: sessao.displayName || sessao.model,
        voice: sessao.voice || ""
      });
      return;
    }

    if (mensagem.error) {
      onStatus("erro", mensagem.error.message || "Erro na sessão de voz.");
      return;
    }

    const conteudo = mensagem.serverContent;
    if (!conteudo) return;

    if (conteudo.interrupted) {
      pararReproducao();
      anunciarFalante("usuario");
    }

    const partes = conteudo.modelTurn?.parts || [];
    let recebeuAudio = false;
    for (const parte of partes) {
      const dados = parte.inlineData?.data;
      if (dados) {
        recebeuAudio = true;
        tocarPcm(dados);
      }
    }
    if (recebeuAudio) anunciarFalante("willian");

    const transcricaoEntrada = conteudo.inputTranscription?.text;
    if (transcricaoEntrada) {
      onTranscricao({ tipo: "usuario", texto: transcricaoEntrada });
      anunciarFalante("usuario");
    }

    const transcricaoSaida = conteudo.outputTranscription?.text;
    if (transcricaoSaida) onTranscricao({ tipo: "willian", texto: transcricaoSaida });

    if (conteudo.turnComplete) {
      anunciarFalante("usuario");
    }
  };

  ws.onerror = () => {
    if (!finalizado) onStatus("erro", "Falha na conexão de voz com o Gemini.");
  };

  ws.onclose = (evento) => {
    clearTimeout(timeoutSetup);
    if (finalizado) return;
    const motivo = evento.reason || "";
    if (evento.code !== 1000) {
      onStatus(
        "erro",
        motivo || `A sessão de voz foi encerrada (código ${evento.code || "desconhecido"}).`
      );
    }
    encerrar("fechado");
  };

  const enviarTexto = (texto) => {
    const limpo = String(texto || "").trim();
    if (!limpo) return false;
    if (!conectado || !ws || ws.readyState !== WebSocket.OPEN) {
      throw new Error("A conversa de voz ainda não está pronta para receber texto.");
    }
    ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text: limpo }] }],
          turnComplete: true
        }
      })
    );
    anunciarFalante("usuario");
    return true;
  };

  return {
    encerrar,
    estaMudo: () => muteado,
    estaConectado: () => conectado,
    definirMudo(valor) {
      muteado = Boolean(valor);
      return muteado;
    },
    enviarTexto,
    modelo: sessao.model,
    modeloNome: sessao.displayName || sessao.model,
    voz: sessao.voice || ""
  };
}
