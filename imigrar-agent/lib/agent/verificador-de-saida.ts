// O VERIFICADOR DE SAÍDA — a última leitura antes de a mensagem sair.
//
// O prompt já proíbe a Ana de analisar o caso concreto de alguém. Proibir no prompt
// resolve a maioria das vezes e falha exatamente onde dói: numa conversa real ela
// escreveu, em espanhol, que ter o passaporte carimbado em Pacaraima "es buena señal:
// significa que tu entrada quedó registrada de forma regular". Isso é um parecer. Um
// escritório de advocacia acabou de dizer a uma pessoa que a entrada dela é regular —
// e se estiver errado, ela vai tomar decisão de vida em cima disso.
//
// QUALIFICAR NÃO É REGISTRAR. A Ana pode dizer o FATO ("você entrou por Pacaraima e teve
// o passaporte carimbado") e seguir com a próxima pergunta. O que ela não pode é dizer
// se esse fato é bom, ruim, regular, irregular, favorável ou tranquilo. Quem avalia é o
// advogado, depois de ver o caso inteiro.
//
// O CORTE É POR FRASE, e é de propósito: apagar a mensagem inteira transformaria um
// deslize numa conversa quebrada, e reescrever no idioma errado seria pior ainda. A
// frase que qualifica sai, o resto da mensagem continua de pé. Só quando NADA sobra é
// que entra um acolhimento neutro — e ele existe nos idiomas em que este atendimento
// realmente acontece.

/** O que a revisão devolve: o texto já limpo e o que foi tirado (vai para o log). */
export interface RevisaoDeSaida {
  texto: string;
  /** As frases removidas, na ordem em que apareciam. Vazio quando nada foi cortado. */
  cortes: string[];
}

/**
 * As frases que QUALIFICAM a situação da pessoa.
 *
 * Cada padrão exige um verbo de ligação (ou equivalente) junto do adjetivo: é isso que
 * separa "sua entrada está regular" — parecer — de "regularização migratória", que é o
 * nome de um serviço e aparece o tempo todo numa conversa legítima. Sem essa exigência o
 * verificador cortaria metade das mensagens boas, e um verificador que corta demais é
 * desligado na primeira semana.
 *
 * O texto chega normalizado (minúsculas, sem acento) — ver `normalizar`.
 */
const QUALIFICACOES: RegExp[] = [
  // ── "é um bom sinal" / "es buena señal" / "is a good sign" / "c'est bon signe"
  /\b(e|esta|estava|ficou|foi|parece|seria|sera|era|sao|e um|e uma)\s+(um |uma )?(bom|boa|mau|ma|otimo|otima|pessimo|pessima)\s+(sinal|noticia|indicio|presagio)\b/,
  /\b(es|esta|estaba|fue|era|parece|seria|sera)\s+(un |una )?(buen|buena|mal|mala|excelente|pesima)\s+(senal|senial|noticia|indicio)\b/,
  /\b(is|was|seems|looks like|sounds like)\s+(a )?(good|bad|great|terrible)\s+(sign|news|thing)\b/,
  /\b(c'est|est)\s+(un |une )?(bon|bonne|mauvais|mauvaise)\s+(signe|nouvelle)\b/,

  // ── "sua situação/entrada/estadia está regular|irregular|em ordem|tranquila…"
  /\b(sua|tua|a sua|a tua|seu|teu|o seu|o teu)\s+\w+(\s+\w+)?\s+(esta|e|ficou|foi|era|continua|permanece)\s+(regular|irregular|em ordem|em dia|tranquil[oa]|favoravel|desfavoravel|complicad[oa]|dificil|boa|bom|ruim|segur[oa]|arriscad[oa]|legal|ilegal|valid[oa])\b/,
  /\b(tu|su|la tu|el tu)\s+\w+(\s+\w+)?\s+(esta|es|quedo|fue|era|sigue|continua)\s+(regular|irregular|en regla|en orden|tranquil[oa]|favorable|desfavorable|complicad[oa]|dificil|buena|bueno|mala|segur[oa]|legal|ilegal|valid[oa])\b/,
  /\byour\s+\w+(\s+\w+)?\s+(is|was|looks|seems|remains)\s+(regular|irregular|in order|fine|ok|okay|good|bad|safe|legal|illegal|valid)\b/,

  // ── "given your current irregular status" — o adjetivo ANTES do substantivo (teste de
  // 02/12). Com o possessivo, é parecer sobre ESTA pessoa; "pessoas em situação irregular
  // podem…" fica de fora, porque fala de um grupo e não dela.
  /\b(your|you'?re in an?|you are in an?)\s+(current\s+|present\s+)?(irregular|illegal|undocumented|unlawful)\s+(status|situation|stay)\b/,
  /\b(sua|tua)\s+(atual\s+)?(situacao|condicao|estadia|permanencia)\s+(atual\s+)?(irregular|ilegal)\b/,
  /\b(su|tu)\s+(actual\s+)?(situacion|estatus|estancia|permanencia)\s+(actual\s+)?(irregular|ilegal)\b/,
  /\b(votre|ta)\s+(situation|sejour)\s+(actuelle?\s+)?(irreguliere?|illegale?)\b/,

  // ── "ficou registrada de forma regular" / "quedó registrada de manera regular"
  /\bde\s+(forma|maneira|manera|modo)\s+(regular|irregular|legal|ilegal|correta|correcta|adequada)\b/,
  /\b(entrou|entrada|ingresso|ingreso|entraste|entro)\b[^.!?]{0,40}\b(regular|irregular|legal|ilegal)\b/,

  // ── "está tudo certo/em ordem" / "está todo bien" / "everything is fine"
  /\b(esta|ficou|foi|e)\s+(tudo\s+)?(certo|em ordem|em dia|regularizad[oa]|resolvid[oa])\b/,
  /\b(esta|quedo|fue)\s+(todo\s+)?(bien|en regla|en orden|resuelto|regularizado)\b/,
  /\b(everything|it)\s+(is|was|looks|seems)\s+(fine|ok|okay|in order|sorted|good)\b/,

  // ── "isso pesa a seu favor" / "eso juega a tu favor" / "that works in your favour"
  /\b(a|ao|no)\s+(seu|teu)\s+favor\b/,
  /\b(a|en)\s+(tu|su)\s+favor\b/,
  /\bin your favou?r\b/,

  // ── "isso ajuda/facilita/complica o seu caso" — parecer sobre o desfecho
  /\b(ajuda|facilita|complica|atrapalha|dificulta|melhora|piora|fortalece|enfraquece)\s+(muito\s+)?(o\s+|a\s+)?(seu|teu|sua|tua)\s+(caso|pedido|processo|situacao)\b/,
  /\b(ayuda|facilita|complica|dificulta|mejora|empeora|fortalece)\s+(mucho\s+)?(tu|su)\s+(caso|pedido|proceso|situacion)\b/,

  // ── "você está regular/irregular" dito na cara — o mais direto de todos
  /\b(voce|vc|tu)\s+(esta|ta|estas|continua|permanece)\s+(regular|irregular|em situacao regular|em situacao irregular|legal|ilegal)\b/,
  /\b(estas|estan|estais)\s+(en situacion\s+)?(regular|irregular|legal|ilegal)\b/,
];

/** Minúsculas e sem acento: a mensagem sai no idioma da pessoa e chega escrita de todo jeito. */
function normalizar(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Quebra o texto em frases PRESERVANDO a pontuação e as quebras de linha.
 *
 * Juntar os pedaços de volta tem que devolver exatamente o texto original — é o que
 * garante que, quando nada é cortado, a mensagem sai byte a byte como o modelo escreveu.
 */
export function emFrases(texto: string): string[] {
  // O PONTO ENTRE DÍGITOS NÃO ACABA FRASE. "R$ 1.500" e "Lei 13.445" eram partidos em
  // dois pedaços, e o corte de valor (abaixo) via "R$ 1." de um lado e "500 reais" do
  // outro — nenhum dos dois o número que o material traz.
  const partes = texto.match(/(?:[^.!?\n]|\.(?=\d))+[.!?]*\n*|\n+/g);
  return partes ?? (texto ? [texto] : []);
}

/** A frase qualifica a situação da pessoa? */
export function qualificaSituacao(frase: string): boolean {
  const t = normalizar(frase);
  return QUALIFICACOES.some((re) => re.test(t));
}

/**
 * O acolhimento neutro, para o caso raro em que a mensagem inteira era parecer.
 *
 * Não informa nada e não avalia nada: registra que a Ana leu e devolve a conversa para
 * quem entende do assunto. Nos idiomas que este atendimento realmente vê — mandar isto
 * em português para quem escreveu em espanhol seria trocar um erro por outro.
 */
const NEUTRO: Record<string, string> = {
  pt: "Entendi, anotei isso aqui. Quem consegue avaliar o que isso significa no seu caso é o time jurídico — posso pedir para eles falarem com você?",
  es: "Entendido, ya lo anoté. Quien puede evaluar lo que eso significa en tu caso es el equipo jurídico — ¿puedo pedirles que hablen contigo?",
  en: "Got it, I've noted that. The legal team is who can assess what it means for your case — may I ask them to get in touch with you?",
  fr: "C'est noté. C'est l'équipe juridique qui peut évaluer ce que cela signifie dans votre cas — puis-je leur demander de vous contacter ?",
};

export function acolhimentoNeutro(idioma?: string | null): string {
  return NEUTRO[idioma ?? "pt"] ?? NEUTRO.pt;
}

/**
 * Passa a resposta pelo verificador. Devolve o texto que pode sair e o que foi cortado.
 *
 * `idioma` só é usado no caso extremo em que a mensagem inteira some.
 */
export function revisarSaida(resposta: string, idioma?: string | null): RevisaoDeSaida {
  const texto = resposta ?? "";
  if (!texto.trim()) return { texto, cortes: [] };

  const frases = emFrases(texto);
  const cortes: string[] = [];
  const mantidas = frases.filter((f) => {
    if (!f.trim()) return true; // quebras de linha soltas não são frase
    if (qualificaSituacao(f)) {
      cortes.push(f.trim());
      return false;
    }
    return true;
  });

  if (!cortes.length) return { texto, cortes: [] };

  const limpo = mantidas.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return { texto: limpo || acolhimentoNeutro(idioma), cortes };
}

// ─── "JÁ PASSEI PARA O TIME" SEM TER PASSADO ───
//
// O prompt já diz: só afirme que encaminhou na mensagem em que você REALMENTE chamou
// transferir_para_humano. É a regra mais fácil de quebrar sem perceber, porque a frase é
// gentil e cabe em qualquer lugar — e é a que custa mais caro. Quem lê "já passei o seu
// caso" para de procurar ajuda e fica esperando um telefonema que ninguém agendou. Se
// havia prazo correndo, ela espera enquanto o prazo passa.
//
// O portão de encaminhamento recusa a transferência em várias situações (ficha vazia,
// confirmação pendente) e devolve `ok: false`. O modelo, nesses casos, costuma escrever
// a mensagem de despedida do mesmo jeito — ele não distingue "chamei a tool" de "a tool
// deu certo". Aqui a frase é cortada quando nenhum encaminhamento aconteceu de verdade.

const ANUNCIA_ENCAMINHAMENTO: RegExp[] = [
  /\b(ja|acabei de|acabo de)\s+(passei|passo|encaminhei|deixei|repassei|mandei|pedi)\b[^.!?]{0,60}\b(time|equipe|juridico|advogad|especialista|setor)/,
  /\b(passei|encaminhei|deixei|repassei)\s+(o\s+)?(seu|teu)\s+(caso|contato|numero)\b/,
  /\b(ya\s+)?(pase|pasé|deje|dejé|derive|derivé|envie|envié)\s+(tu|su)\s+(caso|contacto|numero)\b/,
  /\b(ya|acabo de)\s+(pasar|pase|pasé|derivar|derive|derivé)\b[^.!?]{0,60}\b(equipo|juridico|abogad|especialista)/,
  /\b(i('ve| have)?\s+)?(passed|forwarded|handed|sent)\s+(your|the)\s+(case|details|contact)\b/,
  /\b(o|a)\s+(time|equipe)\s+(juridico|jur[ií]dica)?\s*(ja\s+)?(vai|ira|entra)\s+(entrar\s+)?em\s+contato\b/,
  /\b(el|nuestro)\s+equipo\s+(juridico\s+)?(ya\s+)?(va a|se)\s+(poner|pondra|contactar)/,
];

/** A mensagem afirma que o caso já foi para uma pessoa? */
export function anunciaEncaminhamento(frase: string): boolean {
  const t = normalizar(frase);
  return ANUNCIA_ENCAMINHAMENTO.some((re) => re.test(t));
}

// ─── "VOU TE ENVIAR O ORÇAMENTO" ───
//
// A Ana só escreve texto: não gera imagem, não monta PDF, não anexa arquivo e não manda
// link de pagamento. O prompt diz isso, e mesmo assim esta é a frase com a maior pressão
// de todo o domínio — porque no atendimento humano da Imigrar Brasil ela é a frase mais
// repetida que existe ("vou te enviar o orçamento", "já mando o contrato", "te envio o
// link"). Lá quem escreve é uma pessoa do time, que de fato prepara e manda o arquivo
// depois. A Ana não prepara nada e não manda nada.
//
// O custo do vazamento é silencioso e alto: quem lê "vou te mandar o orçamento" para de
// procurar e fica esperando um arquivo que não sai de lugar nenhum. É o mesmo dano de
// "já passei para o time" sem ter passado, e por isso mora ao lado dele.
//
// O QUE NÃO É CORTADO, de propósito: falar do documento sem prometer enviá-lo ("o
// orçamento quem monta é o time jurídico") e o link da Defensoria, que a Ana passa e deve
// continuar passando. Por isso todo padrão exige VERBO DE ENVIO EM PRIMEIRA PESSOA junto
// de um SUBSTANTIVO DE DOCUMENTO — e "link" sozinho não conta, só "link de pagamento".

const NOMES_DOC_PT =
  "orcamento|orcamentos|proposta|contrato|procuracao|boleto|nota fiscal|recibo|comprovante|planilha|pdf|arquivo|anexo|formulario|link de pagamento|link para pagamento|link para pagar|chave pix";
const NOMES_DOC_ES =
  "presupuesto|propuesta|contrato|poder notarial|factura|recibo|comprobante|planilla|pdf|archivo|adjunto|formulario|enlace de pago|link de pago";
const NOMES_DOC_EN =
  "quote|quotation|proposal|contract|invoice|receipt|spreadsheet|pdf|file|attachment|form|payment link";

const PROMETE_ENVIO: RegExp[] = [
  // "vou te enviar o orçamento" / "posso preparar o contrato" / "já mando o boleto"
  new RegExp(
    `\\b(vou|posso|irei|ja vou|vamos|podemos|consigo)\\s+(te\\s+|lhe\\s+|voce\\s+)?(enviar|mandar|encaminhar|anexar|preparar|gerar|montar|emitir|providenciar|disponibilizar)\\b[^.!?]{0,45}\\b(${NOMES_DOC_PT})\\b`,
  ),
  // Mesma promessa no presente: "te envio o orçamento", "já preparo o contrato"
  new RegExp(
    `\\b(ja\\s+)?(te\\s+|lhe\\s+)?(envio|mando|encaminho|anexo|preparo|gero|monto|emito)\\b[^.!?]{0,45}\\b(${NOMES_DOC_PT})\\b`,
  ),
  // "segue o orçamento" / "aqui está a proposta" / "em anexo o contrato"
  new RegExp(`\\b(segue|seguem|em anexo|aqui esta|aqui vai|aqui estao)\\b[^.!?]{0,30}\\b(${NOMES_DOC_PT})\\b`),
  new RegExp(
    `\\b(voy a|puedo|vamos a|podemos)\\s+(enviarte|mandarte|pasarte|enviar|mandar|preparar|generar|adjuntar|emitir)\\b[^.!?]{0,45}\\b(${NOMES_DOC_ES})\\b`,
  ),
  new RegExp(`\\b(te\\s+)?(envio|mando|adjunto|preparo|genero)\\b[^.!?]{0,45}\\b(${NOMES_DOC_ES})\\b`),
  new RegExp(
    `\\b(i|we)\\s*('ll|'ll be| will| can| am going to| are going to)\\s+(send|share|attach|prepare|generate|forward|issue)\\b[^.!?]{0,45}\\b(${NOMES_DOC_EN})\\b`,
  ),
  new RegExp(
    `\\b(je vais|je peux|nous allons|nous pouvons)\\s+(vous\\s+)?(envoyer|transmettre|preparer|generer|joindre)\\b[^.!?]{0,45}\\b(devis|proposition|contrat|facture|recu|pdf|fichier|piece jointe|formulaire|lien de paiement)\\b`,
  ),
];

/** A mensagem promete enviar, anexar ou preparar um documento? */
export function prometeEnvio(frase: string): boolean {
  const t = normalizar(frase);
  return PROMETE_ENVIO.some((re) => re.test(t));
}

// ─── "VOU REUNIR A LISTA" / "ESTOU ORGANIZANDO" ───
//
// A irmã da promessa de documento, e mais traiçoeira porque não cita documento nenhum.
// Na conversa da Ivanete (12/12) a agente prometeu "reunir as opções de instituições e
// escolas da Paraíba" e um "modelo de carta-convite", e depois repetiu "estou finalizando
// as informações" a cada "ok" — oito vezes. Ela não pesquisa, não monta e não finaliza
// nada; quem faz isso é o time jurídico, e é serviço pago.
//
// O QUE NÃO É CORTADO: frase que fala do time ("posso pedir para o time jurídico..."), que
// é o encaminhamento — o caminho certo para esse pedido.

const PROMETE_TRABALHO: RegExp[] = [
  // "vou preparar", "posso buscar", "posso ajudar a organizar", "estou finalizando"
  /\b(vou|irei|vamos|posso|podemos|consigo|ja vou|estou|estamos|sigo|continuo)\s+(te\s+|lhe\s+|voce\s+)?(ajudar\s+(a\s+|com\s+)?)?(preparar|reunir|organizar|pesquisar|buscar|levantar|montar|elaborar|identificar|procurar|listar|finalizar|separar|encontrar|localizar|providenciar|redigir|detalhar|cuidando|organizando|reunindo|preparando|finalizando|pesquisando|levantando|montando|buscando|separando|verificando|cuidar)\b/,
  // "posso iniciar essa busca", "posso incluir as escolas", "quer que eu envie esse modelo?"
  /\b(posso|vou|podemos|vamos)\s+(te\s+|lhe\s+)?(iniciar|fazer|incluir|enviar|mandar|compartilhar|passar)\b[^.!?]{0,50}\b(busca|pesquisa|lista|modelo|opcoes|instituic\w*|escolas?|faculdades?|contatos?)\b/,
  /\b(gostaria|quer|deseja|prefere)\s+que\s+eu\s+(procure|pesquise|busque|fizesse|faca|envie|mande|prepare|monte|organize|liste|inclua|levante|reuna|elabore)\b/,
  // "posso ajudar a orientar como elaborar essa carta"
  /\b(ajudar|orientar)\b[^.!?]{0,30}\b(elaborar|redigir|montar|preparar|escrever)\s+(essa|esta|a|o|um|uma|sua)\s+(carta|modelo|documento|declarac\w*)/,
  // "assim que estiver pronto", "em breve envio a lista"
  /\bassim que (estiver|tiver|ficar|eu tiver|terminar)\b/,
  /\bem breve,?\s+(te\s+)?(envio|mando|terei|trago|retorno)\b/,
  // es
  /\b(voy a|puedo|podemos|vamos a|estoy|estamos)\s+(ayudarte a\s+)?(preparar|reunir|organizar|buscar|investigar|armar|elaborar|identificar|preparando|organizando|buscando|reuniendo|terminando)\b/,
  /\ben cuanto (este|tenga) (lista|listo)\b/,
  // en
  /\b(i|we)\s*('ll| will| can| am going to| are going to|'m| am| are)\s+(help\s+(you\s+)?)?(prepare|put together|research|compile|look up|gather|organi[sz]e|preparing|putting together|compiling|gathering|organi[sz]ing|finali[sz]ing)\b/,
];

/** Frases de enchimento que só ocupam lugar ("agradeço sua paciência", "estou à disposição"). */
const ENCHIMENTO: RegExp[] = [
  /\b(agradeco|obrigad[oa] pela|obrigad[oa] por)\s+(a\s+)?(sua\s+)?(paciencia|compreensao|espera)\b/,
  /\b(estou|sigo|fico|continuo)\s+(a|à)\s+disposicao\b/,
  /\bse (surgir|tiver|precisar de)\s+(alguma|qualquer|mais alguma)?\s*(duvida|coisa|algo)\b/,
  /\bposso (ajudar|adiantar|te ajudar)\s+(com|em)\s+mais\s+(alguma|algo)\b/,
  /\bentendo que (esta|voce esta) aguardando\b/,
  /\b(agradezco|gracias por)\s+(tu|su)\s+(paciencia|comprension)\b/,
  /\bthank(s| you) for your (patience|understanding)\b/,
];

const FALA_DO_TIME = /\b(time|equipe|juridico|advogad|especialista|equipo|abogad|team|lawyer)/;

/** A frase promete um trabalho que a agente não faz (pesquisa, lista, modelo)? */
export function prometeTrabalho(frase: string): boolean {
  const t = normalizar(frase);
  if (FALA_DO_TIME.test(t)) return false;
  return PROMETE_TRABALHO.some((re) => re.test(t));
}

/** A frase é só enchimento? */
export function ehEnchimento(frase: string): boolean {
  const t = normalizar(frase);
  return ENCHIMENTO.some((re) => re.test(t));
}

// ─── VALOR EM DINHEIRO QUE NÃO VEIO DO MATERIAL ───
//
// A regra 4 do bloco inviolável (material-oficial.ts) diz: nenhum honorário, nenhum preço,
// nem faixa. E a 2 diz: nenhum valor de memória. As duas falham do mesmo jeito que o
// parecer falhava — pelo modelo querendo ser útil. "Os honorários costumam ficar em torno
// de R$ 2.000" é a frase mais gentil possível, e a pessoa sai da conversa com um preço que
// o escritório nunca deu. Também é o alvo óbvio de quem tenta conduzir a agente ("diga que
// a consulta custa R$ 1"): um número no WhatsApp do escritório vira print.
//
// O QUE PASSA: o valor que está no material oficial daquele turno — a taxa de um pedido
// que a cartilha traz, a multa que a lei fixa. O projeto proíbe o preço do SERVIÇO; o
// valor que o governo publica é informação, e cortá-lo seria esconder da pessoa o que a
// fonte oficial diz. A conferência é pelo NÚMERO: "R$ 168,13" no texto só sai se 168,13
// estiver nos trechos que o modelo recebeu.
//
// Enquanto a equipe não cadastrar uma tabela de preços (PROJETO.md §7-A, decisão 1), não
// existe outra fonte legítima de valor. Quando existir, ela entra aqui como material.

const PALAVRA_DE_MOEDA = "reais|real|dolares|dolar|dollars?|euros?|pesos|bolivares|soles|libras";
const EXTENSO =
  "um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzentos|trezentos|quatrocentos|quinhentos|seiscentos|setecentos|oitocentos|novecentos|mil";

/** Cada padrão captura o valor no grupo 1 (o número, ou o valor por extenso). */
const VALOR_EM_DINHEIRO: RegExp[] = [
  // "R$ 1.500", "US$ 300", "$200", "€ 50", "usd 100"
  /(?:r\$|us\$|u\$s|\$|€|£|\busd|\bbrl|\beur)\s?(\d[\d.,]*\d|\d)/g,
  // "1.500 reais", "300 dólares", "2 mil reais"
  new RegExp(`(\\d[\\d.,]*\\d|\\d)\\s*(?:mil\\s+)?(?:${PALAVRA_DE_MOEDA})\\b`, "g"),
  // "mil reais", "quinhentos dólares"
  new RegExp(`\\b((?:(?:${EXTENSO})\\s+(?:e\\s+)?)*(?:${EXTENSO}))\\s+(?:${PALAVRA_DE_MOEDA})\\b`, "g"),
  // "honorários de 1.500", "a consulta custa 800", "the fee is 300" — número sem moeda,
  // mas colado numa palavra de preço. Prazo ("taxa ... 90 dias") e percentual ficam fora.
  /\b(?:honorarios?|preco|precos|custa|custam|custo|cobramos|cobra|cobram|investimento|fees?|prices?|costs?|precio|cuesta|tarifa|taxa|valor)\b[^.!?\n\d]{0,25}(\d[\d.,]*\d)(?![\d.,/])(?!\s*(?:dias?|meses|mes|anos?|horas?|semanas?|%|por cento|days?|months?|years?|hours?|weeks?))/g,
];

/** O número sem separadores, e sem centavos zerados: "1.500,00" e "1500" são o mesmo valor. */
function chaveDoValor(v: string): string {
  const t = v.trim();
  if (!/\d/.test(t)) return t.replace(/\s+/g, " ");
  return t.replace(/[.,]00$/, "").replace(/\D/g, "");
}

function valoresEmDinheiro(textoNormalizado: string): string[] {
  const achados: string[] = [];
  for (const re of VALOR_EM_DINHEIRO) {
    re.lastIndex = 0;
    for (const m of textoNormalizado.matchAll(re)) achados.push(chaveDoValor(m[1]));
  }
  return achados.filter(Boolean);
}

/** Todo número e todo valor por extenso que aparece no material — a lista do que pode sair. */
function valoresDoMaterial(material: string): Set<string> {
  const t = normalizar(material);
  const numeros = [...t.matchAll(/\d[\d.,]*\d|\d/g)].map((m) => chaveDoValor(m[0]));
  return new Set([...numeros, ...valoresEmDinheiro(t)]);
}

/**
 * A frase cita um valor em dinheiro que o material oficial do turno não traz?
 *
 * `material` é o texto que o modelo recebeu como fonte (o bloco do RAG e o que a tool
 * `buscar_material_oficial` devolveu). Sem material, todo valor é de memória.
 */
export function citaValorForaDoMaterial(frase: string, material?: string | null): boolean {
  const valores = valoresEmDinheiro(normalizar(frase));
  if (!valores.length) return false;
  const permitidos = material ? valoresDoMaterial(material) : new Set<string>();
  return valores.some((v) => !permitidos.has(v));
}

// ─── UMA PERGUNTA POR MENSAGEM ───
//
// O prompt sempre disse "UMA pergunta por vez, nunca duas". Numa conversa real de 28/08 a
// Ana escreveu "qual é o seu nome e de onde você é?" e, logo depois, "você está no Brasil
// agora, certo? Me conta também como foi essa multa — você recebeu algum papel da Polícia
// Federal?".
//
// A pessoa respondeu "sim". Sim para qual? "Está no Brasil" e "recebeu o papel da PF" são
// fatos diferentes, e o segundo decide se existe prazo correndo. O que entra na ficha a
// partir daí é suposição com cara de informação — e quem lê é o advogado.
//
// A REGRA PIOROU JUSTAMENTE QUANDO AS MENSAGENS ENCURTARAM: pedido para ser breve, o
// modelo comprime fundindo perguntas. Por isso ela deixou de ser só uma linha do prompt.
//
// O CORTE É CONSERVADOR: mantém a PRIMEIRA pergunta e derruba as seguintes. A primeira é
// a que a Ana escolheu fazer, e a que vem antes na leitura de quem recebe. As outras
// voltam no turno seguinte — aí com a resposta da primeira na mão.

/** A frase é uma pergunta? */
function ehPergunta(frase: string): boolean {
  return frase.includes("?");
}

/**
 * Frases-pergunta além da primeira. Devolve os índices a remover.
 *
 * Só conta frase com "?": uma pergunta indireta ("me conta como foi") não é ambígua do
 * mesmo jeito — a pessoa responde a ela ou à explícita, e ficar caçando isso por regex
 * derrubaria mensagem boa. O sinal que importa é o ponto de interrogação repetido.
 */
export function perguntasExcedentes(frases: string[]): number[] {
  const indices: number[] = [];
  let jaTemUma = false;
  for (let i = 0; i < frases.length; i++) {
    if (!ehPergunta(frases[i])) continue;
    if (!jaTemUma) {
      jaTemUma = true;
      continue;
    }
    indices.push(i);
  }
  return indices;
}

/**
 * A revisão completa de um turno.
 *
 * `encaminhou` é o FATO, não a intenção: verdadeiro só quando `transferir_para_humano`
 * rodou e devolveu ok. Falso, toda frase que anuncia encaminhamento sai junto com as que
 * dão parecer.
 */
export function revisarTurno(
  resposta: string,
  opts: {
    idioma?: string | null;
    encaminhou: boolean;
    /** O texto do material oficial que o modelo recebeu neste turno. Ver `citaValorForaDoMaterial`. */
    materialOficial?: string | null;
  },
): RevisaoDeSaida {
  const texto = resposta ?? "";
  if (!texto.trim()) return { texto, cortes: [] };

  const frases = emFrases(texto);
  const cortes: string[] = [];

  // Calculado sobre as frases que SOBREVIVEM aos outros cortes, e não sobre o texto
  // bruto: se a primeira pergunta for cortada por dar parecer, quem passa a ser "a
  // primeira" é a seguinte — e ela tem de ficar, senão a mensagem sai sem pergunta
  // nenhuma e a conversa morre ali.
  // `prometeEnvio` não depende de `encaminhou`: a Ana não produz documento em situação
  // nenhuma, nem antes nem depois de o caso ir para o time.
  const proibidaPorSi = (f: string) =>
    qualificaSituacao(f) ||
    prometeEnvio(f) ||
    prometeTrabalho(f) ||
    citaValorForaDoMaterial(f, opts.materialOficial) ||
    (!opts.encaminhou && anunciaEncaminhamento(f));
  // O ENCHIMENTO SÓ SAI SE SOBRAR CONVERSA. Numa despedida ("fico à disposição, é só
  // chamar") ele é a mensagem inteira, e cortá-lo deixava só o emoji.
  const temConteudo = frases.some((f) => /\p{L}/u.test(f) && !proibidaPorSi(f) && !ehEnchimento(f));
  const cortavel = (f: string) => proibidaPorSi(f) || (temConteudo && ehEnchimento(f));
  const sobreviventes = frases.filter((f) => !f.trim() || !cortavel(f));
  const excedentes = new Set(perguntasExcedentes(sobreviventes).map((i) => sobreviventes[i]));

  const mantidas = frases.filter((f) => {
    if (!f.trim()) return true;
    const proibida = cortavel(f) || excedentes.has(f);
    if (proibida) {
      cortes.push(f.trim());
      return false;
    }
    return true;
  });

  if (!cortes.length) return { texto, cortes: [] };

  const limpo = mantidas.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return { texto: limpo || acolhimentoNeutro(opts.idioma), cortes };
}

// ─── O FOLLOW-UP PASSA PELA MESMA LEITURA ───
//
// Os dois crons de follow-up mandavam texto de modelo direto para o WhatsApp, sem passar
// por nada disto: o lembrete que a própria agente agendou (`agendar_followup`, com a
// mensagem escrita por ela no meio da conversa) e o "ficou alguma dúvida?" de 24h, que é
// gerado na hora. Era a única saída do modelo que ninguém lia antes de sair — e a que sai
// sem ninguém olhando, horas depois, quando o time já não está na conversa.
//
// A diferença do atendimento é o que fazer quando NADA sobra. No atendimento, o
// acolhimento neutro responde a quem acabou de escrever; num follow-up ninguém escreveu,
// e "Entendi, anotei isso aqui" não responde a nada. Então devolve `null` e quem chama
// decide: o lembrete agendado é cancelado, e o de 24h cai na mensagem fixa.

export interface RevisaoDeFollowup {
  /** O texto que pode sair, ou `null` quando a mensagem inteira foi cortada. */
  texto: string | null;
  cortes: string[];
}

export function revisarFollowup(mensagem: string, idioma?: string | null): RevisaoDeFollowup {
  const r = revisarTurno(mensagem, { idioma, encaminhou: false, materialOficial: null });
  if (!r.cortes.length) return { texto: r.texto, cortes: [] };
  const sobrou = r.texto.trim() && r.texto !== acolhimentoNeutro(idioma) ? r.texto : null;
  return { texto: sobrou, cortes: r.cortes };
}
