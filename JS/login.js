// =========================================================================
// WillIAn — Tela de Login
// Firebase Auth (Google + e-mail) · Frases filosóficas · Tema claro/escuro
// =========================================================================

let firebase = null;
try {
  firebase = await import("/APIS/Firebase/FirebaseClient.js");
} catch (erro) {
  console.warn("[WillIAn] Firebase indisponível:", erro?.message || erro);
}

const $ = (id) => document.getElementById(id);

const el = {
  serverDot: $("server-dot"),
  serverLabel: $("server-label"),
  btnTema: $("btn-tema"),
  iconeTema: $("icone-tema"),
  btnGoogle: $("btn-google"),
  googleIcone: $("google-icone"),
  googleSpinner: $("google-spinner"),
  googleTexto: $("google-texto"),
  erro: $("login-erro"),
  subtitulo: $("login-subtitle"),
  btnMostrarEmail: $("btn-mostrar-email"),
  formEmail: $("form-email"),
  inputEmail: $("input-email"),
  inputSenha: $("input-senha"),
  btnEmail: $("btn-email"),
  btnModoCadastro: $("btn-modo-cadastro"),
  btnLocal: $("btn-local"),
  quoteTexto: $("quote-texto"),
  quoteAutor: $("quote-autor"),
  quoteDots: $("quote-dots"),
  btnQuoteProxima: $("btn-quote-proxima")
};

const ICONE_SOL = "M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M18.4 5.6l1.4-1.4M4.2 19.8l1.4-1.4";
const ICONE_LUA = "M21 12.8A8.5 8.5 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z";

/* ------------------------- Tema ------------------------- */

function aplicarTema(tema) {
  document.documentElement.dataset.theme = tema;
  localStorage.setItem("willian_tema", tema);
  const escuro = tema === "dark";
  el.iconeTema.setAttribute("d", escuro ? ICONE_SOL : ICONE_LUA);
  if (escuro) {
    el.iconeTema.setAttribute("stroke-linecap", "round");
    el.iconeTema.setAttribute("stroke-linejoin", "round");
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", escuro ? "#171717" : "#f5f6f8");
}

const temaInicial =
  localStorage.getItem("willian_tema") ||
  (window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark");
aplicarTema(temaInicial);

el.btnTema.addEventListener("click", () => {
  aplicarTema(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
});

/* ---------------------- Mensagens ----------------------- */

function mostrarErro(texto) {
  el.erro.textContent = texto;
  el.erro.hidden = !texto;
}

function mensagemFirebase(erro) {
  const codigo = String(erro?.code || "");
  const mapa = {
    "auth/popup-closed-by-user": "A janela do Google foi fechada antes de concluir o login.",
    "auth/popup-blocked": "O navegador bloqueou a janela do Google. Permita pop-ups e tente novamente.",
    "auth/cancelled-popup-request": "Outra tentativa de login já estava em andamento.",
    "auth/unauthorized-domain": "Este endereço não está autorizado no projeto Firebase (Authentication → Settings → Domínios autorizados).",
    "auth/operation-not-allowed": "O login com Google não está ativo no Firebase (Authentication → Sign-in method).",
    "auth/invalid-api-key": "A chave da API do Firebase é inválida. Revise o arquivo .env.",
    "auth/api-key-not-valid": "A chave da API do Firebase é inválida. Revise o arquivo .env.",
    "auth/configuration-not-found": "Configuração do Firebase Auth não encontrada no projeto.",
    "auth/network-request-failed": "Falha de rede ao falar com o Firebase. Verifique a conexão.",
    "auth/wrong-password": "Senha incorreta para este e-mail.",
    "auth/invalid-credential": "E-mail ou senha inválidos.",
    "auth/user-not-found": "Não existe conta com este e-mail.",
    "auth/invalid-email": "Informe um e-mail válido.",
    "auth/email-already-in-use": "Já existe uma conta com este e-mail.",
    "auth/weak-password": "A senha precisa ter pelo menos 6 caracteres."
  };
  return mapa[codigo] || erro?.message || "Não foi possível concluir o login.";
}

function irParaDashboard() {
  localStorage.removeItem("willian_perfil_local");
  window.location.href = "/dashboard";
}

/* ------------------- Estado do servidor ------------------ */

async function verificarServidor() {
  try {
    const resposta = await fetch("/api/status");
    if (!resposta.ok) throw new Error();
    const status = await resposta.json();
    const integracoes = status.integracoesEnv || {};
    el.serverDot.classList.add("online");
    const partes = ["Servidor online"];
    if (integracoes.unoRouterConfigurado) partes.push("UnoRouter");
    el.serverLabel.textContent = partes.join(" · ");

    if (!integracoes.firebaseConfigurado || !firebase) {
      el.btnLocal.hidden = false;
      el.subtitulo.textContent = "Firebase não configurado no .env — use o modo local para explorar.";
    }
  } catch {
    el.serverDot.classList.remove("online");
    el.serverLabel.textContent = "Servidor offline";
    el.btnLocal.hidden = false;
  }
}

verificarServidor();

/* ------------------ Login com Google -------------------- */

let carregandoGoogle = false;

async function entrarComGoogle() {
  if (carregandoGoogle) return;
  if (!firebase) {
    mostrarErro("O login com Google não está disponível neste servidor. Use o modo local.");
    el.btnLocal.hidden = false;
    return;
  }
  carregandoGoogle = true;
  mostrarErro("");
  el.btnGoogle.disabled = true;
  el.googleIcone.hidden = true;
  el.googleSpinner.hidden = false;
  el.googleTexto.textContent = "Conectando ao Google…";

  try {
    await firebase.autenticarComGoogle();
    irParaDashboard();
  } catch (erro) {
    mostrarErro(mensagemFirebase(erro));
    if (["auth/unauthorized-domain", "auth/operation-not-allowed", "auth/invalid-api-key", "auth/api-key-not-valid", "auth/configuration-not-found"].includes(String(erro?.code))) {
      el.btnLocal.hidden = false;
    }
  } finally {
    carregandoGoogle = false;
    el.btnGoogle.disabled = false;
    el.googleIcone.hidden = false;
    el.googleSpinner.hidden = true;
    el.googleTexto.textContent = "Continuar com Google";
  }
}

el.btnGoogle.addEventListener("click", entrarComGoogle);

/* ------------------ Login com e-mail -------------------- */

let modoCadastro = false;
let carregandoEmail = false;

el.btnMostrarEmail.addEventListener("click", () => {
  el.formEmail.hidden = false;
  el.btnMostrarEmail.hidden = true;
  el.inputEmail.focus();
});

el.btnModoCadastro.addEventListener("click", () => {
  modoCadastro = !modoCadastro;
  el.btnEmail.textContent = modoCadastro ? "Criar conta" : "Entrar";
  el.btnModoCadastro.textContent = modoCadastro ? "Já tenho conta? Entrar" : "Não tem conta? Criar acesso";
  el.inputSenha.autocomplete = modoCadastro ? "new-password" : "current-password";
  mostrarErro("");
});

el.formEmail.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  if (carregandoEmail) return;
  if (!firebase) {
    mostrarErro("O login por e-mail não está disponível neste servidor. Use o modo local.");
    el.btnLocal.hidden = false;
    return;
  }

  const email = el.inputEmail.value.trim();
  const senha = el.inputSenha.value;
  if (!email || !email.includes("@")) {
    mostrarErro("Informe um e-mail válido.");
    return;
  }
  if (senha.length < 6) {
    mostrarErro("A senha precisa ter pelo menos 6 caracteres.");
    return;
  }

  carregandoEmail = true;
  el.btnEmail.disabled = true;
  const rotulo = el.btnEmail.textContent;
  el.btnEmail.textContent = modoCadastro ? "Criando conta…" : "Entrando…";
  mostrarErro("");

  try {
    if (modoCadastro) {
      await firebase.cadastrarUsuario(email, senha);
    } else {
      await firebase.autenticarUsuario(email, senha);
    }
    irParaDashboard();
  } catch (erro) {
    mostrarErro(mensagemFirebase(erro));
  } finally {
    carregandoEmail = false;
    el.btnEmail.disabled = false;
    el.btnEmail.textContent = rotulo;
  }
});

/* --------------------- Modo local ----------------------- */

el.btnLocal.addEventListener("click", () => {
  localStorage.setItem(
    "willian_perfil_local",
    JSON.stringify({ nome: "Visitante", email: "Modo local", fotoUrl: "", local: true })
  );
  window.location.href = "/dashboard";
});

/* --------------- Sessão existente / redireção ----------- */

function sessaoNoServidor() {
  return document.cookie.split(";").some((cookie) => cookie.trim() === "ws_session=active");
}

try {
  firebase?.observarSessao?.((usuario) => {
    if (usuario && sessaoNoServidor()) {
      window.location.replace("/dashboard");
    } else if (usuario) {
      el.subtitulo.textContent = `Sessão encontrada: ${usuario.email || usuario.displayName}. Entre novamente para abrir o painel.`;
    }
  });
} catch {
  /* Firebase indisponível: modo local continua disponível */
}

/* --------------------- Frases filosóficas ----------------- */

const FRASES = [
  { texto: "Só sei que nada sei.", autor: "Sócrates" },
  { texto: "A vida não examinada não vale a pena ser vivida.", autor: "Sócrates, na Apologia de Platão" },
  { texto: "Penso, logo existo.", autor: "René Descartes" },
  { texto: "Sapere aude: ousa servir-te do teu próprio entendimento.", autor: "Horácio, citado por Immanuel Kant" },
  { texto: "O essencial é invisível aos olhos.", autor: "Antoine de Saint-Exupéry" },
  { texto: "Tudo vale a pena se a alma não é pequena.", autor: "Fernando Pessoa" },
  { texto: "A educação é a arma mais poderosa que você pode usar para mudar o mundo.", autor: "Nelson Mandela" },
  { texto: "A imaginação é mais importante que o conhecimento.", autor: "Albert Einstein" },
  { texto: "Nós somos o que fazemos repetidamente. A excelência, então, não é um ato, mas um hábito.", autor: "Will Durant" }
];

let indiceFrase = 0;
let timerFrases = null;

function renderFrase(indice) {
  indiceFrase = ((indice % FRASES.length) + FRASES.length) % FRASES.length;
  const frase = FRASES[indiceFrase];
  el.quoteTexto.textContent = frase.texto;
  el.quoteAutor.textContent = frase.autor;
  Array.from(el.quoteDots.children).forEach((ponto, i) => {
    ponto.classList.toggle("ativa", i === indiceFrase);
  });
}

function montarPontosFrase() {
  el.quoteDots.innerHTML = FRASES.map(() => "<span></span>").join("");
  renderFrase(0);
}

function proximaFrase() {
  renderFrase(indiceFrase + 1);
  clearInterval(timerFrases);
  timerFrases = setInterval(proximaFrase, 14000);
}

montarPontosFrase();
el.btnQuoteProxima.addEventListener("click", proximaFrase);
timerFrases = setInterval(proximaFrase, 14000);
