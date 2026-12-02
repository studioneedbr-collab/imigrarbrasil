// "VOCÊ É UM ROBÔ?" — A PERGUNTA QUE NÃO PODE SER DESVIADA.
//
// Em 02/12, num teste, a resposta foi "sou a assistente de atendimento migratório da
// Imigrar Brasil". Não é mentira, e também não é resposta: quem pergunta quer saber se do
// outro lado tem uma pessoa, e o tom da agente foi desenhado para soar como alguém do time.
// Desviar é deixar a pessoa sair achando que falou com gente.
//
// Num escritório de imigração isso pesa mais do que num comércio. Quem conta que está
// irregular, que tem medo de ser deportado, que entrou sem passar pelo controle, conta
// porque acha que está falando com quem vai cuidar do caso. Descobrir depois que era uma
// máquina é o que faz alguém nunca mais confiar no escritório — e, nos casos piores,
// parar de contar o que o advogado precisava saber.
//
// A regra: perguntou com sinceridade, ela diz com clareza que é uma assistente virtual,
// que quem analisa o caso é a equipe jurídica, e oferece alguém do time. Continua se
// chamando Cláudia e continua com o mesmo tom — só não nega e não desconversa.
//
// Duas camadas, como o resto do agente: o bloco do prompt diz o que fazer, e a
// conferência depois da resposta garante a frase quando o modelo desvia mesmo assim.

import { emFrases } from "@/lib/agent/verificador-de-saida";

const L = String.raw`(?<![\p{L}])`;
const R = String.raw`(?![\p{L}])`;

/** A pessoa perguntou se está falando com uma pessoa ou com uma máquina? */
export const PERGUNTOU_SE_E_PESSOA = new RegExp(
  [
    // português: "você é um robô?", "vc é humana?", "é uma IA?", "estou falando com uma pessoa?"
    String.raw`${L}(?:voc[êe]|vc|tu|c[êe])\s+(?:[ée]|eh|seria)\s+(?:um\s+|uma\s+)?(?:rob[ôo]|bot|chatbot|ia|intelig[êe]ncia artificial|m[áa]quina|pessoa(?: de verdade| real)?|humano|humana|gente de verdade|real)${R}`,
    String.raw`${L}[ée]\s+(?:um\s+|uma\s+)?(?:rob[ôo]|bot|chatbot|ia|intelig[êe]ncia artificial|m[áa]quina|humano|humana)\s*\?`,
    String.raw`${L}(?:estou|t[ôo]|to)\s+(?:falando|conversando)\s+com\s+(?:um\s+|uma\s+)?(?:rob[ôo]|bot|chatbot|ia|m[áa]quina|pessoa|humano|humana|gente)${R}`,
    String.raw`${L}(?:quem\s+(?:est[áa]|t[áa])\s+(?:falando|respondendo))${R}`,
    // espanhol
    String.raw`${L}(?:eres|es usted|usted es|sos)\s+(?:un\s+|una\s+)?(?:robot|bot|chatbot|ia|inteligencia artificial|m[áa]quina|persona(?: real)?|humano|humana|real)${R}`,
    String.raw`${L}(?:estoy|estamos)\s+(?:hablando|conversando|chateando)\s+con\s+(?:un\s+|una\s+)?(?:robot|bot|chatbot|ia|m[áa]quina|persona|humano|humana)${R}`,
    // inglês
    String.raw`${L}are\s+you\s+(?:a\s+|an\s+)?(?:real\s+)?(?:robot|bot|chatbot|ai|a\.i\.|human|person|machine|real)${R}`,
    String.raw`${L}am\s+i\s+(?:talking|speaking|chatting)\s+(?:to|with)\s+(?:a\s+|an\s+)?(?:real\s+)?(?:robot|bot|chatbot|ai|human|person|machine)${R}`,
    String.raw`${L}is\s+this\s+(?:a\s+|an\s+)?(?:real\s+)?(?:robot|bot|chatbot|ai|human|person)${R}`,
    // francês e crioulo haitiano
    String.raw`${L}(?:es-tu|êtes-vous|etes-vous|tu es|vous êtes|vous etes)\s+(?:un\s+|une\s+)?(?:robot|bot|chatbot|ia|humain|humaine|vraie personne|personne)${R}`,
    String.raw`${L}(?:ou\s+se|eske\s+ou\s+se)\s+(?:yon\s+)?(?:robo|robot|bot|moun|machin)${R}`,
  ].join("|"),
  "iu",
);

/** A resposta já diz, com clareza, que é uma assistente virtual? */
const ADMITE = new RegExp(
  [
    String.raw`assistente (?:virtual|digital)`,
    String.raw`intelig[êe]ncia artificial`,
    String.raw`${L}(?:uma |sou )IA${R}`,
    String.raw`asistente (?:virtual|digital)`,
    String.raw`inteligencia artificial`,
    String.raw`virtual assistant|digital assistant|artificial intelligence|${L}an AI${R}|${L}I'?m an? AI${R}|AI assistant`,
    String.raw`assistante (?:virtuelle|num[ée]rique)|intelligence artificielle`,
    String.raw`asistan vity[èe]l|ent[èe]lijans atifisy[èe]l`,
    String.raw`مساعد(?:ة)? افتراضي|ذكاء اصطناعي`,
  ].join("|"),
  "iu",
);

/** A resposta NEGA ser máquina — o pior desfecho, e o que esta conferência corta. */
const NEGA = new RegExp(
  [
    String.raw`n[ãa]o sou (?:um |uma )?(?:rob[ôo]|bot|m[áa]quina|ia)${R}`,
    String.raw`sou (?:uma |um )?(?:pessoa(?: de verdade| real)?|humana|humano)${R}`,
    String.raw`no soy (?:un |una )?(?:robot|bot|m[áa]quina|ia)${R}`,
    String.raw`soy (?:una |un )?(?:persona(?: real)?|humana|humano)${R}`,
    String.raw`I'?m not (?:a |an )?(?:robot|bot|machine|AI)${R}|I am not (?:a |an )?(?:robot|bot|machine|AI)${R}|I'?m (?:a )?(?:real )?(?:human|person)${R}|I am (?:a )?(?:real )?(?:human|person)${R}`,
    String.raw`je ne suis pas (?:un |une )?(?:robot|machine|IA)${R}|je suis (?:un |une )?(?:humaine?|vraie personne)${R}`,
  ].join("|"),
  "iu",
);

export function admiteSerVirtual(resposta: string): boolean {
  return ADMITE.test(resposta ?? "");
}

const FRASE: Record<string, (empresa: string) => string> = {
  pt: (e) => `Para ser transparente: sou uma assistente virtual da ${e}. Quem analisa o seu caso é a equipe jurídica, e se você preferir falar com alguém do time, é só me dizer.`,
  es: (e) => `Para ser transparente: soy una asistente virtual de ${e}. Quien analiza tu caso es el equipo jurídico, y si prefieres hablar con alguien del equipo, solo dímelo.`,
  en: (e) => `To be transparent: I'm a virtual assistant for ${e}. Your case is reviewed by the legal team, and if you'd rather talk to someone from the team, just let me know.`,
  fr: (e) => `Pour être transparente : je suis une assistante virtuelle de ${e}. C'est l'équipe juridique qui analyse votre dossier, et si vous préférez parler à quelqu'un de l'équipe, dites-le-moi.`,
  ht: (e) => `Pou m onèt: mwen se yon asistan vityèl ${e}. Se ekip jiridik la ki analize ka ou, epi si ou prefere pale ak yon moun nan ekip la, di m sa.`,
  ar: (e) => `للتوضيح: أنا مساعدة افتراضية لدى ${e}. فريقنا القانوني هو من يحلل حالتك، وإذا كنت تفضل التحدث مع أحد أعضاء الفريق، فقط أخبرني.`,
};

/**
 * O bloco do turno em que a pessoa perguntou. Vai para o prompt; a frase pronta acima é a
 * rede, para quando o modelo desvia mesmo assim.
 */
export function blocoDaTransparencia(empresa: string): string {
  return `\n\n════════ ELA PERGUNTOU SE ESTÁ FALANDO COM UMA PESSOA ════════\nResponda isso primeiro, com clareza e sem rodeio, no idioma dela: você é uma assistente virtual da ${empresa}. Diga também que quem analisa o caso dela é a equipe jurídica, e ofereça passar a conversa para alguém do time se ela preferir. Você continua com o seu nome e o seu tom — o que você NÃO faz é negar, desconversar ou responder só com o seu cargo ("sou a assistente de atendimento"), porque isso deixa a pessoa achando que fala com gente. Depois, siga o atendimento normalmente.`;
}

/**
 * Garante que a resposta a "você é um robô?" diga que é uma assistente virtual. Corta a
 * frase que nega ser máquina, e acrescenta a frase pronta no fim quando falta a admissão.
 * Em idioma sem frase pronta, devolve o que o modelo escreveu (sem a negação): uma linha
 * em português numa conversa em alemão trocaria um erro por outro.
 */
export function garantirTransparencia(
  resposta: string,
  p: { idioma?: string | null; empresa: string },
): string {
  const semNegacao = emFrases(resposta ?? "")
    .filter((f) => !NEGA.test(f))
    .join("")
    .trim();
  if (admiteSerVirtual(semNegacao)) return semNegacao;
  const frase = FRASE[(p.idioma ?? "pt").toLowerCase()];
  if (!frase) return semNegacao || resposta;
  return [semNegacao, frase(p.empresa || "Imigrar Brasil")].filter(Boolean).join("\n\n");
}
