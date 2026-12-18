import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { jsonNoScript } from "../../site/src/lib/json-no-script";

/**
 * O JSON-LD DO SITE NÃO FECHA A PRÓPRIA TAG.
 *
 * Título, descrição e palavras-chave dos posts vêm do painel e vão para dentro de
 * <script type="application/ld+json">. Com `JSON.stringify` cru, um título com
 * `</script>` encerrava a tag ali e o resto virava HTML — inclusive um <script> novo.
 * O site não tem suíte própria; o teste mora aqui, onde mora o painel que escreve o texto.
 */

const SRC_DO_SITE = join(process.cwd(), "..", "site", "src");

function arquivosAstro(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) return arquivosAstro(caminho);
    return caminho.endsWith(".astro") ? [caminho] : [];
  });
}

describe("jsonNoScript", () => {
  const perigoso = { headline: "</script><script>alert(1)</script>", nota: "<!-- x -->", linha: "a\u2028b" };

  it("não deixa `</script>` nem `<!--` no texto", () => {
    const saida = jsonNoScript(perigoso);
    expect(saida).not.toMatch(/<\/script/i);
    expect(saida).not.toContain("<!--");
    expect(saida).not.toContain("<");
    expect(saida).not.toContain("\u2028");
  });

  it("continua sendo o mesmo JSON para quem lê", () => {
    expect(JSON.parse(jsonNoScript(perigoso))).toEqual(perigoso);
  });
});

describe("nenhuma página do site põe JSON.stringify cru dentro de set:html", () => {
  const arquivos = arquivosAstro(SRC_DO_SITE);

  it("encontra as páginas (o teste não pode passar por não ler nada)", () => {
    expect(arquivos.length).toBeGreaterThan(10);
  });

  it.each(arquivos.map((a) => [a.slice(SRC_DO_SITE.length + 1), a]))("%s", (_nome, caminho) => {
    expect(readFileSync(caminho, "utf8")).not.toMatch(/set:html=\{\s*JSON\.stringify/);
  });
});
