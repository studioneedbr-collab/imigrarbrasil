// A RESPOSTA SAIU INTEIRA NO IDIOMA DA PESSOA?
//
// O prompt manda, com todas as letras, responder na língua de quem escreveu e reler antes
// de enviar. O modelo começa certo e escorrega no meio — em 02/12, num teste:
//
//   "Pour faire venir votre femme (…) la réunion familiale est une voie possível. Ce
//    processus demande la comprovação do vínculo e alguns documentos específicos. Você já
//    tem alguma documentação formalizando o casamento e a filiação?"
//
// O mesmo com árabe: a primeira frase em árabe, o resto em português. A frase que escorrega
// é quase sempre a última — a pergunta, justamente a parte que a pessoa precisa entender
// para responder. Para quem não lê português, a mensagem termina ilegível.
//
// O escorregão é SEMPRE PARA O PORTUGUÊS: é a língua das instruções e do material oficial
// que chega ao modelo junto da pergunta. Por isso a conferência procura português (e, nas
// escritas não latinas, frase inteira em alfabeto latino) — e não tenta adivinhar qualquer
// mistura de qualquer par de línguas. Procurar o caso real é o que mantém o falso positivo
// perto de zero: português no meio de uma resposta em francês não é estilo, é defeito.
//
// Quando acha, a resposta inteira é TRADUZIDA, e não reescrita: a tradução não muda o que
// foi dito, então vale até no turno em que a agente encaminhou o caso. Se a tradução falhar
// ou voltar misturada de novo, sai a original — misturada é ruim, mas cortar a pergunta do
// fim seria pior.

import { chamarChat, type Llm } from "@/lib/agent/llm";
import { registrarChamada, tokensDe, type UsoDeTokens } from "@/lib/custos/registro";
import { detectarIdioma } from "@/lib/agent/idioma";
import { emFrases } from "@/lib/agent/verificador-de-saida";
import { nomeDoIdioma } from "@/lib/domain/idiomas";
import { comMotivo, motivoDaFalha } from "@/lib/agent/falha-do-provedor";

/** As escritas não latinas que esta operação atende, e o alfabeto de cada uma. */
const ESCRITA_DO_IDIOMA: Record<string, RegExp> = {
  ar: /[؀-ۿ]/,
  ru: /[Ѐ-ӿ]/,
  uk: /[Ѐ-ӿ]/,
  zh: /[一-鿿]/,
  hi: /[ऀ-ॿ]/,
  bn: /[ঀ-৿]/,
};

/**
 * Menos que isto não é frase: "CONARE.", "Polícia Federal", "Imigrar Brasil" são nomes, e
 * nome próprio em português dentro de uma resposta em outra língua está certo.
 */
const MINIMO_DE_PALAVRAS = 4;

function palavrasLatinas(frase: string): number {
  return (frase.match(/[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/g) ?? []).length;
}

/**
 * As frases da resposta que estão fora do idioma da conversa. Vazio quando está tudo
 * certo — e sempre vazio quando a conversa é em português ou o idioma é desconhecido: aí
 * não há para onde escorregar que esta conferência saiba ver.
 */
export function frasesForaDoIdioma(resposta: string, idioma?: string | null): string[] {
  const alvo = (idioma ?? "").trim().toLowerCase();
  if (!alvo || alvo === "pt") return [];
  const escrita = ESCRITA_DO_IDIOMA[alvo];

  return emFrases(resposta ?? "")
    .map((f) => f.trim())
    .filter((frase) => {
      if (palavrasLatinas(frase) < MINIMO_DE_PALAVRAS) return false;
      if (escrita) return !escrita.test(frase);
      return detectarIdioma(frase) === "pt";
    });
}

const INSTRUCAO = (idioma: string) =>
  `Você traduz mensagens de WhatsApp de um escritório de imigração. A mensagem abaixo deveria estar inteira em ${idioma}, mas tem trechos em outra língua. ` +
  `Devolva a mensagem INTEIRA em ${idioma}, com o mesmo sentido, o mesmo tom e a mesma ordem. ` +
  `Não acrescente nada, não resuma, não responda à mensagem e não comente a tradução. ` +
  `Nomes próprios ficam como estão: Imigrar Brasil, Polícia Federal, CONARE, nomes de pessoas. ` +
  `Mantenha a formatação do WhatsApp (*negrito*, quebras de linha, listas). ` +
  `Escreva apenas a mensagem traduzida.`;

/**
 * Traduz a resposta para o idioma da conversa. Devolve null quando não deu — falha de
 * rede, resposta vazia, ou tradução que ainda tem trecho fora do idioma. NUNCA lança: esta
 * conferência pode custar uma resposta misturada, e não pode custar a resposta.
 */
export async function traduzirResposta(p: {
  llm: Llm;
  resposta: string;
  idioma: string;
  conversationId?: string;
  timeoutMs: number;
}): Promise<string | null> {
  const nome = nomeDoIdioma(p.idioma) ?? p.idioma;
  const inicio = Date.now();
  const contabilizar = (uso: UsoDeTokens | undefined, ok: boolean, erro?: string) => {
    const { entrada, saida } = tokensDe(uso);
    void registrarChamada({
      provedor: p.llm.provedor,
      modelo: p.llm.modelo,
      tipo: "traducao",
      conversationId: p.conversationId,
      tokensEntrada: entrada,
      tokensSaida: saida,
      duracaoMs: Date.now() - inicio,
      ok,
      erro,
    });
  };

  try {
    const res = await chamarChat(p.llm, {
      messages: [
        { role: "system", content: INSTRUCAO(nome) },
        { role: "user", content: p.resposta },
      ],
      maxTokens: 900,
      temperature: 0,
      timeoutMs: p.timeoutMs,
    });
    if (!res.ok) {
      contabilizar(undefined, false, motivoDaFalha(res));
      return null;
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string | null } }[];
      usage?: UsoDeTokens;
    };
    const texto = (data.choices?.[0]?.message?.content ?? "").trim();
    // Menos da metade do tamanho não é tradução: é o modelo resumindo ou respondendo.
    const plausivel = texto.length >= Math.min(20, p.resposta.length / 2) && texto.length >= p.resposta.length * 0.4;
    if (!plausivel || frasesForaDoIdioma(texto, p.idioma).length) {
      contabilizar(data.usage, false, "tradução vazia, curta ou ainda misturada");
      return null;
    }
    contabilizar(data.usage, true);
    return texto;
  } catch (err) {
    contabilizar(undefined, false, err instanceof Error ? err.message : "rede");
    return null;
  }
}
