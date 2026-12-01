// UM EVENTO DA D-API, COMO ELE CHEGA AO WEBHOOK.
//
// Os testes descrevem a mensagem pelo que importa (de quem, por qual sessão, o texto) e
// este arquivo veste isso no envelope real da D-API. Assim o formato do provedor fica
// escrito num lugar só — o mesmo raciocínio de lib/whatsapp/webhook-dapi.ts.

export interface MensagemDeTeste {
  /** O ID da sessão na D-API — o `instanceId` da instância cadastrada. */
  instanceId?: string;
  /** O telefone do CONTATO, em dígitos. */
  phone?: string;
  senderName?: string;
  messageId?: string;
  text?: string;
  /** Escrita no celular do escritório, e não pelo contato. */
  fromMe?: boolean;
  /** Enviada pela API (a agente, o painel): a D-API avisa por `messages.sent`. */
  pelaApi?: boolean;
  type?: string;
  mediaUrl?: string;
  mime?: string;
  filename?: string;
  isGroup?: boolean;
}

const DA_CASA = "5511900000000@s.whatsapp.net";

export function eventoDapi(m: MensagemDeTeste = {}): Record<string, unknown> {
  const contato = m.phone ? (m.phone.includes("@") ? m.phone : `${m.phone}@s.whatsapp.net`) : "";
  const fromMe = Boolean(m.fromMe || m.pelaApi);
  return {
    event: m.pelaApi ? "messages.sent" : "messages.received",
    sessionId: m.instanceId ?? "",
    timestamp: new Date().toISOString(),
    traceId: "teste",
    data: {
      id: m.messageId ?? "",
      type: m.type ?? "text",
      message: m.text ?? "",
      timestamp: Date.now(),
      fromMe,
      isMetaAI: false,
      is_group: Boolean(m.isGroup),
      group_name: "",
      from_name: fromMe ? "" : (m.senderName ?? ""),
      from: fromMe ? { jid: DA_CASA, lid: "", name: "" } : { jid: contato, lid: "", name: m.senderName ?? "" },
      to: fromMe ? { jid: contato, name: m.senderName ?? "" } : { jid: DA_CASA, name: "" },
      media_url: m.mediaUrl ?? null,
      ...(m.mediaUrl ? { media_data: { url: m.mediaUrl, mimetype: m.mime ?? "", filename: m.filename } } : {}),
    },
  };
}
