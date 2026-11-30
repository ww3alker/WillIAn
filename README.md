<p align="center">
  <img src="ASSETS/logos/willian-tile.png" width="150" alt="WillIAn — W3Labs" />
</p>

<h1 align="center">WillIAn — Manual do Usuário</h1>

<p align="center">
  <strong>W3Labs</strong> · Painel de IA com chat, voz em tempo real, esportes, agro, estudos e aula de música
</p>

<p align="center">
  <img src="https://img.shields.io/badge/vers%C3%A3o-2.0.0-7C3AED?style=flat-square" alt="Versão 2.0.0" />
  <img src="https://img.shields.io/badge/Node.js-20%2B-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 20+" />
  <img src="https://img.shields.io/badge/sem_depend%C3%AAncias-Node_puro-171717?style=flat-square" alt="Sem dependências" />
</p>

**W3Labs WillIAn** é um painel de inteligência artificial com chat, voz em tempo real, placares esportivos, clima para o agronegócio, apoio aos estudos e aulas de violão — tudo em uma única interface.

Este manual explica como instalar, configurar e usar cada recurso.

---

## Sumário

- [Tecnologias e serviços](#tecnologias-e-serviços)

1. [O que o WillIAn faz](#1-o-que-o-willian-faz)
2. [Requisitos](#2-requisitos)
3. [Instalação](#3-instalação)
4. [Configuração do `.env`](#4-configuração-do-env)
5. [Como iniciar o servidor](#5-como-iniciar-o-servidor)
6. [Primeiro acesso (tela de login)](#6-primeiro-acesso-tela-de-login)
7. [Conhecendo o painel](#7-conhecendo-o-painel)
8. [Chat com IA](#8-chat-com-ia)
9. [VarzIA — esportes ao vivo](#9-varzia--esportes-ao-vivo)
10. [Agro Inteligente](#10-agro-inteligente)
11. [Estudos](#11-estudos)
12. [Voz ao vivo](#12-voz-ao-vivo)
13. [Configurações](#13-configurações)
14. [Histórico, dados e privacidade](#14-histórico-dados-e-privacidade)
15. [Atalhos e dicas](#15-atalhos-e-dicas)
16. [Solução de problemas](#16-solução-de-problemas)
17. [Publicar na Vercel](#17-publicar-na-vercel)
18. [Estrutura do projeto](#18-estrutura-do-projeto)

---

## Tecnologias e serviços

O WillIAn combina um front-end leve, um servidor **Node.js sem dependências** e APIs gratuitas de IA, esportes e clima.

| Camada | Tecnologias e serviços |
| --- | --- |
| **Front-end** | <img src="ASSETS/logos/html5.svg" height="24" alt="HTML5" /> HTML5 &nbsp;&nbsp; <img src="ASSETS/logos/css.svg" height="24" alt="CSS" /> CSS &nbsp;&nbsp; <img src="ASSETS/logos/javascript.svg" height="24" alt="JavaScript" /> JavaScript |
| **Servidor e hospedagem** | <img src="ASSETS/logos/nodedotjs.svg" height="24" alt="Node.js" /> Node.js &nbsp;&nbsp; <img src="ASSETS/logos/vercel.svg" height="24" alt="Vercel" /> Vercel |
| **Conta e dados** | <img src="ASSETS/logos/firebase.svg" height="24" alt="Firebase" /> Firebase &nbsp;&nbsp; <img src="ASSETS/logos/google-g.svg" height="24" alt="Google" /> Google OAuth 2.0 |
| **Inteligência artificial** | <img src="ASSETS/logos/googlegemini.svg" height="24" alt="Gemini" /> Gemini &nbsp;&nbsp; <img src="ASSETS/logos/openai.svg" height="24" alt="OpenAI" /> OpenAI &nbsp;&nbsp; <img src="ASSETS/logos/deepseek.svg" height="24" alt="DeepSeek" /> DeepSeek &nbsp;&nbsp; <img src="ASSETS/logos/unorouter.svg" height="24" alt="UnoRouter" /> UnoRouter |
| **Dados externos** | <img src="ASSETS/logos/espn.svg" height="24" alt="ESPN" /> ESPN &nbsp;&nbsp; <img src="ASSETS/logos/openmeteo.png" height="24" alt="Open-Meteo" /> Open-Meteo &nbsp;&nbsp; Cifra Club &nbsp;&nbsp; Lyrics.ovh |

---

## 1. O que o WillIAn faz

| Módulo | O que oferece |
| --- | --- |
| **Chat** | Conversa com modelos de IA gratuitos, com respostas em tempo real, markdown, gráficos e anexos |
| **VarzIA** | Placares, próximos jogos, tabelas e escalação 2D com dados da ESPN Brasil |
| **Agro** | Clima e chuva por cidade (Open-Meteo) + calculadoras do campo (pulverização, plantio, diesel, estoque e mais) |
| **Estudos** | Mais de 70 matérias com planos de estudo, resumos e exercícios gerados pela IA |
| **Aula de música** | Aula de violão para iniciante com cifra, letra, diagramas de acordes e ritmo em flechas — e um professor de violão por voz que escuta o instrumento |
| **Estúdio IA** | Criação de imagens, código, traduções, resumos, flashcards e outros textos com IA |
| **Notas, Pomodoro e Finanças** | Bloco de notas, timer de foco e calculadoras financeiras |
| **Voz ao vivo** | Conversa por voz em tempo real com o Gemini Live, direto no navegador |
| **Anexos** | Arquivos, imagens, trechos de código e um Canvas para escrever em markdown |

O WillIAn roda em um servidor Node.js próprio. As chaves de IA ficam protegidas no servidor e nunca são expostas ao navegador.

---

## 2. Requisitos

- **Node.js 20 ou superior** (verifique com `node --version`)
- Navegador moderno com suporte a `fetch`, `WebSocket` e `AudioWorklet` (Chrome, Edge ou Firefox atualizados)
- Para o login: um projeto **Firebase** com autenticação ativada
- Para o chat: uma chave da **UnoRouter** (modelos `:free`)
- Para a voz: uma chave da **API Gemini**
- Para VarzIA e Agro: **nenhuma chave** é necessária (APIs públicas)
- Para a Aula de música: **nenhuma chave** (Cifra Club e Lyrics.ovh são consultados pelo servidor)

---

## 3. Instalação

1. Abra a pasta do projeto no terminal:

   ```bash
   cd WillIAn
   ```

2. O projeto não usa dependências externas de runtime. Se quiser conferir, rode:

   ```bash
   npm install
   ```

3. Crie o arquivo de configuração a partir do modelo:

   ```bash
   cp .env.example .env
   ```

4. Abra o `.env` e preencha as chaves (veja a seção seguinte).

> **Importante:** o arquivo `.env` contém segredos e já está bloqueado pelo `.gitignore`. Nunca o envie para o GitHub. O servidor também bloqueia qualquer acesso a ele pela web.

---

## 4. Configuração do `.env`

| Variável | Obrigatória | Para que serve |
| --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | Para login | Chave da API do Firebase |
| `VITE_FIREBASE_AUTH_DOMAIN` | Para login | Domínio de autenticação (`seu-projeto.firebaseapp.com`) |
| `VITE_FIREBASE_PROJECT_ID` | Para login | ID do projeto Firebase |
| `VITE_FIREBASE_STORAGE_BUCKET` | Para login | Bucket de armazenamento |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Para login | Sender ID do Firebase |
| `VITE_FIREBASE_APP_ID` | Para login | App ID do Firebase |
| `VITE_FIREBASE_MEASUREMENT_ID` | Opcional | ID de métricas do Firebase |
| `VITE_UNOROUTER_BASE_URL` | Chat | Endpoint da UnoRouter (padrão: `https://api.unorouter.com/v1`) |
| `VITE_UNOROUTER_API_KEY` | Chat | Chave da UnoRouter (modelos gratuitos `:free`) |
| `GEMINI_API_KEY` | Voz | Chave da API Gemini (usada **somente no servidor**) |
| `GEMINI_LIVE_MODEL` | Opcional | Modelo de voz (padrão: `gemini-3.8-live`) |
| `GEMINI_LIVE_VOICE` | Opcional | Voz do assistente (padrão: `Aoede`) |
| `GEMINI_CHAT_MODEL` | Opcional | Modelo de chat do Gemini no servidor |
| `PORT` | Opcional | Porta do servidor (padrão: `4145`) |

Sem Firebase, o WillIAn continua funcionando pelo **modo local** (sem conta). Sem a chave da UnoRouter, o chat não gera respostas.

---

## 5. Como iniciar o servidor

Com o `.env` preenchido, execute:

```bash
npm start
```

O terminal mostrará:

```
Servidor ativo em: http://localhost:4145
```

Abra esse endereço no navegador.

### Comandos disponíveis

| Comando | O que faz |
| --- | --- |
| `npm start` | Inicia o servidor na porta padrão (4145) |
| `npm run dev` | Inicia com reinício automático ao salvar arquivos |
| `npm run start:4146` | Inicia em uma porta alternativa (4146) |
| `npm run dev:4146` | Modo desenvolvimento na porta 4146 |
| `npm test` | Verifica a sintaxe de todos os arquivos JavaScript |

Para usar outra porta manualmente:

```bash
node Server.js --port=8080
```

---

## 6. Primeiro acesso (tela de login)

<p>
  <img src="ASSETS/logos/google-g.svg" height="20" alt="Google" />
  &nbsp;
  <img src="ASSETS/logos/firebase.svg" height="20" alt="Firebase" />
  &nbsp;<sub>Google OAuth 2.0 + Firebase Authentication</sub>
</p>

Ao abrir `http://localhost:4145`, você verá a tela de entrada.

### Formas de entrar

1. **Continuar com Google** — login via Google OAuth 2.0. Recomendado: salva seu histórico no Firestore.
2. **Entrar com e-mail e senha** — clique em “Entrar com e-mail e senha”. Se ainda não tem conta, use “Não tem conta? Criar acesso”.
3. **Entrar em modo local (sem conta)** — aparece quando o Firebase não está configurado ou quando o servidor está sem conexão. Seu histórico fica apenas no navegador.

### Detalhes da tela

- O indicador no topo mostra se o servidor está **online** e quais integrações estão ativas.
- O botão de tema (lua/sol) alterna entre **claro** e **escuro**.
- O cartão lateral exibe frases filosóficas; use **Nova frase** para trocar.

Após entrar, você é levado ao painel (`/dashboard`).

---

## 7. Conhecendo o painel

A tela é dividida em três áreas:

- **Barra lateral (esquerda):** marca, botão **Nova conversa**, atalhos **Biblioteca** e **Imagens**, e o histórico de conversas.
- **Área central:** conteúdo do módulo ativo (chat, VarzIA, Agro, Estudos, Aula de música, Estúdio IA ou Configurações).
- **Barra inferior (composer):** campo de mensagem, anexos, seletor de modelo e botão de enviar.

No topo direito ficam o **status das integrações** e o **botão de tema**.

### Menu de módulos

Os módulos ficam no botão **+** do composer, na seção **Modos**:

| Item | Abre |
| --- | --- |
| **Chat** | Conversa geral com a IA |
| **VarzIA** | Painel de esportes da ESPN |
| **Agro** | Clima e ferramentas do campo |
| **Estudos** | Grade de matérias (inclui a **Aula de música**) |
| **Estúdio IA** | Criar imagens, código, tradutor, reescritor, resumidor, e-mail, flashcards, quiz e gramática |
| **Notas** | Bloco de notas salvo no navegador |
| **Pomodoro** | Timer de foco e pausa |
| **Finanças** | Juros compostos e parcelas |

A **Aula de música** é aberta pelo chip **Música** dentro de **Estudos → Idiomas e Cultura**.

No celular, use o botão de menu (☰) para abrir e fechar a barra lateral.

---

## 8. Chat com IA

<p>
  <img src="ASSETS/logos/unorouter.svg" height="22" alt="UnoRouter" />
  &nbsp;
  <img src="ASSETS/logos/openai.svg" height="20" alt="OpenAI" />
  &nbsp;
  <img src="ASSETS/logos/deepseek.svg" height="20" alt="DeepSeek" />
  &nbsp;<sub>Modelos gratuitos roteados pela UnoRouter</sub>
</p>

### Enviar uma mensagem

1. Digite no campo inferior.
2. Pressione **Enter** para enviar ou **Shift + Enter** para quebrar linha.
3. A resposta aparece em tempo real (streaming).
4. Use **Parar** para interromper uma geração em andamento.

### Escolher o modelo

Clique no seletor de modelo (canto direito do composer):

- **Auto (Inteligente)** — escolhe automaticamente o modelo conforme a complexidade da pergunta.
- **Modelos gratuitos `:free`** — OpenAI, DeepSeek e outros disponíveis na sua conta UnoRouter.
- Cada modelo mostra provedor, tamanho de contexto e selo de gratuito.

O modelo padrão pode ser definido em **Configurações → Modelo padrão**.

### Anexos

Clique no botão **+** ao lado do campo de mensagem:

| Opção | Uso |
| --- | --- |
| **Arquivo ou imagem** | Envie imagens, textos, planilhas CSV ou arquivos de código |
| **Adicionar código** | Cole um trecho com a linguagem indicada (ex.: `javascript`, `python`) |
| **Canvas** | Abra um editor markdown com pré-visualização ao vivo |

No Canvas você pode **Copiar** o conteúdo ou usar **Usar no chat** para enviá-lo como mensagem.

### Recursos das respostas

- Markdown formatado (títulos, listas, tabelas, código com destaque).
- Gráficos quando a resposta pede dados visuais.
- Botão **Copiar** em cada resposta.
- Sugestões prontas na tela inicial (clima, VarzIA, escrita, explicações).

### Histórico de conversas

- Cada conversa é salva automaticamente com título baseado na primeira mensagem.
- Clique em uma conversa na barra lateral para reabri-la; use o ícone de lixeira para apagá-la.

---

## 9. VarzIA — esportes ao vivo

<p>
  <img src="ASSETS/logos/espn.svg" height="22" alt="ESPN" />
  &nbsp;<sub>Placares e escalações da ESPN Brasil</sub>
</p>

A VarzIA usa dados públicos da **ESPN Brasil**, em português e no fuso de São Paulo.

### Como usar

1. Abra **VarzIA** no menu.
2. Escolha a liga nas abas: **Brasileirão**, **Libertadores**, **Sul-Americana** ou **Champions**.
3. Clique em **Atualizar** para recarregar os dados.

### O que a tela mostra

- **Indicadores:** jogos da rodada, partidas ao vivo, encerradas e liga selecionada.
- **Cards de jogos:** placar, status (ao vivo, intervalo, encerrado) e horário.
- **Escalação 2D:** clique em um jogo para abrir o campo com os titulares. É possível alternar entre os times e **Copiar markdown**.
- **Perguntas rápidas:** botões como “Jogos de hoje”, “Tabela de classificação”, “Libertadores desta semana” e “Análise tática”.

As perguntas rápidas enviam o contexto esportivo para a IA, que responde com análise.

---

## 10. Agro Inteligente

<p>
  <img src="ASSETS/logos/openmeteo.png" height="22" alt="Open-Meteo" />
  &nbsp;<sub>Clima e chuva via Open-Meteo, sem chave de API</sub>
</p>

O módulo Agro usa o **Open-Meteo**, que não exige chave de API.

### Consultar o clima

1. Abra **Agro** no menu.
2. Digite a cidade (ex.: `Cascavel, PR`) e clique em **Consultar clima**.
3. Veja temperatura, condição, umidade, vento, chuva agora e umidade do solo.
4. O gráfico mostra **chuva diária** dos últimos 7 dias, hoje e os próximos 7 dias.
5. Use **Analisar esta janela com a IA** para pedir uma leitura dos dados ao chat.

### Ferramentas do campo

Clique em um card para abrir a calculadora correspondente:

| Ferramenta | O que calcula |
| --- | --- |
| **Pulverização** | Dose, volume de calda e custo por hectare |
| **Plantio** | Sementes por hectare e população |
| **Revisões** | Horímetro, última revisão e intervalo de manutenção |
| **Diesel** | Consumo e custo de abastecimento |
| **Gerenciador** | Cadastro de talhões, área e estágio da cultura |
| **Estoque** | Fertilizantes, sementes, defensivos e diesel |
| **Pluviômetro** | Leituras de chuva e acumulados |
| **Porcentagem** | Cálculos rápidos de percentual |
| **Manuais** | Guias e checklists de apoio |

Os dados que você cadastra (máquinas, talhões, estoque e chuva) ficam salvos **neste navegador**.

---

## 11. Estudos

1. Abra **Estudos** pelo menu de modos (botão **+** do composer).
2. Navegue pela grade com mais de 70 matérias reais.
3. Clique em uma matéria para pedir à IA:
   - um **plano de estudo**,
   - um **resumo**,
   - ou **exercícios**.
4. Use **Copiar markdown** para levar a grade completa para seus apontamentos.

### Aula de música (violão)

Dentro de **Idiomas e Cultura**, o chip **Música** abre a tela **Aula de música** — dedicada a violão para iniciante.

1. Digite o nome da música e do artista (ex.: `Tempo Perdido Legião Urbana`) e clique na lupa.
2. Escolha uma das versões nos resultados.
3. O WillIAn monta a aula com:
   - título, artista, nível e fonte;
   - **acordes da música** e os **12 acordes de iniciante** em diagramas lado a lado (bolinha com número = dedo, ○ = corda solta, × = abafada);
   - **ritmo em flechas** adaptado para quem está começando;
   - **cifra e letra** completas;
   - plano de prática de 15 minutos e dicas.
4. Use **Copiar markdown** para guardar a aula.

As cifras vêm do **Cifra Club** e as letras do **Lyrics.ovh**, com cache de 30 minutos no servidor.

### Ouvir violão ao vivo

O botão **Ouvir violão ao vivo** (no topo do campo de busca ou nas opções) abre uma aula de voz: o **Professor de Violão** escuta o som pelo microfone, tenta identificar o acorde tocado ("parece um G"), elogia quando sai limpo e corrige o que está abafado — sempre em frases curtas e sem afirmar com certeza absoluta. A aula usa os acordes da música aberta como referência.

---

## 12. Voz ao vivo

<p>
  <img src="ASSETS/logos/googlegemini.svg" height="22" alt="Gemini" />
  &nbsp;<sub>Áudio em tempo real com o Google Gemini Live</sub>
</p>

A voz usa o **Gemini Live** com áudio em tempo real. A chave da API fica no servidor; o navegador recebe apenas um token temporário.

### Antes de começar

- Autorize o acesso ao **microfone** quando o navegador pedir.
- Configure `GEMINI_API_KEY` no `.env`.
- Use um navegador com suporte a `AudioWorklet` e `WebSocket`.

### Como conversar

1. Clique no botão **Voz** do composer (ou no microfone do Estúdio IA).
2. Aguarde o status **conectado**. O orbe e o medidor indicam quando você ou o WillIAn estão falando.
3. Fale normalmente — a resposta chega em voz e em transcrição na tela.
4. Durante a conversa, você também pode **escrever** no campo inferior e enviar texto.
5. Use **Silenciar** para pausar o microfone e **Encerrar** para terminar a sessão.

A tela de **Aula de música** tem o modo **Professor de Violão**, que escuta o instrumento e identifica acordes (veja a seção 11).

O topo mostra o modelo, a voz e o tempo de conversa. O servidor limita a criação de sessões para evitar abuso; se aparecer “Muitas sessões iniciadas”, aguarde alguns minutos.

---

## 13. Configurações

Abra clicando no seu card de usuário, no rodapé da barra lateral.

| Seção | O que permite |
| --- | --- |
| **Aparência** | Alternar tema claro/escuro e definir o modelo padrão |
| **Conta** | Ver nome e e-mail; sair da conta |
| **Integrações** | Ver o status do Firebase, UnoRouter, Gemini Live e o endereço do servidor |
| **Dados** | Limpar as conversas salvas localmente |

---

## 14. Histórico, dados e privacidade

- **Conversas:** salvas no `localStorage` do navegador. Com login ativo, também são enviadas ao **Firestore** (coleção `usuarios/{uid}/conversas`).
- **Dados do Agro:** máquinas, talhões, estoque e leituras de chuva ficam apenas no navegador.
- **Chaves de API:** ficam no `.env`, no servidor. Apenas configurações públicas do Firebase e a URL da UnoRouter chegam ao front-end.
- **Arquivo `.env`:** bloqueado pelo `.gitignore` e pelo próprio servidor (acesso via web retorna 403).
- **Modo local:** não envia nada ao Firestore; o histórico fica somente no navegador.

Para apagar o histórico local, use **Configurações → Limpar conversas locais**.

---

## 15. Atalhos e dicas

| Ação | Como fazer |
| --- | --- |
| Enviar mensagem | **Enter** |
| Quebrar linha | **Shift + Enter** |
| Abrir anexos | Botão **+** |
| Interromper resposta | Botão **Parar** |
| Copiar resposta | Botão **Copiar** na mensagem |
| Alternar tema | Ícone de lua/sol no topo |
| Nova conversa | Botão **Nova conversa** na barra lateral |
| Abrir modos | Botão **+** do composer → **Modos** |

Dicas:

- Seja específico nas perguntas para obter respostas melhores.
- Use o modo **Auto** quando não souber qual modelo escolher.
- Para análises longas (código, relatórios, comparações), prefira modelos com contexto maior.
- O WillIAn pode cometer erros: confira informações críticas.

---

## 16. Solução de problemas

| Problema | Causa provável | Solução |
| --- | --- | --- |
| “Servidor offline” no login | Servidor não está rodando | Execute `npm start` e recarregue a página |
| Login com Google falha | Domínio não autorizado no Firebase | Em Firebase → Authentication → Settings → Domínios autorizados, adicione `localhost` |
| “Chave da API do Firebase é inválida” | `.env` incorreto | Revise as variáveis `VITE_FIREBASE_*` |
| Chat não responde | Chave UnoRouter ausente ou inválida | Preencha `VITE_UNOROUTER_API_KEY` e reinicie o servidor |
| “Muitas sessões iniciadas” | Limite de sessões de voz | Aguarde alguns minutos e tente novamente |
| Microfone não funciona | Permissão negada | Autorize o microfone nas configurações do navegador |
| Navegador sem suporte a voz | Falta `AudioWorklet`/`WebSocket` | Use Chrome, Edge ou Firefox atualizado |
| Dados da ESPN não carregam | Falha temporária da API | Clique em **Atualizar** e tente de novo |
| “Música não encontrada” na aula | Cifra ou letra indisponível para aquela versão | Escolha outro resultado ou digite `artista - música` |
| Professor de violão não ouve o acorde | Som distante ou ambiente com ruído | Toque mais perto do microfone e uma corda por vez |
| Alterei o `.env` e nada mudou | Servidor lê o arquivo a cada requisição, mas o front-end cacheia | Recarregue a página com **Ctrl + F5** |
| Porta 4145 ocupada | Outro processo em uso | Use `npm run start:4146` ou `node Server.js --port=8080` |

Para validar a sintaxe de todos os arquivos:

```bash
npm test
```

Para verificar se o servidor e as integrações estão ativos, acesse:

```
http://localhost:4145/api/status
```

---

## 17. Publicar na Vercel

O projeto já inclui configuração para a Vercel:

- `vercel.json` direciona todas as rotas para `api/index.js`.
- `api/index.js` reutiliza o mesmo servidor (`tratarRequisicao`).
- As variáveis do `.env` devem ser cadastradas no painel da Vercel (Project → Settings → Environment Variables).

A produção atual está em **https://willian-w3labs.vercel.app**.

### Deploy pelo terminal

Com o Vercel CLI instalado e o projeto já vinculado:

```bash
vercel link --yes --scope w3-labs1 --project w3labs-willian
vercel deploy --prod --yes
```

O projeto não tem repositório Git conectado: nada é publicado automaticamente ao fazer push — cada atualização exige um novo `vercel deploy --prod`.

### Checklists após o deploy

1. Cadastre as variáveis de ambiente (`VITE_FIREBASE_*`, `VITE_UNOROUTER_*`, `GEMINI_API_KEY` etc.) em Production, Preview e Development.
2. No Firebase, adicione o domínio da Vercel aos **Domínios autorizados**.
3. Confira `https://willian-w3labs.vercel.app/api/status` para validar as integrações.

---

## 18. Estrutura do projeto

```
WillIAn/
├── Server.js                 # Servidor HTTP único, APIs (chat, voz, música, ESPN) e injeção segura do .env
├── api/index.js              # Entrada serverless para a Vercel
├── HTML/
│   ├── login.html            # Tela de entrada
│   └── dashboard.html        # Painel principal
├── CSS/
│   ├── login.css
│   └── dashboard.css
├── JS/
│   ├── login.js              # Login, temas e frases
│   ├── dashboard.js          # Chat, VarzIA, Agro, Estudos, Aula de música, Estúdio e configurações
│   └── gemini-live.js        # Voz em tempo real no navegador
├── APIS/
│   ├── Firebase/             # Autenticação e Firestore
│   ├── Unorouter/            # Modelos de chat gratuitos
│   ├── GeminiLive/           # Token e chat do Gemini no servidor
│   ├── ESPN/                 # Dados esportivos
│   └── OpenMeteo/            # Clima e chuva
├── ASSETS/
│   ├── WILLIAN.png           # Logotipo oficial
│   └── logos/                # Logos das tecnologias
├── .env.example              # Modelo de configuração
├── README.md                 # Este manual
└── package.json
```

### Endpoints internos (para referência)

| Método | Rota | Função |
| --- | --- | --- |
| `GET` | `/api/status` | Status do servidor, integrações e arquivos disponíveis |
| `GET` | `/api/models` | Catálogo de modelos disponíveis |
| `POST` | `/api/chat` | Chat via UnoRouter (com suporte a streaming) |
| `POST` | `/api/gemini/chat` | Chat via Gemini no servidor |
| `POST` | `/api/gemini/live-token` | Cria token temporário para a voz (inclui o modo Professor de Violão) |
| `GET` | `/api/musica/buscar?q=` | Busca músicas no Cifra Club e no Lyrics.ovh |
| `GET` | `/api/musica/aula?artista=&titulo=` | Monta a aula: cifra, acordes, letra e fonte |
| `GET` | `/api/proxy/espn?url=` | Proxy restrito para a API da ESPN |

---

<p align="center">
  <img src="ASSETS/logos/willian-tile.png" width="120" alt="WillIAn — W3Labs" />
</p>

<h3 align="center">WillIAn · W3Labs</h3>

<p align="center">
  <sub><strong>© 2026 W3Labs — Todos os direitos reservados.</strong></sub>
</p>

<p align="center">
  <img src="ASSETS/logos/nodedotjs.svg" height="22" alt="Node.js" title="Node.js" />
  &nbsp;
  <img src="ASSETS/logos/javascript.svg" height="22" alt="JavaScript" title="JavaScript" />
  &nbsp;
  <img src="ASSETS/logos/html5.svg" height="22" alt="HTML5" title="HTML5" />
  &nbsp;
  <img src="ASSETS/logos/css.svg" height="22" alt="CSS" title="CSS" />
  &nbsp;
  <img src="ASSETS/logos/firebase.svg" height="22" alt="Firebase" title="Firebase" />
  &nbsp;
  <img src="ASSETS/logos/google-g.svg" height="22" alt="Google" title="Google" />
  &nbsp;
  <img src="ASSETS/logos/googlegemini.svg" height="22" alt="Gemini" title="Google Gemini" />
  &nbsp;
  <img src="ASSETS/logos/openai.svg" height="22" alt="OpenAI" title="OpenAI" />
  &nbsp;
  <img src="ASSETS/logos/deepseek.svg" height="22" alt="DeepSeek" title="DeepSeek" />
  &nbsp;
  <img src="ASSETS/logos/unorouter.svg" height="22" alt="UnoRouter" title="UnoRouter" />
  &nbsp;
  <img src="ASSETS/logos/espn.svg" height="22" alt="ESPN" title="ESPN" />
  &nbsp;
  <img src="ASSETS/logos/openmeteo.png" height="22" alt="Open-Meteo" title="Open-Meteo" />
  &nbsp;
  <img src="ASSETS/logos/vercel.svg" height="22" alt="Vercel" title="Vercel" />
</p>

<p align="center">
  <sub>Node.js · JavaScript · HTML5 · CSS · Firebase · Google · Gemini · OpenAI · DeepSeek · UnoRouter · ESPN · Open-Meteo · Vercel</sub>
</p>

<p align="center">
  <sub>Todas as marcas, logotipos e nomes de produtos citados pertencem aos seus respectivos proprietários.</sub>
</p>
