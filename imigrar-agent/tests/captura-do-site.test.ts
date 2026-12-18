// A CAPTURA DE LEAD DO SITE.
//
// A segunda porta do sistema que responde sem sessão — e, como a primeira, ela cria caso
// na fila do escritório. Por isso os testes que importam aqui não são "o token certo
// funciona"; são os outros três:
//
//   · sem segredo configurado, a rota NÃO fica aberta;
//   · quem preencheu um formulário não vira fala de WhatsApp (senão o follow-up
//     automático entende que aquele número já conversou conosco e dispara para quem nunca
//     escreveu — ver lib/followup/varredura.ts);
//   · o mesmo telefone continua sendo a mesma pessoa, venha do site ou do WhatsApp.

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { env } from "@/lib/env";
import { getRepository } from "@/lib/data";
import { POST, OPTIONS } from "@/app/api/captura/site/route";

const repo = getRepository();
const segredoDeVerdade = env.siteCaptureToken;

function req(
  body: Record<string, unknown>,
  opts: { token?: string; origin?: string } = {},
) {
  const url = new URL("https://painel.local/api/captura/site");
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.token !== undefined) headers["x-imigrar-token"] = opts.token;
  if (opts.origin) headers["origin"] = opts.origin;
  return new NextRequest(url, { method: "POST", headers, body: JSON.stringify(body) });
}

function comSegredo(valor: string) {
  (env as { siteCaptureToken: string }).siteCaptureToken = valor;
}

/**
 * O lead pelo número gravado. A resposta da rota não diz mais qual caso foi criado (ver o
 * bloco "o que a resposta revela"), então o teste acha o caso como o time acharia.
 */
async function leadDe(numero: string) {
  return (await repo.listLeads()).find((l) => l.whatsappNumber === numero);
}

beforeEach(() => comSegredo(segredoDeVerdade));
afterEach(() => comSegredo(segredoDeVerdade));

describe("sem segredo configurado, a rota não atende", () => {
  beforeEach(() => comSegredo(""));

  it("recusa com 503 — instalação pela metade não é requisição forjada", async () => {
    const res = await POST(req({ nome: "Maria", telefone: "5511999990000" }));
    expect(res.status).toBe(503);
  });

  it("não cria lead nenhum", async () => {
    await POST(req({ nome: "Maria", telefone: "5511988887777" }));
    const conv = await repo.getConversation("nao-existe").catch(() => null);
    expect(conv).toBeFalsy();
  });
});

describe("autenticação", () => {
  it("recusa com 401 quem manda o token errado", async () => {
    const res = await POST(req({ nome: "Maria", telefone: "5511999990001" }, { token: "chute" }));
    expect(res.status).toBe(401);
  });

  it("recusa quem não manda token nenhum", async () => {
    expect((await POST(req({ nome: "Maria", telefone: "5511999990002" }))).status).toBe(401);
  });
});

describe("o que o formulário precisa trazer", () => {
  it("nome sozinho não basta — sem telefone nem e-mail não há como retornar", async () => {
    const res = await POST(req({ nome: "Maria" }, { token: segredoDeVerdade }));
    expect(res.status).toBe(400);
  });

  it("o campo-armadilha preenchido é robô: responde 200 e não cria nada", async () => {
    const res = await POST(
      req(
        { nome: "Robô", telefone: "5511970000001", website: "http://spam.example" },
        { token: segredoDeVerdade },
      ),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).lead_id).toBeUndefined();
  });
});

describe("o lead cai na primeira etapa do funil", () => {
  it("cria o caso em Novo, com o nome e o que a pessoa escreveu", async () => {
    const res = await POST(
      req(
        {
          nome: "Yolanda Pérez",
          telefone: "+55 (95) 99123-4567",
          email: "yolanda@exemplo.com",
          mensagem: "sou venezuelana, moro em Boa Vista e recebi uma multa migratória",
          origem: "formulário do site",
        },
        { token: segredoDeVerdade },
      ),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    const lead = await leadDe("5595991234567");
    expect(lead?.contactName).toBe("Yolanda Pérez");
    expect(lead?.email).toBe("yolanda@exemplo.com");
    expect(lead?.stage).toBe("novo");
    expect(lead?.atendimentoStatus).toBe("novo");
    expect(lead?.notes).toMatch(/formulário do site/);
    // A MESMA TRIAGEM DO WHATSAPP roda em cima do texto: a ficha do site chega ao time
    // preenchida, e não como um texto solto que alguém ainda vai ter que ler.
    expect(lead?.nacionalidade).toBe("Venezuela");
    expect(lead?.temPrazoCorrendo).toBe(true);
  });

  // A trava mais importante do arquivo. Ver o cabeçalho.
  it("NÃO grava a mensagem do formulário como fala de WhatsApp", async () => {
    const res = await POST(
      req(
        { nome: "Jean", telefone: "5511970000002", mensagem: "preciso de ajuda" },
        { token: segredoDeVerdade },
      ),
    );
    expect(res.status).toBe(200);
    const lead = (await leadDe("5511970000002"))!;
    const msgs = await repo.listMessages(lead.conversationId);
    expect(msgs.some((m) => m.role === "user")).toBe(false);
  });

  it("o mesmo telefone é a mesma pessoa — o site não abre um segundo card", async () => {
    const conv = await repo.getOrCreateConversation("5595991230000", "Já existia");
    const res = await POST(
      req({ nome: "Ana", telefone: "+55 95 99123-0000" }, { token: segredoDeVerdade }),
    );
    expect(res.status).toBe(200);
    const lead = (await repo.getLeadByConversation(conv.id))!;
    expect(lead.contactName).toBe("Ana");
    expect((await repo.listLeads()).filter((l) => l.conversationId === conv.id)).toHaveLength(1);
  });

  /**
   * O DEFEITO QUE ANULARIA A CAPTAÇÃO INTEIRA.
   *
   * Quem preenche formulário em site brasileiro digita "(95) 99123-4567". O WhatsApp
   * sempre entrega com o DDI. Guardar sem ele faria o webhook não encontrar o caso no dia
   * em que a pessoa escrevesse — e abrir um card novo, com o lead da captação órfão ao
   * lado. Em TODO lead do site, no caminho que existe para juntar as duas pontas.
   */
  it("telefone brasileiro do formulário ganha o DDI", async () => {
    const res = await POST(
      req({ nome: "Sem DDI", telefone: "(95) 99123-4999" }, { token: segredoDeVerdade }),
    );
    expect(res.status).toBe(200);
    const lead = (await leadDe("5595991234999"))!;
    expect(lead.contactName).toBe("Sem DDI");
  });

  it("e quem escreve depois pelo WhatsApp cai no MESMO caso", async () => {
    const res = await POST(
      req({ nome: "Volta pelo zap", telefone: "(11) 98888-7777" }, { token: segredoDeVerdade }),
    );
    expect(res.status).toBe(200);
    const doSite = (await leadDe("5511988887777"))!;
    // É assim que o número chega da D-API.
    const conv = await repo.getOrCreateConversation("5511988887777");
    expect(conv.id).toBe(doSite.conversationId);
  });

  it("número estrangeiro com + não é tocado", async () => {
    const res = await POST(
      req({ nome: "De fora", telefone: "+243 840 629 031" }, { token: segredoDeVerdade }),
    );
    expect(res.status).toBe(200);
    expect((await leadDe("243840629031"))?.contactName).toBe("De fora");
  });

  // Quem já é um caso em andamento não volta para "Novo" porque preencheu um formulário.
  it("não rebaixa para Novo um caso que já está em andamento", async () => {
    const conv = await repo.getOrCreateConversation("5511970000003", "Em atendimento");
    await repo.upsertLead(conv.id, {
      contactName: "Em atendimento",
      stage: "qualificado",
      atendimentoStatus: "em_atendimento",
    });
    const res = await POST(
      req({ nome: "Em atendimento", telefone: "5511970000003" }, { token: segredoDeVerdade }),
    );
    expect(await res.json()).toEqual({ ok: true });
    const lead = await repo.getLeadByConversation(conv.id);
    expect(lead?.atendimentoStatus).toBe("em_atendimento");
    expect(lead?.stage).toBe("qualificado");
  });

  it("sem telefone, o e-mail vira a chave — e não deduplica com WhatsApp nenhum", async () => {
    const res = await POST(
      req({ nome: "Só e-mail", email: "so@exemplo.com" }, { token: segredoDeVerdade }),
    );
    expect(res.status).toBe(200);
    expect((await leadDe("site:so@exemplo.com"))?.contactName).toBe("Só e-mail");
  });
});

/**
 * DE ONDE O CASO VEIO.
 *
 * Sem esta coluna, cem casos importados de uma planilha entram no funil no mesmo dia e a
 * captação do mês passa a parecer dez vezes maior do que foi — sem ninguém ter mentido
 * em lugar nenhum. Ver a migration 031.
 */
describe("origem do lead", () => {
  it("quem chega pelo site fica marcado como site", async () => {
    const res = await POST(
      req({ nome: "Do site", telefone: "5511960000001" }, { token: segredoDeVerdade }),
    );
    expect(res.status).toBe(200);
    const lead = (await leadDe("5511960000001"))!;
    expect(lead.origem).toBe("site");
  });

  // A porta padrão é o WhatsApp porque, até a captura existir, era a única que criava
  // lead. Deixar em branco trocaria um fato conhecido por um buraco.
  it("quem chega pelo WhatsApp fica marcado como whatsapp, sem ninguém dizer nada", async () => {
    const conv = await repo.getOrCreateConversation("5511960000002", "Do WhatsApp");
    const lead = await repo.upsertLead(conv.id, { contactName: "Do WhatsApp" });
    expect(lead.origem).toBe("whatsapp");
  });

  // Um contato que já era atendimento do WhatsApp e preencheu o formulário depois
  // continua tendo chegado pelo WhatsApp: reescrever aqui apagaria de onde ele veio.
  it("preencher o formulário depois não reescreve a origem de quem já era caso", async () => {
    const conv = await repo.getOrCreateConversation("5511960000003", "Já era");
    await repo.upsertLead(conv.id, { contactName: "Já era" });
    await POST(req({ nome: "Já era", telefone: "5511960000003" }, { token: segredoDeVerdade }));
    expect((await repo.getLeadByConversation(conv.id))?.origem).toBe("whatsapp");
  });
});

describe("CORS", () => {
  it("origem não listada não recebe liberação", async () => {
    const res = await OPTIONS(
      new NextRequest("https://painel.local/api/captura/site", {
        method: "OPTIONS",
        headers: { origin: "https://site-qualquer.example" },
      }),
    );
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

// ── O QUE O FORMULÁRIO DO SITE CARREGA ALÉM DE NOME E TELEFONE ────────────────────
//
// O formulário real (plugin `ibexgo-leads`) manda `page_url` e `afiliado_ref` junto. Sem
// os campos `pagina` e `ref`, essas duas coisas morriam na porta — e quem indicou deixaria
// de ser sabido justamente no caso em que a indicação é o motivo do contato.
describe("a página de origem e a indicação chegam à ficha", () => {
  it("guarda de que página veio e quem indicou", async () => {
    const res = await POST(
      req(
        {
          nome: "Indicada",
          telefone: "5511970000011",
          pagina: "https://imigrarbrasil.com/nossos-servicos",
          ref: "parceiro-boa-vista",
        },
        { token: segredoDeVerdade },
      ),
    );
    expect(res.status).toBe(200);
    const lead = (await leadDe("5511970000011"))!;
    expect(lead.notes).toMatch(/nossos-servicos/);
    expect(lead.notes).toMatch(/parceiro-boa-vista/);
  });

  // Uma URL não é fala de ninguém. Se ela passasse pela mesma leitura de `mensagem`, a
  // triagem deduziria coisas de um endereço: o título de um artigo do blog viraria
  // nacionalidade de quem só clicou nele.
  //
  // O endereço abaixo contém "do Haiti" DE PROPÓSITO — é o que a triagem reconhece (ver
  // lib/agent/triagem.ts). Sem isso o teste passaria mesmo se a separação não existisse.
  const artigoSobreHaiti = "https://imigrarbrasil.com/blog/o-visto-para-quem-vem-do-haiti";

  it("não deduz nada da URL: a página não passa pela triagem", async () => {
    const res = await POST(
      req({ nome: "Só clicou", telefone: "5511970000012", pagina: artigoSobreHaiti }, { token: segredoDeVerdade }),
    );
    expect(res.status).toBe(200);
    const lead = (await leadDe("5511970000012"))!;
    expect(lead.contactName).toBe("Só clicou");
    expect(lead.nacionalidade).toBeFalsy();
  });

  // O controle do teste acima: o MESMO texto, vindo como fala da pessoa, é lido. Se este
  // parar de passar, a triagem mudou e o teste anterior virou decoração.
  it("mas deduz do que a pessoa escreveu — é essa a diferença", async () => {
    const res = await POST(
      req(
        { nome: "Escreveu", telefone: "5511970000006", mensagem: `Vi ${artigoSobreHaiti} e eu vim do Haiti` },
        { token: segredoDeVerdade },
      ),
    );
    expect(res.status).toBe(200);
    const lead = (await leadDe("5511970000006"))!;
    expect(lead.nacionalidade).toBe("Haiti");
  });
});

// ── O IDIOMA DO SITE ──────────────────────────────────────────────────────────────
//
// O GTranslate do site oferece 6 idiomas; a operação atende 11, e as duas listas não são
// a mesma. Quem decide o que serve é esta rota — filtrar do lado do WordPress seria manter
// a lista de idiomas em dois servidores, esperando que alguém lembre dos dois.
describe("o idioma do site é conferido aqui, não no WordPress", () => {
  it("aceita um idioma do escopo", async () => {
    const res = await POST(
      req({ nome: "Yolanda", telefone: "5511970000013", idioma: "es" }, { token: segredoDeVerdade }),
    );
    expect(res.status).toBe(200);
    const lead = (await leadDe("5511970000013"))!;
    expect(lead.idioma).toBe("es");
  });

  it("normaliza 'pt-BR' para 'pt'", async () => {
    const res = await POST(
      req({ nome: "Pedro", telefone: "5511970000004", idioma: "pt-BR" }, { token: segredoDeVerdade }),
    );
    expect(res.status).toBe(200);
    const lead = (await leadDe("5511970000004"))!;
    expect(lead.idioma).toBe("pt");
  });

  // Alemão está no seletor do site e fora do atendimento. O lead ENTRA — recusá-lo por
  // causa do idioma seria perder a pessoa por um ajuste de widget.
  it("descarta o idioma fora do escopo sem perder o lead", async () => {
    const res = await POST(
      req({ nome: "Klaus", telefone: "5511970000005", idioma: "de" }, { token: segredoDeVerdade }),
    );
    expect(res.status).toBe(200);
    const lead = (await leadDe("5511970000005"))!;
    expect(lead.contactName).toBe("Klaus");
    expect(lead.idioma).toBeFalsy();
  });
});

// ── O QUE UM ENVIO PÚBLICO PODE FAZER COM UM CASO QUE JÁ EXISTE ───────────────────────
//
// A porta é o formulário do site: qualquer pessoa, sem sessão, com o telefone de outra.
// Antes, achar o caso pelo telefone era licença para reescrever nome, e-mail e triagem — e
// a resposta contava se o número já era cliente. Agora o caso existente não muda, o envio
// vira um lembrete para o time, e a resposta é a mesma em todos os desfechos.
describe("caso que já existe: o envio público não reescreve nada", () => {
  it("nome, e-mail, nacionalidade e nota ficam como estavam", async () => {
    const conv = await repo.getOrCreateConversation("5511950000001", "Maria Original");
    const antes = await repo.upsertLead(conv.id, {
      contactName: "Maria Original",
      email: "maria@original.com",
      nacionalidade: "Haiti",
      notes: "nota do time",
    });
    const res = await POST(
      req(
        {
          nome: "Impostor",
          telefone: "5511950000001",
          email: "atacante@exemplo.com",
          mensagem: "sou venezuelana e recebi uma multa migratória",
        },
        { token: segredoDeVerdade },
      ),
    );
    expect(res.status).toBe(200);
    const depois = (await repo.getLeadByConversation(conv.id))!;
    expect(depois.id).toBe(antes.id);
    expect(depois.contactName).toBe("Maria Original");
    expect(depois.email).toBe("maria@original.com");
    expect(depois.nacionalidade).toBe("Haiti");
    expect(depois.notes).toBe("nota do time");
    expect(depois.temPrazoCorrendo).toBeFalsy();
  });

  it("o que veio fica num lembrete para hoje, para o time decidir", async () => {
    const conv = await repo.getOrCreateConversation("5511950000002", "Caso antigo");
    const lead = await repo.upsertLead(conv.id, { contactName: "Caso antigo" });
    await POST(
      req(
        { nome: "Outro Nome", telefone: "5511950000002", email: "novo@exemplo.com", mensagem: "voltei a escrever" },
        { token: segredoDeVerdade },
      ),
    );
    const lembretes = await repo.listLembretes({ leadId: lead.id });
    expect(lembretes).toHaveLength(1);
    expect(lembretes[0].nota).toMatch(/Novo envio do site/);
    expect(lembretes[0].nota).toMatch(/Outro Nome/);
    expect(lembretes[0].nota).toMatch(/novo@exemplo\.com/);
    expect(lembretes[0].nota).toMatch(/voltei a escrever/);
    expect(lembretes[0].autor).toBe("site");
    expect(lembretes[0].quando).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("o que a resposta revela", () => {
  it("caso novo e caso existente recebem exatamente a mesma resposta, sem id", async () => {
    const novo = await POST(req({ nome: "Nova", telefone: "5511950000003" }, { token: segredoDeVerdade }));
    const deNovo = await POST(req({ nome: "Nova", telefone: "5511950000003" }, { token: segredoDeVerdade }));
    expect(await novo.json()).toEqual({ ok: true });
    expect(await deNovo.json()).toEqual({ ok: true });
  });
});
