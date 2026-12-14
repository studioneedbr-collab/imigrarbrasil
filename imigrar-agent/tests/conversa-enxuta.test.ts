import { describe, expect, it } from "vitest";
import { deveFicarCalada, pediuServico, semNomeComoVocativo, soConcordou } from "@/lib/agent/enxuto";
import { ehEnchimento, prometeTrabalho, revisarTurno } from "@/lib/agent/verificador-de-saida";
import { avaliarTransferencia } from "@/lib/agent/transfer-gate";
import { avaliarImpasse } from "@/lib/agent/anti-loop";

// As frases são as da conversa da Ivanete (12/12), que o Walter mandou para revisar.

describe("ok não pede resposta", () => {
  it.each(["Ok", "Tá bom", "Certo", "Fico no aguardo", "Só no aguardo mesmo", "Estou no aguardo viu", "Esperando tá", "Kkk", "Obrigado", "👍", "ok obrigado"])(
    "%s é só concordância",
    (f) => expect(soConcordou(f)).toBe(true),
  );

  it.each(["Sim", "Não", "Sim quero", "Tenho todos os dados dele", "Ok, e quanto custa?", "ok mas qual o prazo", "Manda as instituições disponíveis"])(
    "%s pede continuação",
    (f) => expect(soConcordou(f)).toBe(false),
  );

  it("fica calada depois de uma resposta dela", () => {
    expect(
      deveFicarCalada({
        falasDeAgora: ["Ok"],
        ultimaRespostaDoAgente: "Isso faz parte do atendimento do time jurídico.",
        pediuConfirmacao: false,
      }),
    ).toBe(true);
    expect(deveFicarCalada({ falasDeAgora: ["Tá bom", "Fico no aguardo"], ultimaRespostaDoAgente: "x", pediuConfirmacao: false })).toBe(true);
  });

  it("responde quando o ok é o sim do encaminhamento, ou quando ela ainda não falou", () => {
    expect(deveFicarCalada({ falasDeAgora: ["Ok"], ultimaRespostaDoAgente: "Posso passar o seu caso?", pediuConfirmacao: true })).toBe(false);
    expect(deveFicarCalada({ falasDeAgora: ["Ok"], ultimaRespostaDoAgente: "", pediuConfirmacao: false })).toBe(false);
    expect(deveFicarCalada({ falasDeAgora: ["Ok", "e o valor?"], ultimaRespostaDoAgente: "x", pediuConfirmacao: false })).toBe(false);
  });
});

describe("o nome dela não abre toda mensagem", () => {
  it.each([
    ["Ivanete, agradeço sua compreensão e paciência. Estou aqui.", "Agradeço sua compreensão e paciência. Estou aqui."],
    ["Perfeito, Ivanete. Vou finalizar isso.", "Perfeito. Vou finalizar isso."],
    ["Fico feliz em ver seu bom humor, Ivanete. Deseja que eu siga?", "Fico feliz em ver seu bom humor. Deseja que eu siga?"],
    ["Certo, Ivanete.", "Certo."],
  ])("%s", (antes, depois) => expect(semNomeComoVocativo(antes, "Ivanete Pereira")).toBe(depois));

  it("o nome como parte da frase fica", () => {
    const t = "A carta precisa do endereço da Ivanete Pereira.";
    expect(semNomeComoVocativo(t, "Ivanete Pereira")).toBe(t);
  });
});

describe("não promete trabalho do serviço", () => {
  it.each([
    "Vou reunir algumas opções de instituições na Paraíba que oferecem cursos nas áreas de tecnologia.",
    "Posso preparar um modelo simples de carta-convite para você.",
    "Estou finalizando a lista das instituições e escolas na Paraíba.",
    "Posso ajudar a buscar contatos de algumas federações ou clubes, se desejar.",
    "Assim que estiver pronto, aviso para que possa enviar ao seu amigo.",
    "Se quiser, posso ajudar a organizar essa lista completa para o pedido.",
  ])("corta: %s", (f) => expect(prometeTrabalho(f)).toBe(true));

  it.each([
    "Posso pedir para o time jurídico falar com você?",
    "Isso faz parte do atendimento do time jurídico, que cuida do caso inteiro.",
    "Para o visto de estudante, ele precisa da matrícula na instituição de ensino.",
  ])("mantém: %s", (f) => expect(prometeTrabalho(f)).toBe(false));

  it.each(["Agradeço sua paciência, Ivanete.", "Se surgir alguma dúvida nesse meio tempo, estou à disposição.", "Posso ajudar com mais alguma coisa enquanto isso?"])(
    "enchimento: %s",
    (f) => expect(ehEnchimento(f)).toBe(true),
  );

  it("a mensagem da Ivanete sai sem promessa e sem enchimento", () => {
    const r = revisarTurno(
      "Estou reunindo as opções de instituições e escolas na Paraíba. Assim que tiver a lista organizada, envio para você. A inscrição é feita no site de cada instituição.",
      { encaminhou: false, idioma: "pt" },
    );
    expect(r.texto).toBe("A inscrição é feita no site de cada instituição.");
  });
});

describe("pedir lista ou modelo é pedir o serviço", () => {
  it.each([
    "Qual intituicao ba paraiba ele pode conceguir a carta",
    "Eu quero o nome das instituição",
    "Manda as instituições disponíveis e escolas que ele possa fazer a escrição",
    "Pode colocar as escolas também? manda a lista",
    "me manda um modelo de carta convite",
  ])("%s", (f) => expect(pediuServico(f)).toBe(true));

  it.each(["O visto vitem que vim fazer o curso esportivo", "Só não tenho o comprovante financeiro", "Ok"])("não: %s", (f) =>
    expect(pediuServico(f)).toBe(false),
  );

  it("libera o encaminhamento desde a primeira mensagem", () => {
    expect(avaliarTransferencia({ userTurns: 1, temNome: false, ultimaMensagem: "quero o nome das instituições" }).liberado).toBe(true);
  });
});

describe("as promessas que ainda escapavam no replay", () => {
  it.each([
    "Posso iniciar essa busca para você.",
    "Gostaria que eu fizesse essa pesquisa?",
    "Quer que eu envie esse modelo agora?",
    "Posso ajudar a orientar como elaborar essa carta para que atenda aos requisitos do consulado.",
    "Posso incluir escolas técnicas e outras instituições que oferecem cursos na Paraíba.",
  ])("corta: %s", (f) => expect(prometeTrabalho(f)).toBe(true));

  it("tem instituição que ele possa... é pedir o serviço", () => {
    expect(pediuServico("Na Paraíba tem instituição que ele possa fazer escrição on-laine")).toBe(true);
    expect(pediuServico("Não ele quer vim tem como conseguir carta em que estituição")).toBe(true);
  });
});

describe("pedido do serviço não vira pergunta de ficha", () => {
  // 12/12: a agente repetiu a promessa das escolas e a rede mandou "você está no Brasil ou
  // no exterior?" para quem pedia a lista para um amigo em Angola.
  const base = {
    novaResposta: "Posso incluir escolas técnicas e outras instituições na Paraíba. Vou organizar essas opções.",
    respostasAnteriores: ["Posso incluir escolas técnicas e outras instituições na Paraíba. Vou organizar essas opções."],
    ultimaMensagemDoCliente: "Pra mim enviar pra ele",
    setor: "comercial" as const,
    jaTransferiu: false,
    faltamNoDossie: ["onde a pessoa está agora (no Brasil ou no exterior)"],
    perguntasAoCliente: ["você está no Brasil ou no exterior neste momento"],
  };
  it("sem pedido do serviço, ainda destrava com a pergunta", () => {
    expect(avaliarImpasse(base)?.acao).toBe("destravar");
  });
  it("com pedido do serviço, passa ao time", () => {
    const r = avaliarImpasse({ ...base, pediuServico: true });
    expect(r?.acao).toBe("encaminhar");
    expect(r?.msg).not.toMatch(/Brasil ou no exterior/);
  });
  it("as falas dela contam como pedido do serviço", () => {
    expect(pediuServico("Pode colocar as escolas também?\nPra mim enviar pra ele")).toBe(true);
    expect(pediuServico("Manda as instituições disponíveis e escolas que ele possa fazer a escrição")).toBe(true);
  });
});
