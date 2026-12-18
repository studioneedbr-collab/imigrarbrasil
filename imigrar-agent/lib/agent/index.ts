import { getRepository } from "@/lib/data";
import { getSystemPrompt, getTrainingConfig } from "@/lib/agent/system-prompt";
import { DEFAULT_IDENTITY, type MessageLength } from "@/lib/agent/training";
import { BLOCO_COM_RESPONSAVEL, TAMANHO_DA_MENSAGEM } from "@/lib/agent/desempate";
import { agenteContinuaComResponsavel } from "@/lib/crm/agente-na-transferencia";
import { conferirAtencao, instrucaoDeAtencao, mereceConferencia } from "@/lib/agent/atencao";
import { comoResponder, fezPergunta, garantirApresentacao, perguntasEmSequencia } from "@/lib/agent/conversa";
import { runAgent, type AgentTurn, type ToolCallTrace } from "@/lib/agent/runner";
import { computeLeadScore } from "@/lib/agent/lead-score";
import { executeTool } from "@/lib/agent/tools";
import { classifyRouting } from "@/lib/agent/routing-net";
import { avaliarImpasse } from "@/lib/agent/anti-loop";
import { CLIENTE_DA_CASA, PEDIDO_DE_CONFIRMACAO, PEDIU_HUMANO, PRAZO_CURTO, QUER_CONTRATAR, avaliarConfirmacao, avaliarTransferencia, confirmou } from "@/lib/agent/transfer-gate";
import { blocoDaConducao, conducaoDaOferta, ofertasSeguidas, semOfertaDeEncaminhamento } from "@/lib/agent/oferta-de-encaminhamento";
import { PERGUNTOU_SE_E_PESSOA, blocoDaTransparencia, garantirTransparencia } from "@/lib/agent/transparencia";
import { frasesForaDoIdioma, traduzirResposta } from "@/lib/agent/idioma-da-resposta";
import { revisarTurno } from "@/lib/agent/verificador-de-saida";
import { proximoAtendimento } from "@/lib/agent/expediente";
import { capturarDadosDoLead, qualificacaoFaltando } from "@/lib/agent/lead-capture";
import { promocaoDoAtendimento } from "@/lib/crm/promocao";
import { PERGUNTOU_O_NOME } from "@/lib/agent/triagem";
import { blocoMaterialPara, consultaDoTurno } from "@/lib/agent/rag";
import { buildIdiomaBlock, falaDaPessoa, registrarIdioma } from "@/lib/agent/idioma";
import { idiomaDaConversaOuModelo } from "@/lib/agent/idioma-modelo";
import { llmEmUso } from "@/lib/agent/llm";
import { nomeDoIdioma } from "@/lib/domain/idiomas";
import { mensagemDeEncaminhamento } from "@/lib/agent/mensagens-fixas";
import { conduzirComLlm, semNotaInterna } from "@/lib/agent/conducao";
import { faltaAbertura, lerAberturaComLlm, patchDaLeitura } from "@/lib/agent/leitura-da-ficha";
import { instrucaoDeReescrita, perguntasRepetidas, semAsPerguntasRepetidas } from "@/lib/agent/pergunta-repetida";
import { AGENT_TOOLS } from "@/lib/agent/tools";
import { BLOCO_PEDIU_SERVICO, deveFicarCalada, pediuServico, semNomeComoVocativo } from "@/lib/agent/enxuto";
import type { ConversationStatus, Lead, LeadSetor } from "@/lib/domain/types";

/**
 * Até quando ainda vale reescrever uma resposta com o modelo. O webhook tem 60 s para
 * tudo — espera do lote, leitura da ficha, resposta, envio —, e uma reescrita é outra
 * chamada inteira. Passado isto, a pergunta repetida é só retirada.
 */
const ORCAMENTO_PARA_REESCREVER_MS = 25_000;
/**
 * Quanto o turno pode esperar o modelo, contado do começo de `respondToConversation`. O
 * webhook já gastou ~3,5 s esperando o lote e ainda precisa enviar: 40 s aqui deixam a
 * função inteira abaixo dos 60 s da Vercel mesmo no pior caso.
 */
const PRAZO_DO_TURNO_MS = 40_000;
/** O mesmo prazo, contado da chegada ao webhook: deixa ~8 s para gravar e enviar. */
const PRAZO_DESDE_O_WEBHOOK_MS = 52_000;
/** Quanto a reescrita pode levar. Sem reserva e sem atendimento determinístico. */
const LIMITE_DA_REESCRITA_MS = 12_000;
/** Mais perguntas seguidas do que isto e a conversa virou interrogatório. */
const MAXIMO_DE_PERGUNTAS_SEGUIDAS = 3;
/** Em quantas mensagens da pessoa a abertura ainda é lida pelo modelo. */
const LEITURAS_DA_ABERTURA = 8;

export interface ProcessResult {
  /**
   * A agente decidiu NÃO responder: tudo o que a pessoa mandou foi "ok", "tá bom",
   * "obrigado", "fico no aguardo". Vem junto com `descartada` (nada gravado, nada
   * enviado). Ver lib/agent/enxuto.ts.
   */
  calada?: boolean;
  /**
   * A resposta foi escrita mas NÃO VALE MAIS: chegou mensagem nova da pessoa enquanto a
   * agente pensava. Nada foi gravado no histórico e nada deve ser enviado — quem responde
   * é o turno da mensagem mais nova, que lê tudo. Ver `aindaVale`.
   */
  descartada?: boolean;
  reply: string;
  toolCalls: ToolCallTrace[];
  status: string;
  buttons?: { id: string; label: string }[];
}

// Junta turnos consecutivos do mesmo autor num só — quando o cliente manda várias
// mensagens seguidas (WhatsApp), o histórico tem vários "user" em sequência, e tanto
// o DeepSeek quanto o engine determinístico preferem os papéis alternando.
function mergeConsecutive(turns: AgentTurn[]): AgentTurn[] {
  const out: AgentTurn[] = [];
  for (const t of turns) {
    const last = out[out.length - 1];
    if (last && last.role === t.role) last.content = `${last.content}\n${t.content}`;
    else out.push({ role: t.role, content: t.content });
  }
  return out;
}

const PRAZO_LABEL: Record<string, string> = {
  immediate: "imediato",
  short: "curto prazo",
  medium: "médio prazo",
  long: "longo prazo",
};

/**
 * O ESTADO DESTE TURNO, CURTO, PARA IR DEPOIS DO HISTÓRICO.
 *
 * As mesmas regras já estão no system prompt — mas lá elas são três linhas no meio de
 * ~20 mil tokens, e a regra geral ("ORDEM OBRIGATÓRIA DE ABERTURA: pergunte nome,
 * nacionalidade, onde está") pesava mais do que o fato de que ela já tinha respondido.
 * Aqui é a última coisa que o modelo lê antes de escrever.
 */
export function montarEstadoDoTurno(
  lead: Lead | null,
  emRajada: number,
  idioma?: string | null,
  /** Como responder a este turno (lib/agent/conversa.ts). Vem antes do resto. */
  instrucoes: string[] = [],
  /** O tamanho que a equipe escolheu na Identidade. */
  tamanho: MessageLength = DEFAULT_IDENTITY.messageLength,
): string {
  const onde =
    lead?.region ??
    (lead?.localizacao === "brasil" ? "no Brasil" : lead?.localizacao === "exterior" ? `no exterior${lead.paisExterior ? ` — ${lead.paisExterior}` : ""}` : null);
  const sabido = [
    lead?.contactName && `nome: ${lead.contactName}`,
    (lead?.nacionalidade ?? lead?.clientType) && `nacionalidade: ${lead?.nacionalidade ?? lead?.clientType}`,
    onde && `onde está agora: ${onde}`,
  ].filter(Boolean);
  return [
    "ESTADO DESTA CONVERSA — leia antes de responder.",
    ...instrucoes,
    sabido.length ? `Ela JÁ respondeu — ${sabido.join(" · ")}.` : "",
    "Não pergunte de novo, nem peça confirmação, de nada que ela já disse nesta conversa, esteja ou não na linha acima. Releia as mensagens dela antes de perguntar qualquer coisa.",
    emRajada > 1
      ? `As últimas ${emRajada} mensagens dela são UMA fala só: responda ao conjunto, numa mensagem só.`
      : "",
    // "No máximo uma", e não "uma": dita como obrigação, ela fazia toda mensagem terminar
    // em pergunta de ficha, mesmo quando a pessoa tinha perguntado outra coisa.
    "Pergunta é opcional: no máximo UMA, só sobre o que ainda não foi respondido, e só depois de responder a ela.",
    // As respostas de 900 caracteres que o time viu: num texto de 20 mil tokens, "seja
    // breve" perde para os exemplos longos. Aqui é a última coisa lida — e por isso diz o
    // tamanho que a EQUIPE escolheu: um número fixo vencia o da tela de treinar.
    TAMANHO_DA_MENSAGEM[tamanho],
    // Esta nota é em português e vai colada na fala dela: sem o idioma dito pelo nome, ela
    // puxaria a resposta para o português numa conversa em espanhol.
    idioma && idioma !== "pt" ? `Responda em ${nomeDoIdioma(idioma) ?? idioma}, o idioma dela.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Tudo que já se sabe do contato, destacado no system prompt para a Ana confirmar em vez
 * de reperguntar.
 *
 * Aqui isso pesa mais do que num atendimento comercial: quem chega assustado e tem que
 * repetir de onde veio, como entrou e o que já tentou, pela terceira vez, desiste. Ao
 * acrescentar uma pergunta nova à qualificação, acrescente o campo aqui também.
 *
 * Os campos são os da estrutura herdada, com a leitura deste domínio: `region` é onde a
 * pessoa está agora, `servicesInterested` é o que ela procura (visto, regularização,
 * refúgio...) e `clientType` guarda a nacionalidade quando ela é dita.
 */
export function buildDadosConhecidosBlock(lead: Lead | null): string {
  if (!lead) return "";

  // ─────────────────────────────────────────────────────────────────────────
  // A FICHA INTEIRA, e não os seis campos herdados.
  //
  // O bloco listava nome, nacionalidade (em `clientType`), região, serviços, urgência,
  // situação, empresa e e-mail — os campos da estrutura comercial que originou este
  // código. Só que a ficha deste produto cresceu: `nacionalidade`, `localizacao`,
  // `objetivo`, `modalidadeProvavel`, `intencao`, o sinal de prazo e a data confirmada
  // por um humano são campos PRÓPRIOS, e nenhum deles chegava aqui.
  //
  // O efeito era exatamente o que a tela promete que não acontece: a pessoa dizia que
  // recebeu multa, o atendente ligava, confirmava a data limite e gravava na ficha — e
  // na mensagem seguinte a Ana perguntava de novo se havia algum prazo. Quem está com
  // medo e repete a mesma resposta pela terceira vez desiste do atendimento.
  //
  // O QUE NÃO ENTRA: número de documento. `situacaoDocumental` e `contractDuration` já
  // vêm limpos por `semNumeroDeDocumento` (lib/agent/lead-capture.ts), e nada aqui
  // reintroduz CPF, passaporte ou protocolo no prompt.
  // ─────────────────────────────────────────────────────────────────────────
  const onde =
    lead.localizacao === "brasil"
      ? `no Brasil${lead.region ? ` — ${lead.region}` : ""}`
      : lead.localizacao === "exterior"
        ? `no exterior${lead.paisExterior ? ` — ${lead.paisExterior}` : ""}`
        : lead.region ?? null;

  const prazo = lead.prazoDataLimite
    ? `Prazo processual: data limite ${lead.prazoDataLimite} JÁ CONFIRMADA pelo time — não pergunte de novo e não recalcule`
    : lead.temPrazoCorrendo
      ? `Prazo processual: ${lead.prazoTipo ? PRAZO_TIPO_CONHECIDO[lead.prazoTipo] ?? "sinalizado" : "sinalizado"} — o time vai confirmar a data com ela; não calcule prazo`
      : null;

  const known = [
    lead.contactName && `Nome: ${lead.contactName}`,
    (lead.nacionalidade ?? lead.clientType) &&
      `Nacionalidade: ${lead.nacionalidade ?? lead.clientType}`,
    onde && `Onde está agora: ${onde}`,
    lead.objetivo && `O que ela quer conseguir: ${lead.objetivo}`,
    lead.servicesInterested?.length && `O que procura: ${lead.servicesInterested.join(", ")}`,
    lead.modalidadeProvavel && `Caminho provável (hipótese interna, não diga a ela): ${lead.modalidadeProvavel}`,
    lead.urgency && `Urgência: ${PRAZO_LABEL[lead.urgency] ?? lead.urgency}`,
    prazo,
    lead.relogioDoCaso && `O que pressiona o caso: ${lead.relogioDoCaso}`,
    lead.intencao && `Intenção declarada: ${INTENCAO_CONHECIDA[lead.intencao] ?? lead.intencao} — já perguntada, NÃO pergunte de novo`,
    lead.situacaoDocumental && `Situação documental: ${lead.situacaoDocumental}`,
    lead.contractDuration && `Como entrou / o que tem hoje: ${lead.contractDuration}`,
    lead.entradaControleMigratorio && "Entrou pelo controle migratório (ela contou)",
    lead.documentosPossui && `Documentos que tem: ${lead.documentosPossui}`,
    lead.documentosFaltantes && `Documentos que faltam: ${lead.documentosFaltantes}`,
    lead.vinculoFamiliarBrasil && `Vínculo familiar no Brasil: ${lead.vinculoFamiliarBrasil}`,
    lead.email && `E-mail: ${lead.email}`,
  ].filter(Boolean);
  if (!known.length) return "";
  // "USE", e não "confirme". O título dizia "confirme, NÃO pergunte de novo", e o modelo
  // obedecia à primeira metade: a pessoa escrevia "estou na Suíça" e a resposta era "só
  // para confirmar: você está na Suíça neste momento?". Pedir confirmação do que acabou
  // de ser dito É perguntar de novo — e é a frase que denuncia um robô que não leu.
  return `\n\n════════ DADOS JÁ CONHECIDOS DESTE CONTATO ════════\n${known.join(" · ")}\n\nREGRA: trate estes dados como FATO. NÃO pergunte de novo nenhum deles e NÃO peça confirmação ("só para confirmar...", "você está mesmo em...?"). Vale o mesmo para tudo o que ela já escreveu nesta conversa, mesmo que não esteja nesta lista: se ela disse a nacionalidade ou onde está, isso está respondido. Faça só a PRÓXIMA pergunta que ainda falta — uma por mensagem.`;
}

/** Rótulos legíveis para o prompt — o código interno não diz nada ao modelo. */
const PRAZO_TIPO_CONHECIDO: Record<string, string> = {
  multa: "multa migratória",
  indeferimento: "indeferimento",
  notificacao_saida: "notificação de saída",
  outro: "sinalizado",
};

const INTENCAO_CONHECIDA: Record<string, string> = {
  contratar: "quer que o escritório conduza",
  sozinho: "prefere tocar o processo sozinha",
  sem_condicoes: "declarou não ter condições de pagar",
};

// Bloco "AGORA": data e hora de Brasília + a saudação correta para este momento.
// O DeepSeek não sabe que horas são; sem isto ele espelha a saudação que a pessoa
// usou (ou chuta), e a Ana acaba dando "boa noite" às 9h da manhã — o que é ainda mais
// fácil de acontecer aqui, onde metade de quem escreve está em outro fuso.
export function buildAgoraBlock(now: Date): string {
  const fmt = (opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", ...opts }).format(now);
  const hora = Number(fmt({ hour: "2-digit", hourCycle: "h23" }));
  // A MADRUGADA É "BOA NOITE". O corte em `hora < 12` mandava dar bom dia à 1h da manhã —
  // e quem escreve de madrugada para uma assessoria de imigração é justamente quem está
  // sem dormir com um prazo correndo.
  const saudacao =
    hora < 5 ? "boa noite" : hora < 12 ? "bom dia" : hora < 18 ? "boa tarde" : "boa noite";
  const diaSemana = fmt({ weekday: "long" });
  const data = fmt({ day: "2-digit", month: "2-digit", year: "numeric" });
  const relogio = fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  // Seg–Sex 08h–18h. O dia da semana vem do fuso de Brasília, não do servidor: na Vercel
  // o processo roda em UTC, e às 22h de sexta no Rio o `getDay()` já dizia sábado.
  const { dentroDoExpediente, quando } = proximoAtendimento(now);

  return `\n\n════════ AGORA (horário de Brasília — use isto, não chute) ════════
Hoje é ${diaSemana}, ${data}, e agora são ${relogio}.
A saudação correta NESTE MOMENTO é "${saudacao}" — traduzida para o idioma da conversa. Se for cumprimentar, use essa e nenhuma outra.
NUNCA copie a saudação que a pessoa usou: ela pode escrever "boa noite" de manhã, ou a mensagem dela pode ter chegado horas atrás — e quem escreve de outro fuso erra isso o tempo todo. Quem manda é o relógio acima.
Só cumprimente na PRIMEIRA mensagem da conversa. No meio de um atendimento que já está rolando, "boa tarde" de novo entrega robô — vá direto ao assunto.
Estamos ${dentroDoExpediente ? "DENTRO" : "FORA"} do horário de atendimento humano (Seg a Sex, 9h às 18h; Sáb, 9h às 13h; domingo e feriado, só você).${
    dentroDoExpediente
      ? ""
      : `\nVocê continua atendendo normalmente: acolher e informar o que é informação geral não depende de ninguém estar no escritório, e quem escreve de madrugada costuma estar com medo justamente por isso.\nO que você NÃO faz é prometer retorno imediato de uma PESSOA: não há ninguém no escritório agora. Ao encaminhar para o time jurídico, diga que eles retornam ${quando} — com essas palavras, não "em instantes" nem "em até 30 minutos".`
  }`;
}

// Salva a mensagem do cliente e responde na sequência (simulador / caminho síncrono).
export async function processMessage({
  conversationId,
  userText,
  whatsappMessageId,
}: {
  conversationId: string;
  userText: string;
  /** Id da mensagem (Meta/D-API). Gravado para deduplicar reentregas do webhook. */
  whatsappMessageId?: string;
}): Promise<ProcessResult> {
  const repo = getRepository();
  await repo.addMessage(conversationId, "user", userText, whatsappMessageId);
  return respondToConversation(conversationId);
}

/**
 * Roda o agente sobre o histórico ATUAL da conversa e responde. Não adiciona a
 * mensagem do usuário — usado pelo webhook depois de AGRUPAR as mensagens do lote.
 *
 * MODO SOMBRA (`sombra: true`): o agente pensa igual, mas a resposta NÃO entra no
 * histórico da conversa e o status do ciclo de vida não muda. É a diferença entre gravar
 * um rascunho e mentir para o próprio agente: uma mensagem "assistant" gravada sem ter
 * sido enviada faz o turno seguinte acreditar que a pessoa já leu aquilo, e a partir daí
 * toda a conversa está apoiada numa coisa que não aconteceu. O rascunho é gravado pelo
 * chamador, em `rascunhos_agente`.
 */
export async function respondToConversation(
  conversationId: string,
  opts: {
    sombra?: boolean;
    /**
     * Perguntado logo antes de gravar a resposta: "esta resposta ainda é para a última
     * mensagem da pessoa?". O agrupamento do webhook só segura as mensagens que chegam
     * nos primeiros segundos; a que chega DEPOIS, enquanto o modelo escreve (5 a 30s),
     * disparava um segundo turno — e a pessoa recebia duas respostas seguidas, a primeira
     * escrita sem ter lido o que ela acabou de mandar ("estou na Suíça" respondido com
     * "você está no Brasil ou em Portugal?").
     */
    aindaVale?: () => Promise<boolean>;
    /**
     * ENSAIO QUE CONVERSA: a resposta é gravada (o próximo turno precisa dela), mas as
     * tools rodam em sombra — encaminhar não avisa o time, follow-up não é agendado. É o
     * que a bateria de testes usa; o simulador antigo rodava as tools de verdade.
     */
    ferramentasEmSombra?: boolean;
    /**
     * Quando a mensagem chegou ao webhook (epoch ms). O prazo do turno conta daqui: a
     * espera do lote, a transcrição e a leitura de documento já gastaram parte dos 60 s.
     */
    inicio?: number;
  } = {},
): Promise<ProcessResult> {
  const repo = getRepository();
  const inicioDoTurno = Date.now();

  // LEAD ENVIOU MENSAGEM: reabre se estava inativa (retomando do histórico, nunca do zero),
  // reativa se estava aguardando, e marca a atividade. Envolto em try/catch para que uma
  // coluna/constraint ausente (migration 008 ainda não aplicada) nunca derrube a resposta.
  // A conversa lida aqui é reaproveitada mais abaixo (idioma do contato) — sem isto seria
  // uma segunda ida ao banco por turno, em serverless, só para ler uma coluna.
  let convBefore: Awaited<ReturnType<typeof repo.getConversation>> = null;
  try {
    convBefore = await repo.getConversation(conversationId);
    if (convBefore) {
      if (convBefore.status === "inactive") {
        await repo.updateConversation(conversationId, {
          status: "active",
          followupSentAt: null,
          reopenedAt: new Date().toISOString(),
        });
      } else if (convBefore.status === "waiting") {
        await repo.updateConversationStatus(conversationId, "active");
      }
      await repo.updateLastMessageAt(conversationId);
    }
  } catch (err) {
    console.error("[agent] status (reabertura) falhou:", err instanceof Error ? err.message : err);
  }

  const rawMsgs = await repo.listMessages(conversationId);
  // As notas internas do sistema ("[sistema] Conversa encerrada por inatividade…") ficam no
  // histórico do painel, mas não vão ao modelo: gravadas como mensagem da agente, ele as
  // lia como algo que ELA disse à pessoa.
  const raw = rawMsgs
    .filter((m) => !(m.role === "assistant" && m.content.startsWith("[sistema]")))
    .map((m) => ({ role: m.role, content: m.content }));
  const history = mergeConsecutive(raw);
  let systemPrompt = await getSystemPrompt();

  // QUE HORAS SÃO: o modelo não tem noção de tempo. Sem este bloco ela dava "boa noite"
  // às 9h da manhã — porque copiava a saudação da última mensagem do cliente em vez de
  // olhar o relógio. O horário vai explícito, em Brasília, junto da saudação correta.
  systemPrompt += buildAgoraBlock(new Date());

  // Reinício após 24h: se a pessoa sumiu por mais de 24h e voltou, a Ana recomeça
  // a saudação (mas aproveita os dados já conhecidos para confirmar, não reperguntar).
  if (rawMsgs.length >= 2) {
    const last = new Date(rawMsgs[rawMsgs.length - 1].createdAt).getTime();
    const prev = new Date(rawMsgs[rawMsgs.length - 2].createdAt).getTime();
    if (last - prev > 24 * 3600 * 1000) {
      systemPrompt +=
        "\n\n════════ ATENÇÃO: esta pessoa está VOLTANDO após mais de 24h ════════\nCumprimente de novo, de forma curta e natural, NO IDIOMA DA CONVERSA, e retome de onde parou. Confirme o que já se sabe em vez de reperguntar — ela já contou a história dela uma vez.";
    }
  }

  // Nº de mensagens do cliente até aqui (usado pela rede de segurança de roteamento).
  // VÁRIAS MENSAGENS SEGUIDAS SÃO UMA FALA SÓ. No WhatsApp a pessoa quebra a frase
  // ("Sou português" / "Estou na Suíça"), e cada pedaço respondia uma pergunta diferente
  // da mensagem anterior. Lidas como turnos separados, o modelo respondia ao último
  // pedaço e reperguntava o que estava no primeiro.
  const ultimoAssistente = rawMsgs.map((m) => m.role).lastIndexOf("assistant");
  const emRajada = rawMsgs.slice(ultimoAssistente + 1).filter((m) => m.role === "user").length;
  if (emRajada > 1) {
    systemPrompt += `\n\n════════ ELA MANDOU ${emRajada} MENSAGENS SEGUIDAS ════════\nLeia todas juntas, como uma fala só: cada uma pode responder a uma parte diferente do que você perguntou. Aproveite TUDO o que elas dizem antes de perguntar qualquer coisa, e escreva UMA resposta só.`;
  }

  const userTurns = rawMsgs.filter((m) => m.role === "user").length;
  const lastUserText = [...rawMsgs].reverse().find((m) => m.role === "user")?.content ?? "";
  const allUserText = rawMsgs.filter((m) => m.role === "user").map((m) => m.content).join("  ");
  // A ÚLTIMA FALA DA ANA. Sobe para cá porque agora tem dois leitores: a captura do lead
  // (para ler o nome respondido seco) e o portão de confirmação, mais abaixo.
  const ultimaRespostaDoAgente =
    [...rawMsgs].reverse().find((m) => m.role === "assistant")?.content ?? "";

  // "OK", "TÁ BOM", "FICO NO AGUARDO": NÃO HÁ O QUE RESPONDER. Na conversa da Ivanete
  // (12/12) cada um desses virou mais um parágrafo ("agradeço sua paciência, estou
  // finalizando..."), oito vezes. Decidido antes do modelo: não custa chamada nenhuma.
  // A exceção é a pergunta de encaminhamento pendente — ali "ok" é o sim.
  {
    const ultimaDela = rawMsgs.map((m) => m.role).lastIndexOf("assistant");
    const falasDesdeEla = rawMsgs.slice(ultimaDela + 1).filter((m) => m.role === "user").map((m) => falaDaPessoa(m.content));
    if (
      deveFicarCalada({
        falasDeAgora: falasDesdeEla,
        ultimaRespostaDoAgente: ultimaRespostaDoAgente.startsWith("[sistema]") ? "" : ultimaRespostaDoAgente,
        pediuConfirmacao: PEDIDO_DE_CONFIRMACAO.test(ultimaRespostaDoAgente),
      })
    ) {
      console.log(`[agent] só concordância ("${falasDesdeEla.join(" / ").slice(0, 60)}"): sem resposta (conversa ${conversationId})`);
      // A reabertura lá em cima passou a conversa para "ativa"; sem resposta, ela continua
      // esperando a pessoa, como estava.
      if (!opts.sombra && convBefore && convBefore.status !== "active") {
        await repo.updateConversationStatus(conversationId, convBefore.status === "inactive" ? "waiting" : convBefore.status).catch(() => {});
      }
      return { reply: "", toolCalls: [], status: convBefore?.status ?? "waiting", descartada: true, calada: true };
    }
  }

  // O DOSSIÊ NÃO DEPENDE DO MODELO LEMBRAR DA TOOL. Quando o DeepSeek não chama
  // registrar_dados_lead — e ele esquece direto —, o painel ficava em "Coletando…"
  // enquanto a pessoa já tinha dito a nacionalidade, onde está e o que precisa. Aqui a
  // leitura é determinística (lib/agent/triagem.ts), roda a todo turno e só preenche o
  // que está vazio.
  let knownLead = await repo.getLeadByConversation(conversationId);
  try {
    const patch = capturarDadosDoLead(allUserText, knownLead, {
      perguntaDoAgente: ultimaRespostaDoAgente,
      mensagem: lastUserText,
    });
    if (patch) knownLead = await repo.upsertLead(conversationId, patch);
  } catch (err) {
    console.error("[agent] captura automática do lead falhou:", err instanceof Error ? err.message : err);
  }

  // A REGRA NÃO RECONHECEU? O MODELO LÊ. A lista de gentílicos e lugares deixa de fora
  // "Estou na Suíça", "Brasileiro" respondido seco, "moro em Madrid" — e campo vazio aqui
  // vira "falta descobrir a nacionalidade" no prompt, que faz o modelo perguntar de novo
  // o que a pessoa acabou de dizer. Só roda enquanto a abertura está incompleta, e em
  // sombra também: o rascunho precisa ser avaliado com a mesma ficha.
  // Com teto de turnos: quem nunca diz o nome (ou só manda "oi") não paga uma leitura a
  // mais em toda mensagem, para sempre.
  // E só com tempo: num turno que já gastou o prazo com áudio ou documento, a leitura
  // ficaria entre a resposta e o limite da Vercel.
  const tempoParaLer = !opts.inicio || Date.now() - opts.inicio < 25_000;
  if (faltaAbertura(knownLead) && userTurns <= LEITURAS_DA_ABERTURA && tempoParaLer) {
    try {
      const leitura = await lerAberturaComLlm(
        rawMsgs.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
        conversationId,
      );
      const patch = leitura ? patchDaLeitura(leitura, knownLead) : null;
      if (patch) knownLead = await repo.upsertLead(conversationId, patch);
    } catch (err) {
      console.error("[agent] leitura da abertura pelo modelo falhou:", err instanceof Error ? err.message : err);
    }
  }

  // Injeta o que já se sabe deste contato — a Ana confirma em vez de reperguntar.
  systemPrompt += buildDadosConhecidosBlock(knownLead);

  // IDIOMA. A regra de responder na língua de quem escreveu já é a REGRA ABSOLUTA 1 do
  // DeepSeek. O que ela não cobre é a MEMÓRIA: quem escreveu quatro mensagens em espanhol
  // e mandou só "ok" agora continua sendo atendido em espanhol, e o material oficial que
  // chega no prompt está todo em português. O idioma fica gravado no contato — é o mesmo
  // dado que o follow-up automático e o atendente humano do painel usam.
  // A conversa inteira, e não só a última mensagem: no WhatsApp quase toda mensagem é
  // curta demais para o detector decidir sozinha, e uma conversa inteira em espanhol
  // acabava atendida em português. Ver `idiomaDaConversa`.
  // E QUANDO A HEURÍSTICA NÃO CONHECE A LÍNGUA? Ela é escrita à mão e cobre o que este
  // atendimento mais vê. Alemão, italiano, turco, suaíli e wolof caíam em `undefined` —
  // a resposta do turno saía certa (é a REGRA ABSOLUTA 1 do prompt), mas o contato ficava
  // sem idioma gravado, e aí o follow-up automático saía em português e a fila mostrava o
  // chip vazio. Aí, e só aí, o modelo é consultado. Ver lib/agent/idioma-modelo.ts.
  // Só a fala da pessoa: o texto que o sistema escreve em volta de um arquivo é português
  // e virava o idioma da conversa. Ver `falaDaPessoa`.
  const falas = rawMsgs.filter((m) => m.role === "user").map((m) => falaDaPessoa(m.content)).filter(Boolean);
  const idiomaDetectado = await idiomaDaConversaOuModelo(
    falaDaPessoa(lastUserText),
    falas.join("  "),
    convBefore?.idioma,
    { conversationId, habilitado: Boolean(await llmEmUso()) },
  );
  systemPrompt += buildIdiomaBlock(idiomaDetectado ?? convBefore?.idioma);
  if (idiomaDetectado) await registrarIdioma(conversationId, idiomaDetectado);

  // FREIO DE ENCAMINHAMENTO — bem mais frouxo do que num atendimento comercial.
  //
  // Aqui o que segura é só o reflexo de despachar quem mandou um "oi": a primeira mensagem
  // sozinha não vira transbordo. Qualquer sinal do domínio (situação irregular, processo,
  // refúgio, risco, honorários, aflição) libera na hora, mesmo sem saber o nome de quem
  // fala — quem está com medo não se apresenta antes de pedir ajuda.
  const portao = avaliarTransferencia({
    userTurns,
    temNome: !!knownLead?.contactName,
    ultimaMensagem: lastUserText,
  });
  // CONFIRMAÇÃO PENDENTE. O outro lado do mesmo portão: aqui não se pergunta se já há
  // caso, e sim se a Ana pediu autorização para passar o contato e ainda não recebeu um
  // sim. Ver lib/agent/transfer-gate.ts — e a conversa da Lucía Fernández, em que "me llamo
  // Lucía Fernández, vivo en Boa Vista" foi lido como confirmação.
  const confirmacao = avaliarConfirmacao({
    ultimaRespostaDoAgente,
    ultimaMensagem: lastUserText,
    textoRecente: rawMsgs
      .filter((m) => m.role === "user")
      .slice(-3)
      .map((m) => m.content)
      .join("  "),
  });

  // QUANTAS VEZES SEGUIDAS ELA JÁ OFERECEU O ENCAMINHAMENTO. Ver oferta-de-encaminhamento.ts.
  const ofertas = ofertasSeguidas(
    rawMsgs.filter((m) => m.role === "assistant" && !m.content.startsWith("[sistema]")).map((m) => m.content),
  );

  if (agenteContinuaComResponsavel(convBefore)) systemPrompt += BLOCO_COM_RESPONSAVEL;

  const blockTools =
    portao.liberado && confirmacao.liberado ? undefined : ["transferir_para_humano"];

  // TRANSBORDO IMEDIATO — a regra que a equipe escreveu no painel, com o gatilho
  // determinístico. Sem este bloco o modelo seguia a entrevista e o teste de intenção com
  // quem já tinha dito "estou pronto" (27/11: nove "deseja que eu encaminhe?").
  const ultimasDela = rawMsgs.filter((m) => m.role === "user").slice(-3).map((m) => m.content).join("  ");
  // PEDIU LISTA, MODELO OU INSCRIÇÃO: é o serviço, e o serviço é do time jurídico.
  // Ver lib/agent/enxuto.ts — a conversa da Ivanete (12/12).
  const pediuOServico = pediuServico(ultimasDela) && !QUER_CONTRATAR.test(ultimasDela) && !CLIENTE_DA_CASA.test(ultimasDela);
  if (pediuOServico) systemPrompt += BLOCO_PEDIU_SERVICO;
  if (QUER_CONTRATAR.test(ultimasDela) || CLIENTE_DA_CASA.test(ultimasDela)) {
    systemPrompt += CLIENTE_DA_CASA.test(ultimasDela)
      ? `\n\n════════ ESTA PESSOA JÁ É CLIENTE DA IMIGRAR BRASIL ════════\nEla fala de boleto, parcela, pagamento ou do advogado que já cuida dela. NÃO faça triagem de lead novo (nome, nacionalidade, onde está) nem o teste de intenção. Responda o que ela perguntou, se for geral; o que for do processo ou do pagamento dela, diga que está passando agora para o responsável, e chame transferir_para_humano neste turno.`
      : `\n\n════════ TRANSBORDO IMEDIATO — ELA QUER CONTRATAR ════════\nEla disse que quer contratar, começar, pagar ou que está pronta. Não prolongue a triagem, não faça o teste de intenção e não pergunte se pode encaminhar. Se ainda não sabe o nome dela, pergunte só isso junto do aviso. Chame transferir_para_humano NESTE turno e diga, no idioma dela, que está passando o atendimento agora para a equipe que dá continuidade, com o que ela já contou.`;
  }

  // Repetir a pergunta UMA vez. Na segunda oferta sem resposta, quem fala é o bloco de
  // oferta já feita, mais abaixo — este mandaria repetir de novo.
  if (!confirmacao.liberado && ofertas < 2) {
    systemPrompt +=
      `\n\n════════ VOCÊ PEDIU CONFIRMAÇÃO E ELA AINDA NÃO DISSE SIM ════════\nA sua última mensagem perguntou se pode passar o contato dela. O que veio agora não é um sim — é outra coisa que ela quis contar. Resposta que não responde à pergunta não é confirmação, e silêncio sobre a pergunta muito menos.\nEntão: acolha o que ela acabou de dizer, aproveite o dado se ele serve para a ficha, e repita a pergunta uma vez, de leve, no fim da mensagem. NÃO encaminhe e, principalmente, NÃO escreva que já encaminhou nem que ela concordou — dizer que ela confirmou quando ela não confirmou é o tipo de frase que faz alguém parar de contar o que importa.\nSe aparecer prazo processual correndo ou risco à pessoa, aí você passa na hora, sem esperar resposta — e diz isso com todas as letras ("vou passar o seu caso agora"), nunca como se ela tivesse autorizado.`;
  }

  if (!portao.liberado) {
    // "Pergunte o que a pessoa precisa" SÓ se ela ainda não disse. Para quem abriu com
    // "sou português, estou na Suíça, quero me mudar", a ordem fixa fazia o modelo
    // perguntar o que ela acabara de contar — e, junto com a pergunta do nome, eram duas
    // perguntas obrigatórias na mesma mensagem. E a apresentação é só na primeira.
    const jaDisseOQuePrecisa = Boolean(knownLead?.servicesInterested?.length || knownLead?.objetivo?.trim());
    const oQueFazer = [
      userTurns <= 1 ? "Acolha e se apresente em uma linha, pelo seu nome." : "Acolha o que ela disse.",
      jaDisseOQuePrecisa
        ? "Ela já disse o que precisa: não pergunte de novo — siga para o próximo ponto que falta."
        : "Pergunte o que a pessoa precisa.",
    ].join(" ");
    systemPrompt +=
      `\n\n════════ ANTES DE ENCAMINHAR, ATENDA ════════\nEsta conversa ainda não tem nada que exija um advogado (${portao.motivo}). ${oQueFazer} Não diga que vai encaminhar e não prometa que "o time entra em contato" — ainda não há caso nenhum para encaminhar. Assim que aparecer caso concreto, prazo, irregularidade, refúgio ou pedido de valores, aí sim o encaminhamento é o certo.`;
  }

  // QUEM PROCURA EMPREGO NA PRÓPRIA IMIGRAR BRASIL. É raro, mas acontece — e a diferença
  // entre isso e "quero trabalhar no Brasil" (que é atendimento de imigração, não vaga) é
  // exatamente o que a rede de roteamento aprendeu a separar. Ver lib/agent/routing-net.ts.
  const pedeVaga = rawMsgs.some(
    (m) => m.role === "user" && classifyRouting(m.content)?.kind === "candidato",
  );
  if (pedeVaga) {
    systemPrompt += `\n\n════════ ESTA PESSOA PROCURA VAGA NA IMIGRAR BRASIL ════════\nIsto NÃO é atendimento de imigração — é candidatura a emprego aqui na assessoria. Atenda com o mesmo cuidado: pergunte o nome e a área em que ela atua, registre com registrar_dados_lead (setor "rh", stage "novo") sem avisar que está anotando, e diga que passa para quem cuida disso. Não prometa vaga, prazo nem retorno, e NÃO peça currículo por conta própria.\nCUIDADO PARA NÃO CONFUNDIR: quem diz "quero trabalhar no Brasil", "posso trabalhar com esse visto?" ou "preciso de autorização para trabalhar" está falando de IMIGRAÇÃO. Isso é atendimento normal seu, nunca vaga de emprego.`;
  }

  // ─── QUALIFICAÇÃO PARA O TIME JURÍDICO ───
  // O advogado que pegar esta conversa precisa saber de onde a pessoa é, onde ela está,
  // como entrou, o que quer e se há prazo. Este bloco diz, no turno em que a Ana está
  // decidindo o que responder, o que ainda falta — e insiste em UMA pergunta por vez,
  // porque a mesma lista perguntada de enfiada vira interrogatório com quem já chega com
  // medo de estar sendo fiscalizado.
  const setorLead = knownLead?.setor ?? "comercial";
  const faltaNaTriagem = qualificacaoFaltando(knownLead);
  // A rede de roteamento também é consultada aqui (e não só depois da resposta): quem
  // procura vaga na assessoria não recebe pergunta sobre nacionalidade e prazo de visto.
  const routed = classifyRouting(lastUserText);
  const ehAtendimentoMigratorio = setorLead === "comercial" && !pedeVaga && !routed;
  // O NOME É O PRIMEIRO DOS TRÊS DA ABERTURA — e era o último a ser perguntado.
  //
  // A lista abaixo dizia, com todas as letras, "isto NÃO é a ordem das perguntas". O
  // efeito prático era o relatado pelo time: a Ana entrevistava a pessoa inteira e só
  // pedia o nome no fim, quando o portão de encaminhamento (lib/agent/tools.ts) devolvia
  // "falta: o nome dela". Quem já contou a história inteira e recebe "e qual é mesmo o seu
  // nome?" entende, com razão, que ninguém estava lendo.
  //
  // A ordem da abertura (nome → nacionalidade → onde está) está na base de conhecimento
  // desde sempre. O que faltava era ela chegar até aqui, no turno em que a Ana decide o
  // que responder — dois blocos do MESMO prompt discordando é como uma regra escrita vira
  // regra ignorada.
  //
  // Pedir DUAS vezes é o outro erro, e ele não se conserta com prompt mais enfático: se a
  // pergunta já saiu e a pessoa não respondeu, ela não quer responder agora. Insistir com
  // quem chega com medo é o que faz alguém parar de escrever.
  const jaPerguntouONome = rawMsgs.some(
    (m) => m.role === "assistant" && PERGUNTOU_O_NOME.test(m.content),
  );
  // Com a pergunta de confirmação pendente, ela é a única pergunta do turno: pedir o nome
  // junto seriam duas perguntas obrigatórias, e o verificador de saída só deixa uma.
  const abrirPeloNome = !knownLead?.contactName && !jaPerguntouONome && confirmacao.liberado;
  if (ehAtendimentoMigratorio && userTurns >= 1) {
    systemPrompt += faltaNaTriagem.completo
      ? `\n\n════════ QUALIFICAÇÃO COMPLETA ════════\nVocê já sabe o que o time jurídico precisa para pegar este caso. Não pergunte mais nada de cadastro: ou você informa algo útil com o material oficial que tiver, ou encaminha (avisando e confirmando antes).`
      : `\n\n════════ O QUE O TIME JURÍDICO AINDA NÃO SABE ════════\nFalta descobrir: ${faltaNaTriagem.faltam.join(", ")}.\nESTA LISTA É UMA LEITURA AUTOMÁTICA E PODE ESTAR ATRASADA. Antes de perguntar qualquer item dela, releia a conversa: se ela já respondeu — mesmo com outras palavras, em outro idioma ou numa mensagem seca —, está respondido. Não pergunte de novo e não peça confirmação.\n${
          abrirPeloNome
            ? "O NOME VEM PRIMEIRO, e é a PRÓXIMA pergunta que você faz — nunca a última. Pergunte nesta mensagem, DEPOIS de responder ao que ela disse e antes de entrar no ramo da situação dela, com uma frase sua (\"com quem eu falo?\"). Perguntar o nome lá no fim, na hora de passar o caso, é o erro que este bloco existe para impedir. EXCEÇÃO: se ela acabou de descrever risco, prazo correndo ou pedir um advogado, acolha e encaminhe primeiro — o nome vem depois, e a ficha vai como estiver.\n"
            : ""
        }ISTO É PANO DE FUNDO, NÃO ROTEIRO: responder ao que ela acabou de dizer vem sempre antes de descobrir o próximo item. O resto NÃO é a ordem das perguntas nem uma lista para despejar: é o que você precisa saber ao longo da conversa. Faça UMA pergunta por vez, na ordem que a conversa pedir, aproveitando o que a pessoa já contou sozinha, e comente algo útil entre uma coisa e outra. Se ela não quiser responder alguma, siga em frente sem insistir — inclusive o nome, que você pergunta UMA vez.\nNão segure o encaminhamento por causa desta lista: caso concreto, prazo correndo, situação irregular ou risco vão para o time jurídico mesmo com a lista pela metade.`;
  }

  // PRAZO CURTO, OFERTA REPETIDA E NOME ANTES DA OFERTA — decididos no código, porque o
  // prompt já dizia as três coisas e o modelo não seguiu (teste de 02/12). Só o prazo
  // dito pela pessoa conta como urgente aqui: EMERGENCIA casa "Polícia Federal", que
  // aparece em metade das conversas sem ser risco nenhum.
  const conducao = conducaoDaOferta({
    urgente: PRAZO_CURTO.test(ultimasDela),
    transbordoDireto:
      QUER_CONTRATAR.test(ultimasDela) || CLIENTE_DA_CASA.test(ultimasDela) || PEDIU_HUMANO.test(lastUserText),
    disseSim: confirmou(lastUserText),
    ofertas,
    confirmacaoPendente: confirmacao.confirmacaoPendente,
    temNome: !!knownLead?.contactName,
    jaPerguntouONome,
    atendimentoMigratorio: ehAtendimentoMigratorio,
  });
  systemPrompt += blocoDaConducao(conducao);

  // ─── MATERIAL OFICIAL (RAG) ───
  // O bloco entra POR ÚLTIMO, logo antes da chamada: é o que o modelo mais precisa ter
  // fresco quando decide a resposta. A recuperação é determinística e roda a todo turno
  // — não depende de o modelo lembrar de chamar `buscar_material_oficial`, pelo mesmo
  // motivo que o dossiê do lead deixou de depender disso.
  //
  // Sem Supabase, sem provedor de embeddings ou sem trecho relevante, `blocoMaterialPara`
  // devolve "" e nada muda: a Ana diz que não tem a informação e encaminha, que é o
  // comportamento que o prompt já manda — e é o comportamento SEGURO.
  const mensagensDoCliente = rawMsgs.filter((m) => m.role === "user").map((m) => m.content);
  const blocoMaterial = await blocoMaterialPara(consultaDoTurno(mensagensDoCliente));
  systemPrompt += blocoMaterial;

  // QUEM ESTÁ FALANDO, e como responder a este turno. Ver lib/agent/conversa.ts.
  const identidade = (await getTrainingConfig().catch(() => null))?.identity;
  const nomeDaAgente = identidade?.agentName?.trim() || DEFAULT_IDENTITY.agentName;
  const empresa = identidade?.companyName?.trim() || DEFAULT_IDENTITY.companyName;
  // "VOCÊ É UM ROBÔ?" Ver lib/agent/transparencia.ts.
  const perguntouSeEPessoa = PERGUNTOU_SE_E_PESSOA.test(
    rawMsgs
      .slice(ultimoAssistente + 1)
      .filter((m) => m.role === "user")
      .map((m) => m.content)
      .join("\n"),
  );
  if (perguntouSeEPessoa) systemPrompt += blocoDaTransparencia(empresa);
  const respostasDela = raw.filter((m) => m.role === "assistant").map((m) => m.content);
  const primeiraResposta = respostasDela.length === 0;
  const falasDeAgora = rawMsgs
    .slice(ultimoAssistente + 1)
    .filter((m) => m.role === "user")
    .map((m) => falaDaPessoa(m.content));
  const estadoDoTurno = montarEstadoDoTurno(
    knownLead,
    emRajada,
    idiomaDetectado ?? convBefore?.idioma,
    comoResponder({
      primeira: primeiraResposta,
      nome: nomeDaAgente,
      empresa,
      perguntou: falasDeAgora.some(fezPergunta),
      emSequencia: perguntasEmSequencia(respostasDela),
    }),
    identidade?.messageLength,
  );
  const prazoDoTurno = opts.inicio ? opts.inicio + PRAZO_DESDE_O_WEBHOOK_MS : inicioDoTurno + PRAZO_DO_TURNO_MS;
  const { reply: rawReply, toolCalls, source } = await runAgent({
    prazo: prazoDoTurno,
    avisoDeEncaminhamento: mensagemDeEncaminhamento({
      setor: pedeVaga ? "rh" : (classifyRouting(lastUserText)?.setor ?? knownLead?.setor ?? "comercial"),
      idioma: idiomaDetectado ?? convBefore?.idioma,
      proximoRetorno: (() => {
        const j = proximoAtendimento(new Date());
        return j.dentroDoExpediente ? undefined : j.quando;
      })(),
    }),
    systemPrompt,
    estadoDoTurno,
    history,
    conversationId,
    blockTools,
    // O flag desce até `executeTool`. Sem isto ele parava aqui: a resposta não era gravada,
    // mas as tools rodavam para valer e o "ensaio" mandava WhatsApp para o advogado e
    // agendava follow-up para a pessoa.
    sombra: opts.sombra || opts.ferramentasEmSombra,
  });

  // Botões de resposta rápida (enviar_opcoes): a pergunta da tool vira uma mensagem
  // com botões. Usa a mensagem da tool como texto e ignora um reply redundante.
  let reply = rawReply;
  let buttons: { id: string; label: string }[] | undefined;
  const btnTool = toolCalls.find((t) => t.name === "enviar_opcoes");
  if (btnTool) {
    const inp = btnTool.input as { message?: string; opcoes?: unknown };
    const opts = Array.isArray(inp.opcoes) ? inp.opcoes.map(String).filter(Boolean).slice(0, 3) : [];
    if (opts.length) {
      buttons = opts.map((label, idx) => ({ id: String(idx + 1), label }));
      if (inp.message && inp.message.trim()) reply = inp.message.trim();
    }
  }

  const alreadyTransferred = toolCalls.some((t) => t.name === "transferir_para_humano");

  // CANDIDATO A VAGA — lado do CRM: mesmo que o modelo não chame tool nenhuma, a pessoa
  // entra no funil do RH. Antes ela respondia o e-mail do RH e o candidato sumia.
  const jaTemSetor = toolCalls.some(
    (t) => t.name === "registrar_dados_lead" && !!(t.input as { setor?: string })?.setor,
  );
  if (pedeVaga && !alreadyTransferred && !jaTemSetor) {
    const leadAtual = await repo.getLeadByConversation(conversationId).catch(() => null);
    // Não sequestra lead comercial nem de outro setor já definido.
    if (!leadAtual?.setor || leadAtual.setor === "rh") {
      await repo
        .upsertLead(conversationId, { setor: "rh", stage: leadAtual?.stage ?? "novo" })
        .catch((err) => console.error("[routing-net] candidato→rh:", err instanceof Error ? err.message : err));
    }
  }

  // TRAVOU REPETINDO A MESMA RESPOSTA: sinal de que ela esbarrou em algo que não sabe
  // resolver (uma pergunta que o material oficial não cobre, um caso que ela não deveria
  // estar conduzindo). Insistir na mesma mensagem é o pior desfecho possível — quem está
  // com prazo correndo lê isso como não estar sendo ouvido. Aqui a conversa é entregue a
  // uma pessoa, do SETOR desta conversa: mandar um candidato a vaga para o time jurídico
  // é pior do que não encaminhar nada.
  const respostasAnteriores = [...rawMsgs]
    .reverse()
    .filter((m) => m.role === "assistant")
    .map((m) => m.content);
  const setorDaConversa: LeadSetor = pedeVaga
    ? "rh"
    : (routed?.setor ?? knownLead?.setor ?? "comercial");
  const janela = proximoAtendimento(new Date());
  const impasse = avaliarImpasse({
    novaResposta: reply,
    respostasAnteriores,
    ultimaMensagemDoCliente: lastUserText,
    setor: setorDaConversa,
    fonte: source,
    jaTransferiu: toolCalls.some((t) => t.name === "transferir_para_humano"),
    faltamNoDossie: faltaNaTriagem.faltam,
    perguntasAoCliente: faltaNaTriagem.perguntas,
    proximoRetorno: janela.dentroDoExpediente ? undefined : janela.quando,
    idioma: idiomaDetectado ?? convBefore?.idioma,
    pediuServico: pediuOServico,
  });
  if (impasse?.acao === "encaminhar") {
    // O terceiro caminho até a tool — e o mais fácil de esquecer, porque não passa pelo
    // runner. Em sombra ele também não pode acordar ninguém.
    await executeTool(
      "transferir_para_humano",
      {
        conversation_id: conversationId,
        reason: impasse.motivo,
        summary: lastUserText,
        setor: impasse.setor,
        priority: impasse.priority,
      },
      { sombra: opts.sombra || opts.ferramentasEmSombra },
    ).catch((err) => console.error("[anti-loop] transferir:", err instanceof Error ? err.message : err));
    toolCalls.push({ name: "transferir_para_humano", input: { setor: impasse.setor, reason: impasse.motivo }, result: { ok: true, antiLoop: true } });
    reply = impasse.msg;
    buttons = undefined;
  } else if (impasse?.acao === "destravar") {
    // Nada é encaminhado: a mensagem sai pedindo o que falta, e a conversa continua com ela.
    console.log(`[anti-loop] ${impasse.motivo} (conversa ${conversationId})`);
    reply = impasse.msg;
    buttons = undefined;
  }

  // CHAMAR A TOOL NÃO É TER ENCAMINHADO. O portão de lib/agent/transfer-gate.ts recusa o
  // encaminhamento quando a conversa ainda não tem caso nenhum, e devolve `ok: false`.
  // Contar a CHAMADA marcava a conversa como "transferida" no painel sem ninguém ter sido
  // chamado: o atendente via um caso encaminhado que não existia no funil, e a Ana parava
  // de ser cobrada pelo atendimento que continuava só dela.
  //
  // Isto é lido ANTES de gravar a resposta porque o verificador de saída precisa saber o
  // FATO: uma mensagem que diz "já passei o seu caso" sem encaminhamento nenhum deixa
  // alguém aflito esperando um telefonema que ninguém agendou.
  const transferred = toolCalls.some(
    // `=== true`, e não `!== false`: a tool que lançou fica com `{ error }`, sem `ok`.
    (t) => t.name === "transferir_para_humano" && (t.result as { ok?: boolean })?.ok === true,
  );

  // A REESCRITA, usada pelas duas conferências abaixo. Direto no modelo escolhido, SEM o
  // runner: ele tentaria a reserva e o motor determinístico, cada um com mais 30 s.
  const turnoSimples = !transferred && toolCalls.every((t) => t.name === "registrar_dados_lead");
  const temTempo = () =>
    Date.now() - inicioDoTurno < ORCAMENTO_PARA_REESCREVER_MS &&
    prazoDoTurno - Date.now() > LIMITE_DA_REESCRITA_MS;
  const reescrever = async (instrucao: string): Promise<string | null> => {
    const llm = await llmEmUso();
    if (!llm) return null;
    const segunda = await conduzirComLlm({
      llm,
      systemPrompt,
      estadoDoTurno: `${estadoDoTurno}\n\n${instrucao}`,
      history,
      conversationId,
      blockTools: AGENT_TOOLS.map((t) => t.name),
      sombra: true,
      prazo: Math.min(prazoDoTurno, Date.now() + LIMITE_DA_REESCRITA_MS),
    });
    const texto = segunda.reply.trim();
    // "Desculpe, pode repetir?" é o que a condução devolve quando o modelo responde vazio.
    return texto.length >= 20 && texto !== "Desculpe, pode repetir?" ? texto : null;
  };

  // A RESPOSTA OUVIU A PESSOA? Ver lib/agent/atencao.ts. Só em turno simples (a reescrita
  // não sabe o que as tools fizeram) e com tempo de sobra; em qualquer falha, sai a
  // resposta original.
  const falaInteira = falasDeAgora.join("\n").trim();
  // Pedir confirmação para encaminhar não é interrogatório: é a pergunta que precisa sair.
  const virouInterrogatorio =
    perguntasEmSequencia([...respostasDela, reply]) > MAXIMO_DE_PERGUNTAS_SEGUIDAS && !PEDIDO_DE_CONFIRMACAO.test(reply);
  if (
    source !== "fallback" && !buttons && !impasse && turnoSimples && confirmacao.liberado && temTempo() &&
    (virouInterrogatorio || mereceConferencia(falaInteira))
  ) {
    try {
      const llm = await llmEmUso();
      const conferencia =
        llm && mereceConferencia(falaInteira)
          ? await conferirAtencao({ llm, ultimaDoAtendimento: ultimaRespostaDoAgente, fala: falaInteira, resposta: reply, conversationId })
          : null;
      const ignorou = conferencia?.aprovada === false;
      if (llm && (ignorou || virouInterrogatorio) && temTempo()) {
        const nova = await reescrever(
          instrucaoDeAtencao({ ignorado: ignorou ? conferencia.ignorado ?? "o que ela acabou de dizer" : null, interrogatorio: virouInterrogatorio }),
        );
        if (nova) {
          reply = nova;
          console.warn(`[atencao] reescrevi a resposta (${ignorou ? "ignorou a pessoa" : "interrogatório"}) — conversa ${conversationId}`);
        }
      }
    } catch (err) {
      console.error("[atencao] reescrita falhou:", err instanceof Error ? err.message : err);
    }
  }

  // PERGUNTOU DE NOVO O QUE ELA JÁ DISSE? Corrige antes de sair, em dois níveis.
  //
  // REESCREVER com o modelo só quando a primeira passada foi uma conversa simples: sem
  // encaminhamento, sem mensagem fixa do anti-loop e sem tool que trouxe informação
  // (material oficial). A reescrita vai sem tools e sem o resultado delas — se a primeira
  // passada encaminhou o caso, a segunda não sabe disso e escreveria uma resposta sem o
  // aviso, com o advogado já chamado e a pessoa sem saber. E só com tempo de sobra: é uma
  // segunda chamada com o prompt inteiro, e o webhook tem 60 segundos para tudo.
  //
  // Fora desses casos, ou se a reescrita falhar, a frase da pergunta repetida é RETIRADA
  // da resposta. Uma resposta sem a pergunta é melhor do que perguntar de novo.
  const repetidas = source !== "fallback" && !buttons && !impasse ? perguntasRepetidas(reply, knownLead) : [];
  if (repetidas.length && knownLead) {
    const original = reply;
    let caminho: "reescrita" | "pergunta retirada" | "não deu para corrigir" = "não deu para corrigir";
    try {
      if (!turnoSimples || !temTempo()) throw new Error("sem reescrita neste turno");
      const corrigida = await reescrever(instrucaoDeReescrita(repetidas, knownLead));
      if (corrigida && !perguntasRepetidas(corrigida, knownLead).length) {
        reply = corrigida;
        caminho = "reescrita";
      }
    } catch {
      // Sem reescrita: cai no corte abaixo.
    }
    if (reply === original) {
      reply = semAsPerguntasRepetidas(original, knownLead);
      if (reply !== original) caminho = "pergunta retirada";
    }
    console.warn(`[pergunta-repetida] corrigi a resposta (${repetidas.join(", ")}) — conversa ${conversationId}`);
    await repo
      .registrarEventoOperacao({
        tipo: "pergunta_repetida",
        conversationId,
        detalhe: `pergunta repetida (${repetidas.join(", ")}) — ${caminho}`,
      })
      .catch(() => {});
  }

  // ─── O VERIFICADOR DE SAÍDA ───
  //
  // A última leitura antes de a mensagem sair. Corta três coisas que o prompt proíbe e o
  // modelo escreve assim mesmo, sempre por gentileza: o parecer sobre a situação da
  // pessoa ("sua entrada ficou regular"), o anúncio de um encaminhamento que não houve, e
  // a promessa de enviar documento ("vou te mandar o orçamento") — que o agente não
  // produz — e o valor em dinheiro que não está no material oficial do turno (preço,
  // honorário, faixa). Ver lib/agent/verificador-de-saida.ts.

  // A NOTA INTERNA NÃO PODE SAIR. Ela vai colada na fala da pessoa, e um modelo que a
  // cita ("conforme a nota interna...") entrega o funcionamento do atendimento.
  reply = semNotaInterna(reply);

  const revisao = revisarTurno(reply, {
    idioma: idiomaDetectado ?? convBefore?.idioma,
    encaminhou: transferred,
    // A FONTE DO TURNO, para o corte de valor em dinheiro: o bloco do RAG que entrou no
    // prompt e o que a busca do próprio modelo devolveu. Um valor que não está aqui é
    // de memória — ou foi pedido por quem está do outro lado.
    materialOficial: [
      blocoMaterial,
      ...toolCalls
        .filter((t) => t.name === "buscar_material_oficial")
        .map((t) => JSON.stringify(t.result ?? "")),
    ].join("\n"),
  });
  if (revisao.cortes.length) {
    reply = revisao.texto;
    // O CORTE NÃO PODE SER SILENCIOSO. Ele salva aquela mensagem; o registro é o que
    // permite descobrir que o PROMPT está deixando isso passar com frequência — e prompt
    // que deixa passar parecer é defeito, não azar.
    console.warn(`[verificador] cortei ${revisao.cortes.length} frase(s) da resposta (conversa ${conversationId})`);
    await repo
      .registrarEventoOperacao({
        tipo: "parecer_barrado",
        conversationId,
        detalhe: revisao.cortes.join(" ⁄ ").slice(0, 500),
      })
      .catch(() => {
        // Registrar o corte não pode virar um segundo problema no meio do atendimento.
      });
  }

  // A OFERTA REPETIDA SAI. O bloco do prompt pediu para não repetir; se veio assim mesmo,
  // a frase da oferta é retirada. Nunca num turno que encaminhou: ali a frase é o aviso.
  if (conducao === "oferta_ja_feita" && !transferred && PEDIDO_DE_CONFIRMACAO.test(reply)) {
    const semOferta = semOfertaDeEncaminhamento(reply);
    if (semOferta !== reply) {
      reply = semOferta;
      console.warn(`[oferta] retirei a oferta de encaminhamento repetida (conversa ${conversationId})`);
    }
  }

  // A RESPOSTA INTEIRA NO IDIOMA DELA. Ver lib/agent/idioma-da-resposta.ts. Traduz (não
  // reescreve), então vale em qualquer turno — inclusive no que encaminhou. Só com tempo:
  // sem folga, sai a original, misturada, que ainda é melhor do que nada sair.
  const idiomaDaResposta = idiomaDetectado ?? convBefore?.idioma ?? null;
  const foraDoIdioma = frasesForaDoIdioma(reply, idiomaDaResposta);
  if (foraDoIdioma.length && idiomaDaResposta) {
    const folga = prazoDoTurno - Date.now();
    const llm = folga > 6_000 ? await llmEmUso().catch(() => null) : null;
    const traduzida = llm
      ? await traduzirResposta({
          llm,
          resposta: reply,
          idioma: idiomaDaResposta,
          conversationId,
          timeoutMs: Math.min(10_000, folga - 4_000),
        })
      : null;
    if (traduzida) reply = traduzida;
    console.warn(
      `[idioma] resposta com ${foraDoIdioma.length} frase(s) fora do idioma (${idiomaDaResposta}) — ${traduzida ? "traduzida" : "saiu como estava"} (conversa ${conversationId})`,
    );
  }

  // O NOME DELA NÃO ABRE TODA MENSAGEM ("Ivanete, ...", "Perfeito, Ivanete."). Só depois
  // da primeira: a saudação pelo nome é a da abertura. Ver lib/agent/enxuto.ts.
  if (!primeiraResposta && knownLead?.contactName) {
    const semVocativo = semNomeComoVocativo(reply, knownLead.contactName);
    if (semVocativo.trim().length >= 2) reply = semVocativo;
  }

  // A PRIMEIRA MENSAGEM DIZ O NOME, sempre. Depois do verificador, para nada o cortar.
  if (primeiraResposta) {
    reply = garantirApresentacao(reply, {
      nome: nomeDaAgente,
      empresa,
      idioma: idiomaDetectado ?? convBefore?.idioma,
    });
  }

  // PERGUNTOU SE É GENTE: a resposta diz que é uma assistente virtual, com todas as letras.
  if (perguntouSeEPessoa) {
    reply = garantirTransparencia(reply, { idioma: idiomaDaResposta, empresa });
  }

  // CHEGOU MENSAGEM NOVA ENQUANTO A AGENTE ESCREVIA: esta resposta não sai e não entra no
  // histórico — o turno da mensagem nova responde ao conjunto. Um encaminhamento já feito
  // é a exceção: ele aconteceu de verdade, e a pessoa precisa ser avisada dele.
  // O QUE MUDOU NA CONVERSA ENQUANTO A AGENTE ESCREVIA. Dois casos em que a resposta não
  // pode ser gravada nem enviada:
  //   · uma pessoa do time assumiu (pelo painel ou respondendo do celular do escritório) —
  //     a resposta não sai, e gravá-la deixava no histórico uma mensagem que o cliente
  //     nunca recebeu, com o status em "aguardando" e follow-up automático armado;
  //   · OUTRO TURNO encaminhou o caso — mandar esta resposta depois do aviso de
  //     encaminhamento fazia a pessoa receber uma pergunta de triagem e, pior, voltava o
  //     status para "aguardando": a agente reativava numa conversa que já era do time.
  const descartar = async (motivo: string): Promise<ProcessResult> => {
    console.log(`[agent] resposta descartada: ${motivo} (conversa ${conversationId})`);
    // O lembrete agendado NESTE turno foi escrito para uma resposta que não vai sair.
    // Só o deste turno: os agendados em turnos anteriores continuam valendo.
    for (const t of toolCalls) {
      const id = t.name === "agendar_followup" ? (t.result as { followup_id?: string } | undefined)?.followup_id : undefined;
      if (id) await repo.updateFollowupStatus(id, "cancelled").catch(() => {});
    }
    return { reply, toolCalls, status: convBefore?.status ?? "active", buttons, descartada: true };
  };
  if (!opts.sombra) {
    const agora = await repo.getConversation(conversationId).catch(() => null);
    if (agora?.assumedBy) return descartar("uma pessoa assumiu durante a geração");
    if (!transferred && agora?.status === "transferred" && convBefore?.status !== "transferred") {
      return descartar("outro turno encaminhou o caso durante a geração");
    }
  }
  if (!opts.sombra && !transferred && opts.aindaVale && !(await opts.aindaVale().catch(() => true))) {
    return descartar("chegou mensagem nova durante a geração");
  }

  if (!opts.sombra) await repo.addMessage(conversationId, "assistant", reply);
  const desqualificado = toolCalls.some(
    (t) => t.name === "registrar_dados_lead" && (t.input as { stage?: string })?.stage === "desqualificado",
  );
  // A ANA RESPONDEU: define o status do ciclo de vida da conversa.
  // transferência → transferida · desqualificado (engano/spam) → finalizada ·
  // caso contrário → aguardando resposta (o cron cuida do follow-up de 24h).
  const status: ConversationStatus = transferred
    ? "transferred"
    : desqualificado
      ? "finished"
      : "waiting";
  // try/catch: sem a migration 008 o CHECK antigo rejeitaria 'waiting';
  // isso não pode impedir a Ana de responder.
  try {
    // Em sombra nada disto acontece: a Ana não respondeu, então a conversa não passou a
    // "aguardando o cliente" e o relógio de última mensagem não se move.
    if (!opts.sombra) {
      await repo.updateConversationStatus(conversationId, status);
      await repo.updateLastMessageAt(conversationId);
    }
  } catch (err) {
    console.error("[agent] status (resposta) falhou:", err instanceof Error ? err.message : err);
  }
  const conv = await repo.getConversation(conversationId);

  // A FICHA DA TRIAGEM MORA NO LEAD, não em `notes`.
  //
  // Havia aqui um segundo classificador, que montava a ficha como texto e a escrevia em
  // `notes`. Ele era a solução de quem não tinha coluna para guardar o caso; agora existe
  // o modelo estruturado (migration 019) e ele é preenchido por `capturarDadosDoLead`,
  // logo no começo deste mesmo turno.
  //
  // Manter os dois era pior do que escolher: duas classificações da mesma conversa,
  // calculadas por regras diferentes, aparecendo lado a lado no painel — e a antiga
  // devolvia CURIOSO, DPU e FORA_ESCOPO por regex, que é justamente o que
  // lib/agent/classificacao.ts proíbe. Filtrar alguém por expressão regular descarta em
  // silêncio quem precisava de ajuda, e o prejuízo não aparece em métrica nenhuma.

  // Lead score + funil: computa o score e persiste na CONVERSA (antes ficava sempre 0
  // na lista de Conversas) e move o contato no Kanban para 'qualificado' quando o score
  // sobe. Sem isto o CRM não reagia ao atendimento.
  try {
    const msgs = await repo.listMessages(conversationId);
    const lead = await repo.getLeadByConversation(conversationId);
    const { score, verdict } = computeLeadScore({ messages: msgs, lead, conversation: conv });
    if (conv && conv.leadScore !== score) {
      await repo.updateConversation(conversationId, { leadScore: score });
    }
    if (lead) {
      // Não mexe em estágios "finais" definidos manualmente ou pela Ana
      // (desqualificado/perdido/ganho/transferido) — a automação não os sobrescreve.
      const terminal = ["desqualificado", "perdido", "ganho", "transferido"];
      let stage = lead.stage;
      // Sobe pelo VEREDITO, não por um número redondo: `score >= 45` promovia quem apenas
      // conversou bastante, e o motor agora só diz "qualificado"/"prioritário" quando há
      // caso descrito com intenção declarada ou prazo correndo.
      const promove = verdict === "qualificado" || verdict === "prioritario";
      if (!terminal.includes(lead.stage ?? "novo")) {
        if (promove && (!lead.stage || lead.stage === "novo")) stage = "qualificado";
      }

      // O quadro precisa saber disso. A regra mora em lib/crm/promocao.ts, com o porquê
      // de ela ser tão estreita — e é testada lá, longe do resto do agente.
      const atendimentoStatus = promocaoDoAtendimento({ lead, veredito: verdict }) ?? undefined;

      if (stage !== lead.stage || lead.score !== score || atendimentoStatus) {
        await repo.upsertLead(conversationId, {
          score,
          stage,
          ...(atendimentoStatus ? { atendimentoStatus } : {}),
        });
      }
    }
  } catch (err) {
    console.error("[agent] falha ao atualizar lead score/funil:", err instanceof Error ? err.message : err);
  }

  return { reply, toolCalls, status, buttons };
}
