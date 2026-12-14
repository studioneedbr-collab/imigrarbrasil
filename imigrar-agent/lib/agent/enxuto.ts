// CONVERSA ENXUTA — o que o Walter pediu depois de ler a conversa da Ivanete (12/12).
//
// Naquele atendimento a agente:
//   · respondeu a cada "ok", "certo", "tá bom", "fico no aguardo" com mais um parágrafo
//     ("Ivanete, agradeço sua paciência, estou finalizando...") — oito vezes seguidas;
//   · começou quase toda mensagem pelo nome da pessoa;
//   · prometeu montar uma lista de instituições e escolas da Paraíba e um modelo de
//     carta-convite. Isso é trabalho do serviço, que é pago, e ela não produz nada disso:
//     a pessoa ficou esperando uma lista que só a equipe podia mandar;
//   · terminou toda resposta oferecendo mais uma ajuda ("se quiser, posso..."), o que
//     puxava um "sim" e mais um parágrafo.
//
// O prompt já pedia mensagens curtas e já proibia prometer envio. Como nas outras redes
// deste diretório, o que o prompt não segura é decidido aqui, no código.

const sem = (s: string) =>
  (s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

// ─── "OK" NÃO PEDE RESPOSTA ───

/** Palavras de quem só está acusando o recebimento, agradecendo ou esperando. */
const CONCORDA = new Set([
  // pt
  "ok", "okk", "okay", "oki", "certo", "beleza", "blz", "bele", "entendi", "entendido",
  "combinado", "perfeito", "otimo", "show", "joia", "massa", "valeu", "vlw", "obrigado",
  "obrigada", "obrigadu", "obg", "brigado", "brigada", "grato", "grata", "agradeco",
  "aguardo", "aguardando", "aguarda", "aguardar", "esperando", "espero", "esperar",
  "kk", "kkk", "kkkk", "kkkkk", "rs", "rsrs", "haha", "hahaha", "amem",
  // es / en / fr
  "gracias", "vale", "listo", "entendido", "perfecto", "thanks", "thank", "thx", "fine",
  "great", "merci", "daccord",
]);

/** Palavras que podem acompanhar o "ok" sem acrescentar pedido nenhum. */
const ACOMPANHA = new Set([
  "ta", "tá", "bom", "bem", "tudo", "entao", "viu", "mesmo", "so", "eu", "fico", "no",
  "na", "a", "o", "de", "pelo", "pela", "por", "muito", "muita", "mt", "mto", "deus",
  "abencoe", "te", "lhe", "vou", "estou", "to", "tô", "aqui", "ai", "e", "sim", "you",
  "much", "very", "so", "muchas", "muy", "bien", "ok", "obrigado", "tranquilo", "tranquila",
  "atencao", "acordo", "senhor", "senhora", "dr", "doutor", "doutora",
]);

/**
 * A fala inteira é só "ok / tá bom / obrigado / fico no aguardo"?
 *
 * "Sim" e "não" sozinhos NÃO entram: são resposta a uma pergunta, e quem respondeu espera
 * a continuação. Emoji sozinho (👍, 🙏) entra: é o "ok" de quem não digita.
 */
export function soConcordou(fala: string): boolean {
  const t = sem(fala).trim();
  if (!t) return false;
  const palavras = t.replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  if (palavras.length === 0) return /^[\p{Extended_Pictographic}\s‍️]+$/u.test(fala.trim());
  if (palavras.length > 8 || t.includes("?")) return false;
  // "tá bom", "tudo bem", "de acordo": a concordância está na expressão, não numa palavra.
  const expressao = /\b(ta|esta|tudo|muy|todo)\s+(bom|bem|certo|bien)\b|\bde acordo\b/.test(palavras.join(" "));
  if (!expressao && !palavras.some((p) => CONCORDA.has(p) || /^k{2,}$/.test(p) || /^(ha){2,}$/.test(p))) return false;
  return palavras.every((p) => CONCORDA.has(p) || ACOMPANHA.has(p) || /^k{2,}$/.test(p) || /^(ha){2,}$/.test(p));
}

/**
 * A agente fica calada neste turno?
 *
 * Fica quando tudo o que chegou desde a última mensagem dela é concordância. NÃO fica:
 *   · antes de ela ter dito qualquer coisa (o "ok" é a primeira mensagem da conversa);
 *   · quando a última mensagem dela pediu autorização para passar o caso — aí "ok" é o
 *     sim, e é ele que leva a pessoa ao time jurídico.
 */
export function deveFicarCalada(p: {
  falasDeAgora: string[];
  ultimaRespostaDoAgente: string;
  pediuConfirmacao: boolean;
}): boolean {
  if (!p.ultimaRespostaDoAgente.trim()) return false;
  if (p.pediuConfirmacao) return false;
  const falas = p.falasDeAgora.map((f) => f.trim()).filter(Boolean);
  return falas.length > 0 && falas.every(soConcordou);
}

// ─── O NOME DA PESSOA NO COMEÇO DE TODA MENSAGEM ───

function escapar(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const maiuscula = (s: string) => s.replace(/^(\s*)(\p{Ll})/u, (_, a, b) => a + b.toUpperCase());

/**
 * Tira o nome usado como vocativo ("Ivanete, ...", "Perfeito, Ivanete.", "..., Ivanete.").
 * O nome no meio da frase, como sujeito ou objeto, fica: ali ele diz alguma coisa.
 * Vale a partir da segunda mensagem — a saudação pelo nome é a da abertura.
 */
export function semNomeComoVocativo(texto: string, nomeCompleto: string | null | undefined): string {
  const primeiro = (nomeCompleto ?? "").trim().split(/\s+/)[0];
  if (!primeiro || primeiro.length < 2) return texto;
  const n = escapar(primeiro);
  let t = texto;
  // "Ivanete, estou..." no começo da mensagem ou de uma frase.
  t = t.replace(new RegExp(`(^|[.!?]\\s+|\\n\\s*)${n}\\s*[,!]\\s*(\\p{L})`, "giu"), (_, antes, letra) => antes + letra.toUpperCase());
  // "Perfeito, Ivanete." / "Agradeço, Ivanete!" / "Olá, Ivanete," — o vocativo depois da vírgula.
  t = t.replace(new RegExp(`,\\s*${n}(?=\\s*[.!?,;:]|\\s*$)`, "giu"), "");
  // "Ivanete." sozinho numa frase.
  t = t.replace(new RegExp(`(^|[.!?]\\s+)${n}\\s*[.!]\\s*`, "giu"), "$1");
  return maiuscula(t.replace(/^\s+/, "")).replace(/\s+([,.!?])/g, "$1");
}

// ─── PEDIU UM TRABALHO DO SERVIÇO ───

/**
 * A pessoa pediu algo que só existe contratando: a lista de instituições ou escolas, o
 * nome ou o telefone delas, um modelo de carta, que façam a inscrição por ela.
 * Escrito para os erros de digitação reais ("estituição", "intituicao", "escrição").
 */
export const PEDE_SERVICO =
  /\b(qual|quais|nome|nomes|lista|telefone|numero|contato|contatos|manda|mande|envia|envie|passa|me passa|indica|indique)\b[^.?!\n]{0,40}\b\w*tituic|\b(tem|existe|conhece|sabe|indica)\b[^.?!\n]{0,30}\b\w*tituic|\b(lista|nomes?)\s+(d[aeo]s?\s+)?(escolas?|faculdades?|universidades?|cursos?|clubes?)\b|\b(modelo|minuta)\s+d[ae]\s+(carta|declarac|procurac|contrato|requerimento)|\b(manda|mande|envia|envie|faz|faca|fazer|prepara|prepare)\b[^.?!\n]{0,30}\b(modelo|carta[- ]convite|lista)\b|\b(manda|mande|envia|envie|coloca|coloque|colocar|inclui|inclua|incluir|poe|ponha|passa)\b[^.?!\n]{0,30}\b(escolas?|faculdades?|universidades?)\b/;

export function pediuServico(texto: string): boolean {
  return PEDE_SERVICO.test(sem(texto));
}

export const BLOCO_PEDIU_SERVICO = `\n\n════════ ELA PEDIU UM TRABALHO DO SERVIÇO ════════
Ela pediu algo que faz parte do serviço contratado: lista ou nomes de instituições e escolas, contatos, modelo de carta ou de documento, inscrição feita por nós. Isso é serviço pago do time jurídico — você NÃO faz, NÃO promete e NÃO diz que vai preparar, reunir, buscar ou organizar.
Responda em uma ou duas frases: isso faz parte do atendimento do time jurídico, que cuida do caso inteiro. Se ela ainda não autorizou, pergunte UMA vez se pode passar o caso para eles; se ela já disse sim, chame transferir_para_humano neste turno.`;
