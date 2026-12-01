import { dapiHeaders, getDapiConfig, type DapiResolvedConfig } from "./config";

// POR ONDE ESTA MENSAGEM SAI.
//
// Todo envio aceita uma configuração explícita. Com mais de uma instância D-API
// cadastrada, "a config do sistema" deixou de ser uma resposta: a mensagem tem de sair
// pelo mesmo número por onde a conversa entrou. Sem o parâmetro, cai na config única de
// sempre — que continua correta para quem tem uma instância só.
type Canal = DapiResolvedConfig | undefined;
const resolverCanal = async (canal: Canal): Promise<DapiResolvedConfig> => canal ?? (await getDapiConfig());

// Envio via D-API: POST {baseUrl}/api/v1/<caminho>, com a API Key no header
// `Authorization` e o `sessionId` no corpo. As credenciais vêm da instância da conversa
// ou de getDapiConfig() (painel → banco, com ENV de fallback).
async function dapiPost(cfg: DapiResolvedConfig, path: string, body: Record<string, unknown>): Promise<Response> {
  return fetch(`${cfg.baseUrl}/api/v1/${path}`, {
    method: "POST",
    headers: dapiHeaders(cfg),
    body: JSON.stringify({ sessionId: cfg.instanceId, ...body }),
  });
}

// A D-API espera o telefone em dígitos (DDI+DDD+número, ex.: 5521999999999), sem "+".
function normalizePhone(to: string): string {
  return (to || "").replace(/\D/g, "");
}

// O WhatsApp usa *UM* asterisco para negrito; o LLM emite markdown com ** (dois).
// Sem isto, o cliente vê os "**" literais. Converte ** → * e remove ### de títulos.
function toWhatsappFormat(text: string): string {
  return (text || "")
    .replace(/\*\*(.+?)\*\*/g, "*$1*") // **negrito** → *negrito*
    .replace(/^\s{0,3}#{1,6}\s+/gm, "") // remove "### Título" de markdown
    .replace(/^\s{0,3}[-*]\s+/gm, "• ") // itens de lista "- x" / "* x" → "• x"
    .replace(/\s+[—–]\s+/g, ", ") // travessão espaçado " — " vira ", " (cara de IA)
    .replace(/[—–]/g, "-"); // qualquer travessão/en-dash restante vira hífen simples
}

export async function sendMessage(to: string, text: string, canal?: Canal): Promise<void> {
  const cfg = await resolverCanal(canal);
  if (!cfg.configured) {
    // Em dev mostra a mensagem inteira; em produção só o tamanho — o texto
    // contém dados do cliente e não deve ir para os logs (LGPD).
    console.log(
      process.env.NODE_ENV === "production"
        ? `[whatsapp:sim] -> ${to}: (${text.length} caracteres)`
        : `[whatsapp:sim] -> ${to}: ${text}`,
    );
    return;
  }
  // "digitando…" por alguns segundos antes de enviar — dá um ritmo humano. Escala com o
  // tamanho do texto (1–5s). É cortesia: se a D-API recusar a presença, a mensagem sai
  // do mesmo jeito, só sem a espera.
  const message = toWhatsappFormat(text);
  const phone = normalizePhone(to);
  const esperaMs = Math.min(5, Math.max(1, Math.round(message.length / 90))) * 1000;
  const digitando = await dapiPost(cfg, "chats/presence", { to: phone, presence: "typing", durationMs: esperaMs })
    .then((r) => r.ok)
    .catch(() => false);
  if (digitando) await new Promise((r) => setTimeout(r, esperaMs));

  const res = await dapiPost(cfg, "messages/send/text", { to: phone, text: message });
  if (!res.ok) throw new Error(`D-API send/text failed: ${res.status} ${await res.text()}`);
}

// Envia uma pergunta com opções de resposta rápida (máx 3), como lista numerada em texto.
//
// Botão de verdade não existe aqui de propósito: numa conexão por pareamento o WhatsApp
// deixa de desenhar o botão em parte dos aparelhos sem avisar ninguém, e a pessoa recebe
// a pergunta sem as opções. A lista numerada chega sempre.
export async function sendButtons(
  to: string,
  message: string,
  buttons: { id: string; label: string }[],
  canal?: Canal,
): Promise<void> {
  const opts = buttons.slice(0, 3);
  await sendMessage(to, `${message}\n\n${opts.map((b, i) => `${i + 1}. ${b.label}`).join("\n")}`, canal);
}

export async function sendDocument(to: string, link: string, filename: string, canal?: Canal): Promise<void> {
  const cfg = await resolverCanal(canal);
  if (!cfg.configured) {
    console.log(`[whatsapp:sim] -> ${to}: [doc] ${filename}`);
    return;
  }
  // A D-API baixa o arquivo do link e entrega com o nome que vai em `fileName`.
  const res = await dapiPost(cfg, "messages/send/document", {
    to: normalizePhone(to),
    document: link,
    fileName: filename,
  });
  if (!res.ok) throw new Error(`D-API send/document failed: ${res.status} ${await res.text()}`);
}
