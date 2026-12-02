// QUANDO OFERECER O ENCAMINHAMENTO — e quando parar de oferecer.
//
// Num teste de 02/12, oito mensagens seguidas da pessoa receberam cinco "posso encaminhar
// o seu caso para a equipe?" / "would you like me to arrange for them to contact you?". Em
// nenhuma a agente perguntou o nome, de onde a pessoa era ou onde estava. Do lado de lá, a
// sensação é de robô empurrando; do lado do time, o caso chegaria sem nada.
//
// Três situações, decididas aqui no código porque o prompt já dizia tudo isso e não segurou:
//
//   1. PRAZO CURTO (o documento vence esta semana, a notificação deu dias): não se oferece
//      nada — avisa que o tempo é curto e encaminha neste turno, como manda a lista URGENTE.
//   2. A OFERTA JÁ FOI FEITA e a pessoa respondeu outra coisa: não se oferece de novo. A
//      oferta continua de pé; repeti-la a cada mensagem é o que soa a máquina. O turno
//      responde ao que ela disse e avança a ficha.
//   3. AINDA NÃO SE SABE O NOME (e ninguém perguntou): o nome vem antes da oferta. O
//      encaminhamento comercial exige a ficha, e uma oferta que não pode ser cumprida
//      ("sim, pode" → "antes, qual é o seu nome?") gasta a confiança de quem disse sim.

import { PEDIDO_DE_CONFIRMACAO } from "@/lib/agent/transfer-gate";
import { emFrases } from "@/lib/agent/verificador-de-saida";

/** Quantas das últimas mensagens da agente, seguidas e até a mais recente, ofereceram encaminhar. */
export function ofertasSeguidas(respostasDaAgente: string[]): number {
  let n = 0;
  for (let i = respostasDaAgente.length - 1; i >= 0; i--) {
    if (!PEDIDO_DE_CONFIRMACAO.test(respostasDaAgente[i] ?? "")) break;
    n++;
  }
  return n;
}

export type ConducaoDaOferta = "prazo_curto" | "oferta_ja_feita" | "nome_antes" | null;

export interface ConducaoInput {
  /** Prazo curto ou risco à pessoa nas últimas mensagens dela. */
  urgente: boolean;
  /** Ela disse que quer contratar, pediu uma pessoa ou já é cliente — outros blocos cuidam disso. */
  transbordoDireto: boolean;
  /** A última mensagem dela é um "sim" à oferta. */
  disseSim: boolean;
  /** Ofertas seguidas da agente, até a última mensagem dela. */
  ofertas: number;
  /** A pergunta de confirmação ainda está pendente sem sinal de caso (o portão a segurou). */
  confirmacaoPendente: boolean;
  temNome: boolean;
  jaPerguntouONome: boolean;
  /** É atendimento de imigração (não candidato a vaga, não outro setor). */
  atendimentoMigratorio: boolean;
}

/**
 * Qual das três situações vale neste turno, ou null. A ordem importa: prazo curto passa na
 * frente de tudo; depois, não repetir; e só então o nome antes da oferta.
 */
export function conducaoDaOferta(i: ConducaoInput): ConducaoDaOferta {
  if (!i.atendimentoMigratorio || i.transbordoDireto) return null;
  if (i.urgente) return "prazo_curto";
  if (i.disseSim) return null;
  // Com a confirmação pendente e SEM sinal de caso, o bloco antigo manda repetir a pergunta
  // uma vez, de leve. Essa única repetição continua valendo; a segunda não.
  if (i.ofertas >= 2 || (i.ofertas >= 1 && !i.confirmacaoPendente)) return "oferta_ja_feita";
  if (!i.temNome && !i.jaPerguntouONome) return "nome_antes";
  return null;
}

export const BLOCO_PRAZO_CURTO = `\n\n════════ PRAZO CURTO — CASO URGENTE ════════\nEla disse que um prazo está para vencer em poucos dias (documento, visto, notificação). Isto é da lista URGENTE.\nNesta mensagem: acolha em uma frase, diga com clareza que o tempo é curto e que por isso você vai passar o caso AGORA para a equipe jurídica, e chame transferir_para_humano NESTE turno com priority "urgent". Não pergunte se ela quer — avise que está passando. Não faça perguntas de cadastro antes; se não sabe o nome dela, pode pedir junto do aviso, mas encaminhe mesmo assim.\nNUNCA diga quantos dias faltam, não calcule datas e não diga o que ela deve fazer até lá: quem orienta sobre o prazo é o advogado.`;

export const BLOCO_OFERTA_JA_FEITA = `\n\n════════ VOCÊ JÁ OFERECEU O ENCAMINHAMENTO ════════\nNa sua última mensagem você já perguntou se pode passar o caso para a equipe, e ela respondeu outra coisa. NÃO ofereça de novo nesta mensagem — nem com outras palavras ("would you like…", "¿quieres que…", "posso pedir…"). A oferta continua de pé; repeti-la a cada mensagem soa a máquina empurrando.\nResponda ao que ela acabou de dizer e avance a conversa com UMA pergunta sobre o que ainda falta saber do caso dela (o nome, se você ainda não sabe; senão, o próximo ponto da ficha). Se ela disser que quer, aí você encaminha.`;

export const BLOCO_NOME_ANTES = `\n\n════════ O NOME ANTES DA OFERTA ════════\nVocê ainda não sabe com quem está falando e ainda não perguntou. Nesta mensagem NÃO pergunte se pode encaminhar: responda ao que ela disse e pergunte o nome dela, com uma frase sua ("com quem eu falo?"). A oferta de encaminhamento, se couber, vem depois — o time jurídico não consegue retomar um caso sem saber de quem é.`;

export function blocoDaConducao(c: ConducaoDaOferta): string {
  if (c === "prazo_curto") return BLOCO_PRAZO_CURTO;
  if (c === "oferta_ja_feita") return BLOCO_OFERTA_JA_FEITA;
  if (c === "nome_antes") return BLOCO_NOME_ANTES;
  return "";
}

/**
 * Tira da resposta a frase que oferece o encaminhamento. Usado quando o modelo repete a
 * oferta mesmo com o bloco acima. Se a resposta inteira era a oferta, devolve a original:
 * uma mensagem vazia é pior que uma oferta repetida.
 */
export function semOfertaDeEncaminhamento(resposta: string): string {
  const restante = emFrases(resposta ?? "")
    .filter((f) => !PEDIDO_DE_CONFIRMACAO.test(f))
    .join("")
    .trim();
  return restante.length >= 20 ? restante : resposta;
}
