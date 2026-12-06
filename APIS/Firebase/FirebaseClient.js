import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  signOut,
  updateProfile
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  query,
  orderBy,
  serverTimestamp,
  doc,
  setDoc,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const env = (typeof import.meta !== "undefined" && import.meta.env) || {};

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID
};

function validarAmbiente() {
  const obrigatorias = [
    "VITE_FIREBASE_API_KEY",
    "VITE_FIREBASE_AUTH_DOMAIN",
    "VITE_FIREBASE_PROJECT_ID"
  ];
  const ausentes = obrigatorias.filter((chave) => !env[chave]);
  if (ausentes.length > 0) {
    console.warn(
      `[W3Labs WillIAn • .env] Variáveis Firebase ausentes no ambiente atual: ${ausentes.join(", ")}. Verifique o arquivo .env na raiz.`
    );
  }
}

validarAmbiente();

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: "select_account"
});

export async function autenticarUsuario(usuarioOuEmail, senha) {
  const emailFormatado = usuarioOuEmail.includes("@")
    ? usuarioOuEmail.trim()
    : `${usuarioOuEmail.trim()}@walkertech.local`;

  const credencial = await signInWithEmailAndPassword(auth, emailFormatado, senha);
  return credencial.user;
}

export async function autenticarComGoogle() {
  const credencial = await signInWithPopup(auth, googleProvider);
  const user = credencial.user;

  await setDoc(
    doc(db, "usuarios", user.uid),
    {
      nome: user.displayName || (user.email ? user.email.split("@")[0] : "Usuário Google"),
      email: user.email || "",
      fotoUrl: user.photoURL || "",
      ultimoAcessoEm: serverTimestamp()
    },
    { merge: true }
  );

  return user;
}

export async function cadastrarUsuario(usuarioOuEmail, senha, nomeExibicao = "") {
  const emailFormatado = usuarioOuEmail.includes("@")
    ? usuarioOuEmail.trim()
    : `${usuarioOuEmail.trim()}@walkertech.local`;

  const credencial = await createUserWithEmailAndPassword(auth, emailFormatado, senha);
  const nome = nomeExibicao.trim() || emailFormatado.split("@")[0];

  await updateProfile(credencial.user, { displayName: nome });
  await setDoc(doc(db, "usuarios", credencial.uid), {
    nome,
    email: emailFormatado,
    criadoEm: serverTimestamp()
  });

  return credencial.user;
}

export function observarSessao(callback) {
  return onAuthStateChanged(auth, (user) => {
    callback(user);
  });
}

export async function obterTokenIdUsuario() {
  const usuario = auth.currentUser;
  if (!usuario) throw new Error("Entre na sua conta para acessar o Open Finance.");
  return usuario.getIdToken();
}

export async function sairDaConta() {
  await signOut(auth);
}

export async function salvarMensagemFirestore(uid, conversaId, titulo, papel, texto, anexos = []) {
  if (!uid) return null;
  try {
    const refConversa = doc(db, "usuarios", uid, "conversas", conversaId);
    await setDoc(
      refConversa,
      {
        titulo: titulo.slice(0, 48),
        atualizadoEm: serverTimestamp()
      },
      { merge: true }
    );

    const refMensagens = collection(db, "usuarios", uid, "conversas", conversaId, "mensagens");
    const anexosPersistidos = Array.isArray(anexos)
      ? anexos.slice(0, 5).map((anexo) => ({
          nome: String(anexo.nome || "arquivo"),
          tipo: String(anexo.tipo || ""),
          tamanho: Number(anexo.tamanho || 0),
          kind: anexo.kind === "image" ? "image" : "text",
          ...(anexo.kind === "image" && anexo.dataUrl ? { dataUrl: anexo.dataUrl } : {}),
          ...(anexo.kind === "text" && anexo.conteudo ? { conteudo: anexo.conteudo } : {})
        }))
      : [];
    const refMensagem = await addDoc(refMensagens, {
      papel,
      texto,
      anexos: anexosPersistidos,
      criadoEm: serverTimestamp()
    });
    return refMensagem.id;
  } catch (erro) {
    console.error("Erro ao sincronizar histórico com Firestore:", erro);
    return null;
  }
}

export async function substituirMensagensConversa(uid, conversaId, mensagens = []) {
  if (!uid) return [];
  const refMensagens = collection(db, "usuarios", uid, "conversas", conversaId, "mensagens");
  const snapshot = await getDocs(refMensagens);
  const batch = writeBatch(db);
  snapshot.forEach((item) => batch.delete(item.ref));

  const ids = [];
  for (const mensagem of mensagens.slice(0, 300)) {
    const ref = doc(refMensagens);
    const anexosPersistidos = Array.isArray(mensagem.anexos)
      ? mensagem.anexos.map((anexo) => ({
          nome: String(anexo.nome || "arquivo"),
          tipo: String(anexo.tipo || ""),
          tamanho: Number(anexo.tamanho || 0),
          kind: anexo.kind === "image" ? "image" : "text",
          ...(anexo.kind === "image" && anexo.dataUrl ? { dataUrl: anexo.dataUrl } : {}),
          ...(anexo.kind === "text" && anexo.conteudo ? { conteudo: anexo.conteudo } : {})
        }))
      : [];
    batch.set(ref, {
      papel: mensagem.papel,
      texto: mensagem.texto,
      anexos: anexosPersistidos,
      criadoEm: serverTimestamp()
    });
    ids.push(ref.id);
  }

  await batch.commit();
  return ids;
}

export async function listarConversasUsuario(uid) {
  if (!uid) return [];
  try {
    const q = query(
      collection(db, "usuarios", uid, "conversas"),
      orderBy("atualizadoEm", "desc")
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (erro) {
    console.error("Erro ao carregar conversas do Firestore:", erro);
    return [];
  }
}

export async function carregarMensagensConversa(uid, conversaId) {
  if (!uid || !conversaId) return [];
  try {
    const snapshot = await getDocs(
      query(
        collection(db, "usuarios", uid, "conversas", conversaId, "mensagens"),
        orderBy("criadoEm", "asc")
      )
    );
    return snapshot.docs.map((item) => {
      const dados = item.data();
      return {
        id: item.id,
        role: dados.papel === "model" || dados.papel === "assistant" ? "assistant" : "user",
        text: dados.texto || "",
        attachments: dados.anexos || [],
        createdAt: dados.criadoEm?.toDate?.()?.toISOString?.() || dados.criadoEm || null
      };
    });
  } catch (erro) {
    console.error("Erro ao carregar mensagens do Firestore:", erro);
    return [];
  }
}

async function consumirSseChat(resposta, onChunk, signal) {
  if (!resposta.body) throw new Error("O navegador não recebeu o stream de resposta.");

  const reader = resposta.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let textoCompleto = "";
  let buffer = "";
  let meta = { provedor: "", modelo: "", tokens: null, duracaoMs: 0, fontes: [], buscasWeb: [] };
  let finalizado = false;

  const processarEvento = async (eventoBruto) => {
    const linhas = eventoBruto.split(/\r?\n/);
    const dados = linhas
      .filter((linha) => linha.startsWith("data:"))
      .map((linha) => linha.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!dados) return;
    if (dados === "[DONE]") {
      finalizado = true;
      return;
    }

    const json = JSON.parse(dados);
    if (json.error) {
      const detalhe = typeof json.error === "string" ? { message: json.error } : json.error;
      const erro = new Error(detalhe.message || "Falha na geração da resposta.");
      erro.code = detalhe.code || "";
      erro.status = Number(detalhe.status || json.status || 0);
      erro.consentUrl = detalhe.consentUrl || json.consentUrl || "";
      throw erro;
    }
    if (json.provedor) meta.provedor = json.provedor;
    if (json.modelo) meta.modelo = json.modelo;
    if (json.usage) meta.tokens = json.usage;
    if (json.duracaoMs) meta.duracaoMs = Number(json.duracaoMs);
    if (Array.isArray(json.fontes)) meta.fontes = json.fontes;
    if (Array.isArray(json.buscasWeb)) meta.buscasWeb = json.buscasWeb;

    if (typeof json.texto === "string" && json.done) {
      textoCompleto = json.texto || textoCompleto;
    } else if (json.delta) {
      textoCompleto += json.delta;
    }

    if ((json.delta || json.done || json.fase === "fontes_prontas") && typeof onChunk === "function") {
      await onChunk(json.delta || "", textoCompleto, meta);
    }
  };

  while (!finalizado) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    buffer = buffer.replace(/\r\n/g, "\n");
    const eventos = buffer.split("\n\n");
    buffer = eventos.pop() || "";
    for (const evento of eventos) {
      await processarEvento(evento);
    }
    if (done) {
      if (buffer.trim()) await processarEvento(buffer);
      break;
    }
  }

  if (signal?.aborted) {
    throw new DOMException("Geração interrompida.", "AbortError");
  }

  return { texto: textoCompleto, ...meta };
}

export async function enviarChatServidorStream(
  prompt,
  modeloSelecionado = "gpt-5.4:free",
  historico = [],
  onChunk = null,
  opcoes = {}
) {
  const usarStream = opcoes.stream !== false;
  const payload = {
    prompt,
    model: modeloSelecionado,
    history: historico,
    attachments: opcoes.attachments || [],
    systemInstruction: opcoes.systemInstruction || "",
    reasoningLevel: opcoes.reasoningLevel || "Alto",
    temperature: opcoes.temperature,
    maxTokens: opcoes.maxTokens,
    webSearch: Boolean(opcoes.webSearch),
    shopping: opcoes.shopping || null,
    stream: usarStream
  };

  const resposta = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opcoes.signal,
    body: JSON.stringify(payload)
  });

  const contentType = resposta.headers.get("content-type") || "";

  if (!resposta.ok) {
    const detalhe = await resposta.json().catch(() => ({}));
    const erro = new Error(detalhe?.erro || `Falha na requisição (HTTP ${resposta.status})`);
    erro.code = detalhe?.code || "";
    erro.status = Number(detalhe?.status || resposta.status);
    erro.consentUrl = detalhe?.consentUrl || "";
    throw erro;
  }

  let dadosJson = null;

  if (contentType.includes("text/event-stream") && resposta.body) {
    const resultado = await consumirSseChat(resposta, onChunk, opcoes.signal);
    return {
      texto: resultado.texto || "Sem resposta textual retornada pelo modelo.",
      provedor: resultado.provedor || "UnoRouter",
      modelo: resultado.modelo || modeloSelecionado,
      tokens: resultado.tokens,
      duracaoMs: resultado.duracaoMs,
      fontes: resultado.fontes || [],
      buscasWeb: resultado.buscasWeb || []
    };
  }

  const dados = dadosJson || await resposta.json();
  const texto = dados?.resposta || "Sem resposta textual retornada pelo modelo.";
  if (typeof onChunk === "function") {
    await onChunk(texto, texto, { provedor: dados?.provedor, modelo: dados?.modelo });
  }
  return {
    texto,
    provedor: dados?.provedor || "UnoRouter",
    modelo: dados?.modelo || modeloSelecionado,
    tokens: dados?.usage,
    duracaoMs: dados?.duracaoMs,
    fontes: Array.isArray(dados?.fontes) ? dados.fontes : [],
    buscasWeb: Array.isArray(dados?.buscasWeb) ? dados.buscasWeb : []
  };
}

export { auth, db };
