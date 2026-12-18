import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * TODA TABELA CRIADA POR MIGRATION TEM RLS LIGADO EM ALGUMA MIGRATION.
 *
 * Dez tabelas (da 017 à 035) nasceram sem `enable row level security` e ficaram abertas
 * para a chave `anon` do Supabase — que é pública por desenho. Uma delas, zapi_instancias,
 * guarda a API Key do WhatsApp do escritório. Ninguém viu porque a suíte roda contra o
 * repositório em memória, que não tem RLS; a regra só existe no SQL, e o jeito de olhar
 * para ela é ler o SQL como texto (o mesmo método de constraints-e-dominio).
 *
 * A 038 fechou todas e tirou o grant padrão para as próximas. Este teste é o que impede a
 * próxima migration de abrir uma tabela nova sem perceber.
 */

const PASTA = join(process.cwd(), "supabase", "migrations");
const arquivos = readdirSync(PASTA).filter((f) => f.endsWith(".sql")).sort();
const sql = arquivos.map((f) => readFileSync(join(PASTA, f), "utf8")).join("\n");

const criadas = new Set(
  [...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/gi)].map((m) =>
    m[1].toLowerCase(),
  ),
);
const comRls = new Set(
  [...sql.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?(?:public\.)?([a-z_][a-z0-9_]*)\s+enable\s+row\s+level\s+security/gi)].map(
    (m) => m[1].toLowerCase(),
  ),
);

describe("RLS em todas as tabelas", () => {
  it("encontra as tabelas (o teste não pode passar por não ler nada)", () => {
    expect(criadas.size).toBeGreaterThan(20);
    for (const t of ["zapi_instancias", "rag_chunks", "site_conteudo", "leads"]) expect(criadas.has(t)).toBe(true);
  });

  it.each([...criadas].sort())("%s tem RLS ligado", (tabela) => {
    expect(comRls.has(tabela), `${tabela} foi criada sem 'enable row level security'`).toBe(true);
  });

  it("a 038 tira o acesso de anon e authenticated, e também o padrão das tabelas futuras", () => {
    const m038 = readFileSync(join(PASTA, arquivos.find((f) => f.startsWith("038_"))!), "utf8");
    expect(m038).toMatch(/revoke all on table public\.%I from anon, authenticated/);
    expect(m038).toMatch(/alter default privileges in schema public revoke all on tables from anon, authenticated/);
  });

  it("nenhuma migration cria policy (o app só usa a service_role)", () => {
    expect(sql).not.toMatch(/\bcreate\s+policy\b/i);
  });

  it("nenhuma migration abre escrita no storage para o anônimo", () => {
    expect(sql).not.toMatch(/on\s+storage\.objects\s+for\s+(insert|update|delete|all)/i);
  });
});
