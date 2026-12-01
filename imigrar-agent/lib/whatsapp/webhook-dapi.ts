// O QUE A D-API MANDA AO WEBHOOK — traduzido para o que o atendimento precisa saber.
//
// Todo evento chega no mesmo envelope:
//
//   { event: "messages.received", sessionId: "imigrarbrasil", data: { ... }, timestamp, traceId }
//
// Só `messages.received` vira trabalho. Os outros (`messages.sent`, `message.read`,
// `message.delivered`, conexão) chegam na mesma URL e são recusados aqui, antes de
// qualquer escrita — `lerEventoDapi` devolve null e a rota responde 200 sem fazer nada.
//
// A tradução mora num arquivo só de propósito: o resto do sistema não sabe como o
// provedor escreve o payload, e trocar de provedor de novo é trocar este arquivo.

import type { RemetenteDoPayload } from "@/lib/whatsapp/remetente";

/** O envelope cru da D-API. Tudo opcional: nada aqui é confiável antes de ser lido. */
export interface EventoDapi {
  event?: string;
  sessionId?: string;
  data?: {
    id?: string;
    type?: string;
    message?: string;
    fromMe?: boolean;
    is_group?: boolean;
    from_name?: string;
    participant?: string;
    from?: { jid?: string; lid?: string; name?: string };
    to?: { jid?: string; name?: string };
    media_url?: string | null;
    media_data?: { mimetype?: string; caption?: string; filename?: string; is_ptt?: boolean };
    data?: { selected_title?: string; selected_display_text?: string };
  };
}

export interface MidiaRecebida {
  url: string;
  name: string;
  mime: string;
  caption: string;
}

/** Uma mensagem do WhatsApp, já no formato em que a rota trabalha. */
export interface MensagemRecebida extends RemetenteDoPayload {
  /** O telefone do CONTATO, em dígitos — ou o JID cru quando não é uma pessoa. */
  phone: string;
  /** Por qual sessão da D-API ela entrou: é o que liga a mensagem à instância do painel. */
  instanceId: string;
  messageId?: string;
  /** O nome do contato, quando o WhatsApp informa. */
  nome?: string;
  /** A mensagem saiu do próprio número — digitada no celular ou em outro aparelho. */
  fromMe: boolean;
  text: string;
  media: MidiaRecebida | null;
}

/**
 * O que a pessoa pode mandar e a agente sabe tratar. Edição de mensagem, reação,
 * figurinha, vídeo, contato e localização ficam de fora: uma edição tratada como
 * mensagem nova faria a agente responder duas vezes à mesma frase.
 */
const TIPOS_DE_TEXTO = new Set(["text", "list_response", "template_button_reply"]);
const TIPOS_DE_MIDIA = new Set(["image", "audio", "document"]);

/**
 * O telefone dentro de um JID de pessoa (`5511999999999@s.whatsapp.net`, às vezes com o
 * sufixo de aparelho `:16`). Para grupo, transmissão e canal devolve o JID INTEIRO — é o
 * sufixo dele que `origemDaMensagem` usa para recusar. Para `@lid` (o identificador
 * interno do WhatsApp, que não é telefone) devolve vazio: um LID tem o mesmo tamanho de
 * um telefone, e gravá-lo como número abriria conversa com alguém que não existe.
 */
function telefoneDoJid(jid?: string): string {
  const bruto = (jid ?? "").trim();
  if (!bruto) return "";
  const [usuario, servidor = ""] = bruto.split("@");
  if (/^lid$/i.test(servidor)) return "";
  if (servidor && !/^(s\.whatsapp\.net|c\.us)$/i.test(servidor)) return bruto;
  return usuario.split(":")[0].replace(/\D/g, "");
}

function midiaDoEvento(d: NonNullable<EventoDapi["data"]>): MidiaRecebida | null {
  const tipo = d.type ?? "";
  if (!TIPOS_DE_MIDIA.has(tipo) || !d.media_url) return null;
  const mime = d.media_data?.mimetype ?? "";
  const caption = (d.media_data?.caption || d.message || "").trim();
  if (tipo === "audio") return { url: d.media_url, name: "audio.ogg", mime: mime || "audio/ogg", caption: "" };
  if (tipo === "image") return { url: d.media_url, name: "imagem.jpg", mime: mime || "image/jpeg", caption };
  return { url: d.media_url, name: d.media_data?.filename || "documento", mime, caption };
}

/**
 * Lê um evento da D-API. Devolve null para tudo o que não é mensagem recebida — a rota
 * responde 200 e segue a vida, que é o que a D-API espera de um evento ignorado.
 */
export function lerEventoDapi(evento: EventoDapi | null | undefined): MensagemRecebida | null {
  if (!evento || evento.event !== "messages.received" || !evento.data) return null;
  const d = evento.data;
  const fromMe = d.fromMe === true;

  // Numa mensagem "minha" o contato é o DESTINATÁRIO: `from` é o próprio número da casa.
  const contato = fromMe ? d.to : d.from;
  const phone = telefoneDoJid(contato?.jid);

  const tipo = d.type ?? "";
  const media = midiaDoEvento(d);
  const text = TIPOS_DE_TEXTO.has(tipo)
    ? (d.message || d.data?.selected_title || d.data?.selected_display_text || "").trim()
    : "";

  return {
    phone,
    instanceId: (evento.sessionId ?? "").trim(),
    messageId: d.id || undefined,
    nome: (fromMe ? d.to?.name : d.from_name || d.from?.name) || undefined,
    fromMe,
    isGroup: d.is_group === true || /@g\.us$/i.test(d.to?.jid ?? "") || /@g\.us$/i.test(d.from?.jid ?? ""),
    participantPhone: d.participant || null,
    text,
    media,
  };
}
