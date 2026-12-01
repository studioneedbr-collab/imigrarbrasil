import { env } from "@/lib/env";
import { getRepository } from "@/lib/data";
import type { DapiInstancia } from "@/lib/domain/types";

// A D-API (d-api.cloud) é o gateway de WhatsApp desta operação.
//
// OS NOMES DOS CAMPOS vêm de antes dela e ficaram, porque são colunas do banco
// (tabela `zapi_instancias`) e renomear coluna em produção não compra nada:
//
//   instanceId  = o ID DA SESSÃO na D-API (ex.: "imigrarbrasil")
//   token       = a API KEY da sessão — vai no header `Authorization`, sem "Bearer"
//   clientToken = não é usado pela D-API; a coluna continua existindo e é ignorada
//
// Toda chamada é `{baseUrl}/api/v1/...` com o `sessionId` no corpo ou no caminho.

export interface DapiResolvedConfig {
  /** O ID da sessão na D-API. */
  instanceId: string;
  /** A API Key da sessão. */
  token: string;
  /** Sem uso na D-API. Fica para não quebrar quem lê a linha do banco. */
  clientToken: string;
  baseUrl: string;
  configured: boolean;
}

type StoredDapi = { instanceId?: string; token?: string; baseUrl?: string };

export const DAPI_BASE_URL = "https://api.d-api.cloud";

/**
 * Normaliza a Base URL para SÓ a origem (protocolo + host). É comum colar aqui a URL
 * completa do endpoint — o código monta o caminho sozinho, então qualquer path colado
 * quebraria tudo.
 *
 * ENDEREÇO DA Z-API VIRA O DA D-API. As instâncias cadastradas antes da troca têm
 * `https://api.z-api.io` gravado no banco; sem isto, a credencial nova seria enviada
 * para o provedor antigo.
 */
export function normalizeBaseUrl(raw?: string | null): string {
  if (!raw || !raw.trim()) return DAPI_BASE_URL;
  try {
    const u = new URL(raw.trim());
    if (/(^|\.)z-api\.io$/i.test(u.hostname)) return DAPI_BASE_URL;
    return `${u.protocol}//${u.host}`;
  } catch {
    return DAPI_BASE_URL;
  }
}

/** Os headers de toda chamada à D-API: a API Key crua em `Authorization`. */
export function dapiHeaders(cfg: Pick<DapiResolvedConfig, "token">): Record<string, string> {
  return { Authorization: cfg.token, "Content-Type": "application/json" };
}

/**
 * Fonte ÚNICA das credenciais da D-API quando não há instância cadastrada. Prioridade: o
 * que foi salvo no painel (Integrações → banco via getConfig "dapi"), com as variáveis de
 * ambiente como fallback/bootstrap.
 */
export async function getDapiConfig(): Promise<DapiResolvedConfig> {
  let stored: StoredDapi = {};
  try {
    stored = (await getRepository().getConfig<StoredDapi>("dapi")) ?? {};
  } catch {
    // Banco indisponível — segue só com o ENV.
  }
  const instanceId = stored.instanceId || env.dapiSessionId;
  const token = stored.token || env.dapiApiKey;
  const baseUrl = normalizeBaseUrl(stored.baseUrl);
  if (instanceId && token) return { instanceId, token, clientToken: "", baseUrl, configured: true };

  // SEM CREDENCIAL ÚNICA, VALE A INSTÂNCIA DE PRODUÇÃO. A credencial mora em dois lugares
  // (a única, de Integrações, e a de cada instância), e exigir que a mesma chave seja
  // digitada nos dois é pedir para um deles ficar para trás — com o painel dizendo
  // "desconectado" enquanto o atendimento funciona.
  try {
    const todas = await getRepository().listInstancias();
    const escolhida =
      todas.find((i) => i.ambiente === "producao" && i.ativo) ??
      todas.find((i) => i.ambiente === "producao") ??
      (todas.length === 1 ? todas[0] : undefined);
    if (escolhida) return configDaInstancia(escolhida);
  } catch {
    // Banco indisponível — segue sem.
  }
  return { instanceId, token, clientToken: "", baseUrl, configured: false };
}

/** O que a D-API devolve em `GET /api/v1/sessions/{id}`, na parte que interessa. */
interface SessaoDapi {
  session?: { status?: string; phoneNumber?: string | null; authData?: { phone?: string | null } | null };
  error?: string;
  message?: string;
}

export interface EstadoDaSessao {
  conectada: boolean;
  /** O número pareado, em dígitos. */
  telefone?: string;
  /** O que a D-API respondeu quando não está conectada. */
  erro?: string;
}

/**
 * O ESTADO REAL DE UMA SESSÃO NA D-API. Uma chamada só traz as duas respostas que o
 * painel precisa: está pareada, e em qual número. Falha de rede → desconectada (não
 * trava a tela).
 */
export async function estadoDaSessao(cfg: DapiResolvedConfig): Promise<EstadoDaSessao> {
  if (!cfg.configured) return { conectada: false };
  const res = await fetch(`${cfg.baseUrl}/api/v1/sessions/${encodeURIComponent(cfg.instanceId)}`, {
    headers: dapiHeaders(cfg),
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  const data = (await res.json().catch(() => ({}))) as SessaoDapi;
  const conectada = res.ok && data.session?.status === "connected";
  const telefone = data.session?.phoneNumber || data.session?.authData?.phone || undefined;
  if (conectada) return { conectada, telefone };
  const erro =
    data.error ??
    data.message ??
    (res.ok ? `A sessão está "${data.session?.status ?? "sem status"}" na D-API.` : `A D-API respondeu ${res.status}.`);
  return { conectada: false, telefone, erro };
}

/** Conexão REAL do WhatsApp (pareado?), para o indicador da barra de topo. */
export async function getDapiConnected(): Promise<boolean> {
  try {
    return (await estadoDaSessao(await getDapiConfig())).conectada;
  } catch {
    return false;
  }
}

/**
 * As credenciais de UMA instância, no formato que o envio espera.
 *
 * Com mais de uma instância cadastrada, `getDapiConfig()` deixa de ser a resposta certa
 * para "por onde eu mando": a resposta é a instância por onde a mensagem CHEGOU. Quem
 * responde por outro canal manda a mensagem do cliente de produção pelo número de teste.
 */
export function configDaInstancia(inst: DapiInstancia): DapiResolvedConfig {
  return {
    instanceId: inst.instanceId,
    token: inst.token,
    clientToken: "",
    baseUrl: normalizeBaseUrl(inst.baseUrl),
    configured: Boolean(inst.instanceId && inst.token),
  };
}

/**
 * PEDIR À D-API QUE RECONECTE ESTA INSTÂNCIA.
 *
 * O que isto faz de verdade é reiniciar a sessão do lado da D-API (o mesmo "Reiniciar
 * instância" do painel dela), sem perder o pareamento. Resolve o caso comum — sessão
 * travada — e NÃO resolve o outro: se o aparelho foi desvinculado, ninguém reconecta por
 * API, alguém precisa parear de novo no painel da D-API. A tela diz as duas coisas,
 * porque prometer religar e não religar é pior do que não ter o botão.
 */
export async function reconectarInstancia(
  inst: DapiInstancia,
): Promise<{ ok: boolean; detalhe: string }> {
  const cfg = configDaInstancia(inst);
  if (!cfg.configured) return { ok: false, detalhe: "Instância sem credencial configurada." };
  try {
    const res = await fetch(`${cfg.baseUrl}/api/v1/sessions/${encodeURIComponent(cfg.instanceId)}/connect`, {
      headers: dapiHeaders(cfg),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    if (!res.ok) {
      return { ok: false, detalhe: data.error ?? data.message ?? `A D-API respondeu ${res.status}.` };
    }
    return {
      ok: true,
      detalhe:
        "Pedido de reconexão enviado. Se em um minuto continuar desconectada, o aparelho foi desvinculado — é preciso parear de novo no painel da D-API.",
    };
  } catch (err) {
    console.error("[whatsapp/reconectar]", err instanceof Error ? err.message : err);
    return { ok: false, detalhe: "Não foi possível falar com a D-API." };
  }
}

/** Conexão real de UMA instância — a mesma consulta de sessão, por credencial. */
export async function conexaoDaInstancia(inst: DapiInstancia): Promise<boolean> {
  try {
    return (await estadoDaSessao(configDaInstancia(inst))).conectada;
  } catch {
    return false;
  }
}
