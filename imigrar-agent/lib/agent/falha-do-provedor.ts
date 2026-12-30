// QUANDO O PROVEDOR FALHA: O MOTIVO, A TROCA E O ALARME.
//
// De 22/12 a 29/12/2026 a OpenAI recusou TODAS as chamadas com HTTP 429 — a conta da API
// estava sem crédito. Três coisas deixaram isso passar uma semana:
//
//   1. O registro guardava só "HTTP 429". O corpo dizia "insufficient_quota", e era a
//      única parte que dizia o que fazer.
//   2. Só a conversa trocava para o DeepSeek. Leitura da ficha, classificação, idioma e
//      follow-up insistiam na OpenAI a cada mensagem e seguiam sem.
//   3. O painel conferia a OpenAI perguntando se o modelo existe — e isso responde 200
//      sem crédito nenhum. A faixa vermelha nunca acendeu.
//
// Este módulo cuida dos três. Nada aqui pode derrubar a chamada que está observando.

import type { ChamadaLlm } from "@/lib/domain/types";

const MOTIVOS = new WeakMap<Response, string>();

/**
 * Lê o corpo de uma resposta com erro e guarda o motivo. Devolve uma resposta equivalente,
 * com o corpo intacto, para quem chamou ler como sempre leu.
 */
export async function comMotivo(res: Response): Promise<Response> {
  if (res.ok) return res;
  let texto = "";
  try {
    texto = await res.text();
  } catch {
    // corpo ilegível: fica só o status
  }
  const copia = new Response(texto, { status: res.status, statusText: res.statusText, headers: res.headers });
  MOTIVOS.set(copia, montarMotivo(res.status, texto));
  return copia;
}

export function montarMotivo(status: number, corpo: string): string {
  let detalhe = "";
  try {
    const j = JSON.parse(corpo) as { error?: { code?: unknown; type?: unknown; message?: unknown } | string };
    const e = j.error;
    if (typeof e === "string") detalhe = e;
    else if (e) {
      const codigo = typeof e.code === "string" ? e.code : typeof e.type === "string" ? e.type : "";
      const msg = typeof e.message === "string" ? e.message : "";
      detalhe = [codigo, msg].filter(Boolean).join(": ");
    }
  } catch {
    detalhe = corpo.trim();
  }
  detalhe = detalhe.replace(/\s+/g, " ").slice(0, 300);
  return detalhe ? `HTTP ${status} · ${detalhe}` : `HTTP ${status}`;
}

/** O texto que vai para o registro da chamada: o motivo lido ou, sem ele, o status. */
export function motivoDaFalha(res: Response): string {
  return MOTIVOS.get(res) ?? `HTTP ${res.status}`;
}

/** O erro é de conta (crédito, saldo, cobrança), e não da mensagem? */
export function ehFaltaDeCredito(erro: string | null | undefined): boolean {
  return /insufficient_quota|exceeded your current quota|insufficient balance|billing|HTTP 402/i.test(erro ?? "");
}

// ─────────────────────────────────────────────────────────────────────────────
// A TROCA AUTOMÁTICA.
//
// O provedor escolhido no painel continua sendo o escolhido. Quando as últimas chamadas
// dele falharam todas, as chamadas seguintes vão direto para o outro, por um tempo. Depois
// desse tempo, uma chamada tenta o escolhido de novo: se ele voltou, tudo volta sozinho.
// ─────────────────────────────────────────────────────────────────────────────

/** Quantas falhas seguidas, sem nenhum sucesso no meio, tiram o provedor da frente. */
export const FALHAS_PARA_TROCAR = 3;
/** Por quanto tempo depois da última falha ele fica atrás. */
export const MINUTOS_FORA = 10;

/**
 * O provedor está fora? Recebe as chamadas dele, da mais recente para a mais antiga.
 */
export function provedorFora(recentes: Pick<ChamadaLlm, "ok" | "criadoEm">[], agora: Date = new Date()): boolean {
  const ultimas = recentes.slice(0, FALHAS_PARA_TROCAR);
  if (ultimas.length < FALHAS_PARA_TROCAR || ultimas.some((c) => c.ok)) return false;
  const ultima = Date.parse(ultimas[0].criadoEm);
  return Number.isFinite(ultima) && agora.getTime() - ultima < MINUTOS_FORA * 60_000;
}

/**
 * A conta do provedor está sem crédito? Olha as chamadas recentes dele (da mais recente
 * para a mais antiga) e devolve desde quando, ou null.
 *
 * Um 429 isolado é excesso de pedidos. 429 em todas as últimas chamadas, num volume pequeno
 * como o deste atendimento, é conta sem crédito — e os registros antigos só têm "HTTP 429".
 */
export function semCreditoDesde(recentes: Pick<ChamadaLlm, "ok" | "erro" | "criadoEm">[]): string | null {
  const ultimas = recentes.slice(0, FALHAS_PARA_TROCAR);
  if (ultimas.length < FALHAS_PARA_TROCAR) return null;
  const deConta = (c: Pick<ChamadaLlm, "ok" | "erro">) => !c.ok && (ehFaltaDeCredito(c.erro) || /^HTTP 429\b/.test(c.erro ?? ""));
  if (!ultimas.every(deConta)) return null;
  // Desde a primeira falha da sequência atual.
  let desde = ultimas[0].criadoEm;
  for (const c of recentes) {
    if (!deConta(c)) break;
    desde = c.criadoEm;
  }
  return desde;
}

const CACHE_MS = 60_000;
const cache = new Map<string, { em: number; chamadas: ChamadaLlm[] }>();

/** As últimas chamadas de um provedor, com cache curto. Falha de leitura devolve []. */
export async function chamadasRecentes(provedor: string, limite = 20): Promise<ChamadaLlm[]> {
  const agora = Date.now();
  const guardado = cache.get(provedor);
  if (guardado && agora - guardado.em < CACHE_MS) return guardado.chamadas;
  try {
    const { getRepository } = await import("@/lib/data");
    const chamadas = await getRepository().listChamadasLlm({ provedor, limit: limite });
    cache.set(provedor, { em: agora, chamadas });
    return chamadas;
  } catch {
    return [];
  }
}

/** Para os testes: esquece o que leu. */
export function esquecerChamadasRecentes(): void {
  cache.clear();
}
