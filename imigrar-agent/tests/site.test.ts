import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { postSchema, servicoSchema, configSchema, minutosDeLeitura } from "@/lib/site/conteudo";
import { limparHtmlDoSite } from "@/lib/site/limpar-html";
import { resumirSite, ehContato, rotuloDoAlvo } from "@/lib/site/resumo";
import { CATEGORIAS_SITE } from "@/lib/site/categorias";
import type { EventoSite } from "@/lib/site/conteudo";

/**
 * O PAINEL E O SITE FALAM O MESMO JSON?
 *
 * O site (../site) lê src/data/*.json; o painel valida com os schemas de lib/site/conteudo.
 * Se um dos dois mudar o formato sozinho, a importação recusa conteúdo real — ou pior, o
 * build publica um campo que o site não sabe ler. Este teste roda os arquivos de verdade
 * do site pelos schemas do painel.
 */
const DADOS = join(process.cwd(), "..", "site", "src", "data");
const ler = (f: string) => JSON.parse(readFileSync(join(DADOS, f), "utf8"));
const temSite = existsSync(DADOS);

describe.skipIf(!temSite)("o conteúdo atual do site passa pelos schemas do painel", () => {
  it("todos os posts", () => {
    const recusados = (ler("posts.json") as unknown[])
      .map((p) => ({ p, r: postSchema.safeParse(p) }))
      .filter((x) => !x.r.success)
      .map((x) => `${(x.p as { slug: string }).slug}: ${x.r.error!.issues[0].path.join(".")} ${x.r.error!.issues[0].message}`);
    expect(recusados).toEqual([]);
  });
  it("todos os serviços, e cada um numa categoria que o painel conhece", () => {
    const servicos = ler("servicos.json") as { slug: string; categoria: string }[];
    const recusados = servicos.map((s) => ({ s, r: servicoSchema.safeParse(s) })).filter((x) => !x.r.success).map((x) => x.s.slug);
    expect(recusados).toEqual([]);
    for (const s of servicos) expect(CATEGORIAS_SITE as readonly string[], s.slug).toContain(s.categoria);
  });
  it("a configuração", () => {
    const r = configSchema.safeParse(ler("site.json"));
    expect(r.success ? null : r.error.issues).toBeNull();
  });
  it("as categorias do painel são as mesmas do site", () => {
    const doSite = (ler("categorias.json") as { nome: string }[]).map((c) => c.nome).sort();
    expect(doSite).toEqual([...CATEGORIAS_SITE].sort());
  });
});

describe("limparHtmlDoSite", () => {
  it("tira script, atributos de evento e javascript:", () => {
    const sujo = `<p onclick="x()">oi</p><script>alert(1)</script><a href="javascript:alert(1)">l</a><img src="a.jpg" onerror="x()">`;
    const limpo = limparHtmlDoSite(sujo);
    expect(limpo).not.toMatch(/script|onclick|onerror|javascript:/i);
    expect(limpo).toContain("<p>oi</p>");
  });
  it("mantém vídeo do YouTube e remove iframe de outro lugar", () => {
    expect(limparHtmlDoSite(`<iframe src="https://www.youtube.com/embed/x"></iframe>`)).toContain("youtube");
    expect(limparHtmlDoSite(`<iframe src="https://malicioso.com"></iframe>`)).toBe("");
  });
  // Os três que a regex antiga deixava passar (auditoria de 18/12).
  it("tira <svg/onload> — o atributo de evento sem espaço antes", () => {
    const limpo = limparHtmlDoSite(`<p>a</p><svg/onload=alert(1)><circle/></svg><img src=x onerror=alert(1)>`);
    expect(limpo).not.toMatch(/svg|onload|onerror|alert/i);
  });
  it("tira href=javascript: sem aspas, com maiúscula e com entidade", () => {
    for (const sujo of [
      `<a href=javascript:alert(1)>x</a>`,
      `<a href="JaVaScRiPt:alert(1)">x</a>`,
      `<a href="java&#x09;script:alert(1)">x</a>`,
      `<a href=" javascript:alert(1)">x</a>`,
    ]) {
      expect(limparHtmlDoSite(sujo), sujo).not.toMatch(/javascript|alert/i);
    }
  });
  it("tira data: em href e em imagem", () => {
    expect(limparHtmlDoSite(`<a href="data:text/html,<script>alert(1)</script>">x</a>`)).not.toMatch(/data:|script/i);
    expect(limparHtmlDoSite(`<img src="data:image/svg+xml;base64,PHN2Zz4=">`)).not.toMatch(/data:/i);
  });
  it("iframe do YouTube perde o srcdoc — a porta do vídeo não traz página dentro", () => {
    const limpo = limparHtmlDoSite(
      `<iframe src="https://www.youtube.com/embed/x" srcdoc="<script>alert(1)</script>"></iframe>`,
    );
    expect(limpo).toContain("youtube.com/embed/x");
    expect(limpo).not.toMatch(/srcdoc|script|alert/i);
  });
  it("iframe de host parecido com o do YouTube some", () => {
    expect(limparHtmlDoSite(`<iframe src="https://www.youtube.com.evil.example/embed"></iframe>`)).not.toMatch(/iframe/);
    expect(limparHtmlDoSite(`<iframe src="//www.youtube.com/embed/x"></iframe>`)).not.toMatch(/iframe/);
  });
  it("tira style, form, e o conteúdo de <style>", () => {
    const limpo = limparHtmlDoSite(`<p style="background:url(javascript:x)">a</p><style>p{}</style><form action="//x"><input></form>`);
    expect(limpo).toBe("<p>a</p>");
  });
  it("preserva o que os posts migrados usam: link externo, imagem, tabela, lista numerada", () => {
    const html =
      `<p><a href="https://www.gov.br/pf" target="_blank" rel="noopener">PF</a></p>` +
      `<img src="/wp-content/uploads/a.jpg" alt="x" width="960" height="540" loading="lazy" decoding="async" />` +
      `<table><thead><tr><th>a</th></tr></thead><tbody><tr><td>b</td></tr></tbody></table>` +
      `<ol start="3"><li>c</li></ol>`;
    const limpo = limparHtmlDoSite(html);
    expect(limpo).toContain(`<a href="https://www.gov.br/pf" target="_blank" rel="noopener">PF</a>`);
    expect(limpo).toContain(`src="/wp-content/uploads/a.jpg"`);
    expect(limpo).toContain(`<td>b</td>`);
    expect(limpo).toContain(`<ol start="3">`);
  });
  it("link que abre outra aba ganha noopener", () => {
    expect(limparHtmlDoSite(`<a href="https://x.example" target="_blank">x</a>`)).toContain(`rel="noopener"`);
  });
  it("mantém a estrutura do artigo", () => {
    const html = `<h2>Prazo</h2><p>Texto <strong>forte</strong></p><ul><li>a</li></ul>`;
    expect(limparHtmlDoSite(html)).toBe(html);
  });
});

describe("resumirSite", () => {
  const ev = (tipo: EventoSite["tipo"], extra: Partial<EventoSite> = {}): EventoSite => ({
    tipo, alvo: null, pagina: "/", idioma: "pt", pais: "BR", dispositivo: "celular", origem: null, criadoEm: new Date().toISOString(), ...extra,
  });
  it("contato é WhatsApp ou formulário; outro clique não", () => {
    expect(ehContato(ev("clique", { alvo: "whatsapp" }))).toBe(true);
    expect(ehContato(ev("formulario"))).toBe(true);
    expect(ehContato(ev("clique", { alvo: "cta:hero-servicos" }))).toBe(false);
  });
  it("calcula conversão e ranking", () => {
    const r = resumirSite([
      ev("visita", { pagina: "/" }), ev("visita", { pagina: "/" }), ev("visita", { pagina: "/blog-imigracao-brasil/" }), ev("visita"),
      ev("clique", { alvo: "whatsapp" }), ev("formulario"), ev("clique", { alvo: "cta:topo" }),
    ], 7);
    expect(r.visitas).toBe(4);
    expect(r.conversao).toBe(0.5);
    expect(r.paginas[0]).toEqual({ chave: "/", n: 3 });
    expect(r.porDia).toHaveLength(7);
    expect(r.porDia.at(-1)!.contatos).toBe(2);
  });
  it("dias sem evento aparecem zerados", () => {
    expect(resumirSite([], 30).porDia.every((d) => d.visitas === 0)).toBe(true);
  });
  it("rótulo legível dos alvos", () => {
    expect(rotuloDoAlvo("whatsapp")).toBe("WhatsApp");
    expect(rotuloDoAlvo("cta:topo")).toBe("Botão: topo");
    expect(rotuloDoAlvo("servico:visto-nomade")).toBe("Serviço: visto-nomade");
  });
});

it("minutos de leitura nunca é zero", () => {
  expect(minutosDeLeitura("<p>oi</p>")).toBe(1);
  expect(minutosDeLeitura(`<p>${"palavra ".repeat(1000)}</p>`)).toBe(5);
});
