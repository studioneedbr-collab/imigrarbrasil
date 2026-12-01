import { describe, it, expect, vi, afterEach } from "vitest";
import { lerEventoDapi } from "@/lib/whatsapp/webhook-dapi";
import { origemDaMensagem } from "@/lib/whatsapp/remetente";
import { configDaInstancia, estadoDaSessao, normalizeBaseUrl } from "@/lib/whatsapp/config";
import { sendDocument, sendMessage } from "@/lib/whatsapp/send";
import { eventoDapi } from "./apoio/evento-dapi";

// A TRADUÇÃO DO PROVEDOR. O resto do sistema confia no que sai daqui: um telefone errado
// abre conversa com a pessoa errada, e um evento que não é mensagem tratado como mensagem
// faz a agente responder ao que ninguém disse.

describe("evento da D-API → mensagem do atendimento", () => {
  it("lê texto, telefone, nome, sessão e id de uma mensagem recebida", () => {
    const m = lerEventoDapi(
      eventoDapi({ instanceId: "imigrarbrasil", phone: "5511988887777", senderName: "Lucía", messageId: "ABC", text: " oi " }),
    );
    expect(m).toMatchObject({
      phone: "5511988887777", instanceId: "imigrarbrasil", nome: "Lucía", messageId: "ABC", text: "oi", fromMe: false, media: null,
    });
    expect(origemDaMensagem(m!)).toBe("individual");
  });

  it("tira o sufixo de aparelho do JID", () => {
    const e = eventoDapi({ phone: "5511988887777:16@s.whatsapp.net", text: "oi" });
    expect(lerEventoDapi(e)?.phone).toBe("5511988887777");
  });

  it("só messages.received vira mensagem — enviada, lida e conexão são ignoradas", () => {
    expect(lerEventoDapi(eventoDapi({ phone: "5511988887777", text: "oi", pelaApi: true }))).toBeNull();
    expect(lerEventoDapi({ event: "message.read", sessionId: "s", data: {} })).toBeNull();
    expect(lerEventoDapi({ event: "connection.status", sessionId: "s" })).toBeNull();
    expect(lerEventoDapi(null)).toBeNull();
    // O formato antigo, da Z-API, também não passa.
    expect(lerEventoDapi({ phone: "5511988887777", text: { message: "oi" } } as never)).toBeNull();
  });

  it("mensagem escrita no celular: o contato é o destinatário", () => {
    const m = lerEventoDapi(eventoDapi({ phone: "5511988887777", fromMe: true, text: "já te respondo" }));
    expect(m).toMatchObject({ fromMe: true, phone: "5511988887777", text: "já te respondo" });
  });

  it("grupo nunca é conversa individual, com ou sem o sinalizador", () => {
    const comSinal = lerEventoDapi(eventoDapi({ phone: "5511988887777", isGroup: true, text: "oi" }));
    expect(origemDaMensagem(comSinal!)).toBe("grupo");
    const e = eventoDapi({ phone: "5511988887777", text: "oi" }) as { data: { to: { jid: string } } };
    e.data.to.jid = "120363430014526326@g.us";
    expect(origemDaMensagem(lerEventoDapi(e)!)).toBe("grupo");
  });

  it("LID não é telefone: sem número, a mensagem não abre conversa", () => {
    const m = lerEventoDapi(eventoDapi({ phone: "123456789012345@lid", text: "oi" }));
    expect(m?.phone).toBe("");
    expect(origemDaMensagem(m!)).toBe("desconhecida");
  });

  it("áudio, imagem e documento chegam como mídia", () => {
    const audio = lerEventoDapi(
      eventoDapi({ phone: "5511988887777", type: "audio", mediaUrl: "https://media.d-api.cloud/v1/a.ogg", mime: "audio/ogg; codecs=opus" }),
    );
    expect(audio?.media).toMatchObject({ url: "https://media.d-api.cloud/v1/a.ogg", name: "audio.ogg" });
    expect(audio?.text).toBe("");

    const doc = lerEventoDapi(
      eventoDapi({
        phone: "5511988887777", type: "document", text: "meu passaporte",
        mediaUrl: "https://media.d-api.cloud/v1/p.pdf", mime: "application/pdf", filename: "passaporte.pdf",
      }),
    );
    expect(doc?.media).toMatchObject({ name: "passaporte.pdf", mime: "application/pdf", caption: "meu passaporte" });
  });

  it("edição, reação e figurinha não viram mensagem nova", () => {
    for (const type of ["edited_message", "reaction", "sticker", "video"]) {
      const m = lerEventoDapi(eventoDapi({ phone: "5511988887777", type, text: "texto editado" }));
      expect(m?.text, type).toBe("");
      expect(m?.media, type).toBeNull();
    }
  });
});

describe("chamadas à D-API", () => {
  afterEach(() => vi.unstubAllGlobals());

  const canal = configDaInstancia({
    instanceId: "imigrarbrasil", token: "chave", baseUrl: "https://api.z-api.io",
  } as never);

  it("o endereço antigo da Z-API gravado numa instância vira o da D-API", () => {
    expect(canal.baseUrl).toBe("https://api.d-api.cloud");
    expect(normalizeBaseUrl("https://api.d-api.cloud/api/v1/messages/send/text")).toBe("https://api.d-api.cloud");
    expect(normalizeBaseUrl("")).toBe("https://api.d-api.cloud");
  });

  it("texto sai com a chave no Authorization e a sessão no corpo", async () => {
    const chamadas: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      chamadas.push({ url, init });
      // A presença falha: a mensagem tem de sair mesmo assim, e sem esperar.
      return new Response("{}", { status: url.includes("presence") ? 500 : 200 });
    }));
    await sendMessage("+55 (11) 98888-7777", "**Olá**", canal);
    const envio = chamadas.find((c) => c.url.endsWith("/api/v1/messages/send/text"))!;
    expect(envio.url).toBe("https://api.d-api.cloud/api/v1/messages/send/text");
    expect((envio.init.headers as Record<string, string>).Authorization).toBe("chave");
    expect(JSON.parse(envio.init.body as string)).toEqual({ sessionId: "imigrarbrasil", to: "5511988887777", text: "*Olá*" });
  });

  it("envio recusado vira erro — o painel precisa saber que não saiu", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("sessão caiu", { status: 500 })));
    await expect(sendMessage("5511988887777", "oi", canal)).rejects.toThrow(/D-API/);
    await expect(sendDocument("5511988887777", "https://x/y.pdf", "y.pdf", canal)).rejects.toThrow(/D-API/);
  });

  it("conectada só quando a sessão diz connected, e traz o número pareado", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ session: { status: "connected", phoneNumber: "5511919854664" } }), { status: 200 })));
    expect(await estadoDaSessao(canal)).toEqual({ conectada: true, telefone: "5511919854664" });

    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ session: { status: "disconnected" } }), { status: 200 })));
    expect((await estadoDaSessao(canal)).conectada).toBe(false);
  });
});
