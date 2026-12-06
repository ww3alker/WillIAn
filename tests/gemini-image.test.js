import test from "node:test";
import assert from "node:assert/strict";

process.env.VERCEL = "1";
const { executarImagemNanoBanana, gerarImagemComFallback } = await import("../Server.js");

test("Nano Banana exige opt-in e chave privada no servidor", async () => {
  await assert.rejects(
    executarImagemNanoBanana({ prompt: "paisagem" }, {}),
    (erro) => erro.status === 503 && erro.codigo === "nano_banana_nao_configurado"
  );
});

test("Nano Banana envia foto de referência pelo servidor e retorna imagem", async (t) => {
  const fetchOriginal = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = fetchOriginal;
  });

  let chamada;
  globalThis.fetch = async (url, opcoes) => {
    chamada = { url, opcoes };
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{ inlineData: { mimeType: "image/png", data: "aW1hZ2Vt" } }]
            }
          }
        ]
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  const resultado = await executarImagemNanoBanana(
    {
      prompt: "Transforme a foto em uma ilustração",
      aspectRatio: "16:9",
      referenceImages: [
        { mime: "image/jpeg", dataUrl: "data:image/jpeg;base64,aW1hZ2Vt" }
      ]
    },
    { NANO_BANANA_ENABLED: "true", GEMINI_IMAGE_API_KEY: "test-key" }
  );

  assert.equal(chamada.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent");
  assert.equal(chamada.opcoes.headers["x-goog-api-key"], "test-key");
  const corpo = JSON.parse(chamada.opcoes.body);
  assert.equal(corpo.generationConfig.imageConfig.aspectRatio, "16:9");
  assert.equal(corpo.contents[0].parts[1].inline_data.mime_type, "image/jpeg");
  assert.equal(resultado.url, "data:image/png;base64,aW1hZ2Vt");
  assert.equal(resultado.urlPersistivel, false);
});

test("Nano Banana rejeita referência fora dos formatos permitidos", async (t) => {
  const fetchOriginal = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = fetchOriginal;
  });
  globalThis.fetch = async () => {
    throw new Error("Não deve acessar a API para imagem inválida.");
  };

  await assert.rejects(
    executarImagemNanoBanana(
      {
        prompt: "edite",
        referenceImages: [{ mime: "image/svg+xml", dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" }]
      },
      { NANO_BANANA_ENABLED: "true", GEMINI_IMAGE_API_KEY: "test-key" }
    ),
    (erro) => erro.status === 400
  );
});

test("geração gratuita usa Pollinations como fallback se UnoRouter não estiver configurada", async (t) => {
  const fetchOriginal = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = fetchOriginal;
  });
  globalThis.fetch = async (url) => {
    assert.match(String(url), /^https:\/\/image\.pollinations\.ai\//);
    assert.equal(new URL(url).searchParams.get("model"), "z-image");
    return new Response(new Uint8Array([1]), {
      status: 200,
      headers: { "Content-Type": "image/png" }
    });
  };

  const resultado = await gerarImagemComFallback(
    { prompt: "paisagem", model: "agnes-image-2.5-flash:free", width: 1024, height: 1024 },
    {}
  );
  assert.equal(resultado.provedor, "Pollinations");
  assert.equal(resultado.modelo, "z-image");
  assert.equal(resultado.urlPersistivel, true);
});

test("fallback de imagem rejeita respostas 404 do Pollinations em vez de devolver uma URL inválida", async (t) => {
  const fetchOriginal = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = fetchOriginal;
  });
  globalThis.fetch = async () => new Response("Not found", { status: 404 });

  await assert.rejects(
    gerarImagemComFallback(
      { prompt: "paisagem", model: "agnes-image-2.5-flash:free", width: 1024, height: 1024 },
      {}
    ),
    (erro) => erro.status === 502 && erro.codigo === "pollinations_rejected" && /HTTP 404/.test(erro.message)
  );
});

test("a rota UnoRouter recusa modelos sem sufixo gratuito antes de acessar o provedor", async (t) => {
  const fetchOriginal = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = fetchOriginal;
  });
  globalThis.fetch = async () => {
    throw new Error("Não deve acessar a UnoRouter com um modelo pago.");
  };

  await assert.rejects(
    gerarImagemComFallback(
      { prompt: "paisagem", model: "modelo-pago" },
      { VITE_UNOROUTER_API_KEY: "test-key" }
    ),
    (erro) => erro.status === 400
  );
});
