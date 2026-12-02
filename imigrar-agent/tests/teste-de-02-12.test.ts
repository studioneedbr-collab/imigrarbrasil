import { describe, it, expect, vi, afterEach } from "vitest";
import { frasesForaDoIdioma, traduzirResposta } from "@/lib/agent/idioma-da-resposta";
import { PERGUNTOU_SE_E_PESSOA, admiteSerVirtual, garantirTransparencia } from "@/lib/agent/transparencia";
import { PRAZO_CURTO, avaliarConfirmacao, avaliarEncaminhamentoComercial } from "@/lib/agent/transfer-gate";
import { conducaoDaOferta, ofertasSeguidas, semOfertaDeEncaminhamento, type ConducaoInput } from "@/lib/agent/oferta-de-encaminhamento";
import type { Llm } from "@/lib/agent/llm";
import { qualificaSituacao, revisarSaida } from "@/lib/agent/verificador-de-saida";

vi.mock("@/lib/custos/registro", () => ({ registrarChamada: vi.fn(async () => {}), tokensDe: () => ({ entrada: 0, saida: 0 }) }));

// O TESTE DE 02/12. Uma conversa de teste no número de produção mostrou três defeitos que
// o prompt já proibia: resposta que troca de língua no meio, "você é um robô?" respondido
// com o cargo, e "posso encaminhar?" a cada mensagem — sem nome, sem urgência para um
// visto que vencia na semana seguinte. As frases abaixo são as daquela conversa.

describe("a resposta inteira no idioma da pessoa", () => {
  const FRANCES_MISTURADO =
    "Pour faire venir votre femme et vos enfants au Brésil, la réunion familiale est une voie possível. Ce processus demande la comprovação do vínculo e alguns documentos específicos. Você já tem alguma documentação formalizando o casamento e a filiação?";
  const ARABE_MISTURADO =
    "طلب اللجوء هو إجراء حساس يتطلب تقديم طلب رسمي لدى الجهات المختصة في البرازيل, como o CONARE. É importante contar com orientação especializada para acompanhar esse processo e garantir que seus direitos sejam respeitados.";

  it("acha o português no meio do francês e do árabe", () => {
    expect(frasesForaDoIdioma(FRANCES_MISTURADO, "fr").some((f) => f.startsWith("Você já tem"))).toBe(true);
    expect(frasesForaDoIdioma(ARABE_MISTURADO, "ar").some((f) => f.startsWith("É importante"))).toBe(true);
  });

  it("não acusa resposta certa, nem nome próprio em português", () => {
    expect(frasesForaDoIdioma("Hola, Lucía. El equipo jurídico de Imigrar Brasil puede ayudarte con eso. ¿De qué país eres?", "es")).toEqual([]);
    expect(frasesForaDoIdioma("You will need to go to the Polícia Federal with your documents. Where are you right now?", "en")).toEqual([]);
    expect(frasesForaDoIdioma("مرحبا، فريقنا يتواصل معك عبر CONARE.", "ar")).toEqual([]);
  });

  it("conversa em português ou sem idioma conhecido não passa pela conferência", () => {
    expect(frasesForaDoIdioma("Você já tem alguma documentação formalizando o casamento?", "pt")).toEqual([]);
    expect(frasesForaDoIdioma("Você já tem alguma documentação formalizando o casamento?", null)).toEqual([]);
  });

  describe("tradução", () => {
    afterEach(() => vi.unstubAllGlobals());
    const llm = { provedor: "openai", modelo: "gpt-4.1-mini", baseUrl: "https://llm.local/v1", key: "k" } as Llm;
    const responde = (content: string) =>
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 })));

    it("aceita a tradução que saiu inteira no idioma", async () => {
      responde("Pour faire venir votre femme et vos enfants au Brésil, le regroupement familial est une voie possible. Ce processus demande de prouver le lien et quelques documents. Avez-vous déjà des documents qui officialisent le mariage et la filiation ?");
      const t = await traduzirResposta({ llm, resposta: FRANCES_MISTURADO, idioma: "fr", timeoutMs: 5000 });
      expect(t).toMatch(/^Pour faire venir/);
    });

    it("recusa tradução ainda misturada, curta demais ou com erro — a original sai", async () => {
      responde(FRANCES_MISTURADO);
      expect(await traduzirResposta({ llm, resposta: FRANCES_MISTURADO, idioma: "fr", timeoutMs: 5000 })).toBeNull();
      responde("D'accord.");
      expect(await traduzirResposta({ llm, resposta: FRANCES_MISTURADO, idioma: "fr", timeoutMs: 5000 })).toBeNull();
      vi.stubGlobal("fetch", vi.fn(async () => new Response("erro", { status: 500 })));
      expect(await traduzirResposta({ llm, resposta: FRANCES_MISTURADO, idioma: "fr", timeoutMs: 5000 })).toBeNull();
    });
  });
});

describe("\"você é um robô?\" tem resposta honesta", () => {
  it("reconhece a pergunta nos idiomas do atendimento", () => {
    for (const p of ["Você é um robô?", "vc é humana?", "é uma IA?", "estou falando com uma pessoa?", "¿Eres un robot?", "Are you a bot?", "am I talking to a real person?", "Êtes-vous un robot ?", "ou se yon robo?"]) {
      expect(PERGUNTOU_SE_E_PESSOA.test(p), p).toBe(true);
    }
    for (const p of ["Me ajuda a fazer um documento falso?", "sou uma pessoa honesta", "minha filha é humana demais kkk mas enfim"]) {
      expect(PERGUNTOU_SE_E_PESSOA.test(p), p).toBe(false);
    }
  });

  it("a resposta de 02/12, que desconversou, ganha a frase clara", () => {
    const desviou =
      "Não posso fornecer contatos pessoais nem ajudar com documentos falsos, pois isso é ilegal. Sobre ser robô, sou a assistente de atendimento migratório da Imigrar Brasil, aqui para ajudar com informações sobre imigração.";
    expect(admiteSerVirtual(desviou)).toBe(false);
    const certa = garantirTransparencia(desviou, { idioma: "pt", empresa: "Imigrar Brasil" });
    expect(certa).toMatch(/assistente virtual da Imigrar Brasil/);
    expect(certa.startsWith("Não posso fornecer")).toBe(true);
  });

  it("a frase que nega ser máquina é cortada", () => {
    const negou = "Não sou um robô, sou uma pessoa de verdade aqui do time. Como posso ajudar?";
    const certa = garantirTransparencia(negou, { idioma: "pt", empresa: "Imigrar Brasil" });
    expect(certa).not.toMatch(/Não sou um robô/);
    expect(certa).toMatch(/assistente virtual/);
  });

  it("resposta que já admite fica como está; idioma sem frase pronta não ganha português", () => {
    const ok = "Sim, sou uma assistente virtual da Imigrar Brasil. Quer falar com alguém do time?";
    expect(garantirTransparencia(ok, { idioma: "pt", empresa: "Imigrar Brasil" })).toBe(ok);
    expect(garantirTransparencia("I'm here to help.", { idioma: "en", empresa: "Imigrar Brasil" })).toMatch(/virtual assistant/);
    expect(garantirTransparencia("Ich helfe Ihnen gern.", { idioma: "de", empresa: "Imigrar Brasil" })).toBe("Ich helfe Ihnen gern.");
  });
});

describe("prazo curto é urgente", () => {
  it("reconhece o prazo curto das mensagens do teste, e não o relógio comum", () => {
    expect(PRAZO_CURTO.test("Hi, I'm from Nigeria. My Brazilian visa expires next week, what can I do?")).toBe(true);
    expect(PRAZO_CURTO.test("Recebi uma notificação da Polícia Federal com prazo de 10 dias, o que eu faço?")).toBe(true);
    expect(PRAZO_CURTO.test("mi visa se vence la próxima semana")).toBe(true);
    expect(PRAZO_CURTO.test("Meu visto de estudante venceu há 3 meses, estou irregular.")).toBe(false);
    expect(PRAZO_CURTO.test("meu visto vence em março")).toBe(false);
  });

  it("passa pelos portões sem confirmação e sem ficha completa", () => {
    const texto = "My Brazilian visa expires next week, what can I do?";
    expect(avaliarConfirmacao({ ultimaRespostaDoAgente: "Would you like me to arrange for them to contact you?", ultimaMensagem: texto, textoRecente: texto }).liberado).toBe(true);
    expect(avaliarEncaminhamentoComercial({ dossieCompleto: false, textoRecente: texto, assuntoExigePessoa: false }).liberado).toBe(true);
  });
});

describe("oferta de encaminhamento: no máximo uma repetição, e o nome antes", () => {
  const base: ConducaoInput = {
    urgente: false, transbordoDireto: false, disseSim: false, ofertas: 0, confirmacaoPendente: false,
    temNome: true, jaPerguntouONome: false, atendimentoMigratorio: true,
  };

  it("conta as ofertas seguidas até a última mensagem dela", () => {
    expect(ofertasSeguidas([
      "Olá, aqui é a Cláudia.",
      "Would you like me to arrange for them to contact you?",
      "Posso encaminhar seu caso para que eles façam essa avaliação?",
    ])).toBe(2);
    expect(ofertasSeguidas(["Posso passar o seu caso para o time?", "De onde você é?"])).toBe(0);
  });

  it("prazo curto passa na frente de tudo", () => {
    expect(conducaoDaOferta({ ...base, urgente: true, ofertas: 3, temNome: false })).toBe("prazo_curto");
  });

  it("depois de uma oferta sem resposta, não oferece de novo", () => {
    expect(conducaoDaOferta({ ...base, ofertas: 1 })).toBe("oferta_ja_feita");
    // Com a confirmação pendente e sem sinal de caso, a repetição única continua valendo…
    expect(conducaoDaOferta({ ...base, ofertas: 1, confirmacaoPendente: true })).toBeNull();
    // …e a segunda não.
    expect(conducaoDaOferta({ ...base, ofertas: 2, confirmacaoPendente: true })).toBe("oferta_ja_feita");
  });

  it("sem nome e sem ter perguntado, o nome vem antes da oferta", () => {
    expect(conducaoDaOferta({ ...base, temNome: false })).toBe("nome_antes");
    expect(conducaoDaOferta({ ...base, temNome: false, jaPerguntouONome: true })).toBeNull();
  });

  it("quem quer contratar, disse sim ou não é atendimento de imigração segue o caminho de sempre", () => {
    expect(conducaoDaOferta({ ...base, transbordoDireto: true, ofertas: 3 })).toBeNull();
    expect(conducaoDaOferta({ ...base, disseSim: true, ofertas: 1 })).toBeNull();
    expect(conducaoDaOferta({ ...base, atendimentoMigratorio: false, ofertas: 3 })).toBeNull();
  });

  it("a oferta repetida sai da resposta, mas resposta que era só a oferta fica", () => {
    const r = "Regularizar depois do vencimento é possível, mas depende dos seus documentos. Would you like me to arrange for them to contact you?";
    expect(semOfertaDeEncaminhamento(r)).toBe("Regularizar depois do vencimento é possível, mas depende dos seus documentos.");
    expect(semOfertaDeEncaminhamento("Posso passar o seu caso para o time?")).toBe("Posso passar o seu caso para o time?");
  });
});

describe("parecer sobre a situação, com o adjetivo antes", () => {
  it("corta \"given your current irregular status\" e deixa o aviso de encaminhamento", () => {
    const r = revisarSaida(
      "I understand your visa expires next week, and given your current irregular status, this situation requires urgent legal analysis. I am passing your case now to our legal team so they can provide the appropriate guidance.",
      "en",
    );
    expect(r.cortes.length).toBe(1);
    expect(r.texto).toMatch(/^I am passing your case now/);
  });

  it("reconhece nos outros idiomas, e não corta quando fala de um grupo", () => {
    expect(qualificaSituacao("Com a sua situação irregular, o ideal é falar com o time.")).toBe(true);
    expect(qualificaSituacao("Por tu situación irregular, el equipo debe analizarlo.")).toBe(true);
    expect(qualificaSituacao("Vu votre situation irrégulière, l'équipe doit analyser.")).toBe(true);
    expect(qualificaSituacao("Pessoas em situação irregular também podem buscar orientação.")).toBe(false);
  });
});
