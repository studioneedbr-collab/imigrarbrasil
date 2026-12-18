import { describe, it, expect, beforeEach, vi } from "vitest";

// A sessão, o redirecionamento e o Storage são trocados por dublês: o que se testa aqui é
// a DECISÃO de cada rota (quem entra, o que sobe), não o Supabase nem o roteador do Next.
const sessao = vi.hoisted(() => ({ atual: null as null | { email: string; role: string; sub: string } }));
const enviados = vi.hoisted(() => [] as Array<{ caminho: string; contentType: string }>);

vi.mock("@/lib/auth/guard", async (original) => ({
  ...(await original<typeof import("@/lib/auth/guard")>()),
  getSession: async () => sessao.atual,
  requireSession: async () =>
    sessao.atual
      ? { ok: true, session: sessao.atual }
      : { ok: false, response: new Response(null, { status: 401 }) },
}));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT:${para}`);
  },
}));
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof import("@/lib/env")>()),
  useSupabase: true,
}));
vi.mock("@/lib/supabase/client", () => ({
  createServerClient: () => ({
    storage: {
      from: () => ({
        upload: async (caminho: string, _b: unknown, o: { contentType: string }) => {
          enviados.push({ caminho, contentType: o.contentType });
          return { error: null };
        },
        getPublicUrl: (caminho: string) => ({ data: { publicUrl: `https://cdn.local/${caminho}` } }),
      }),
    },
  }),
}));

import { NextRequest } from "next/server";
import FalhasLlmPage from "@/app/dashboard/falhas-llm/page";
import { POST as enviarImagem } from "@/app/api/site/imagem/route";
import { tipoPelosBytes } from "@/lib/site/tipo-de-imagem";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);

beforeEach(() => {
  sessao.atual = null;
  enviados.length = 0;
});

describe("/dashboard/falhas-llm é só para admin", () => {
  const abrir = () => FalhasLlmPage({ searchParams: Promise.resolve({}) });

  it("sem sessão, vai para o login", async () => {
    await expect(abrir()).rejects.toThrow("REDIRECT:/login");
  });
  it.each(["atendente", "advogado"])("%s volta para o painel", async (role) => {
    sessao.atual = { email: "x@local", role, sub: "1" };
    await expect(abrir()).rejects.toThrow("REDIRECT:/dashboard");
  });
  it("admin vê a página", async () => {
    sessao.atual = { email: "a@local", role: "admin", sub: "1" };
    await expect(abrir()).resolves.toBeTruthy();
  });
});

describe("tipoPelosBytes", () => {
  it("reconhece JPEG, PNG e WebP pela assinatura", () => {
    expect(tipoPelosBytes(JPEG)?.mime).toBe("image/jpeg");
    expect(tipoPelosBytes(PNG)?.mime).toBe("image/png");
    expect(tipoPelosBytes(WEBP)?.mime).toBe("image/webp");
  });
  it("recusa o resto — HTML, SVG, RIFF que não é WebP, arquivo vazio", () => {
    const t = (s: string) => new TextEncoder().encode(s);
    expect(tipoPelosBytes(t("<html><script>alert(1)</script>"))).toBeNull();
    expect(tipoPelosBytes(t('<svg xmlns="http://www.w3.org/2000/svg" onload="x()">'))).toBeNull();
    expect(tipoPelosBytes(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20]))).toBeNull();
    expect(tipoPelosBytes(new Uint8Array())).toBeNull();
  });
});

describe("envio de imagem do site confere os bytes, não o tipo declarado", () => {
  function envio(bytes: Uint8Array<ArrayBuffer>, tipoDeclarado: string) {
    const form = new FormData();
    form.set("arquivo", new File([bytes], "foto", { type: tipoDeclarado }));
    form.set("nome", "foto");
    return new NextRequest("https://painel.local/api/site/imagem", { method: "POST", body: form });
  }
  beforeEach(() => {
    sessao.atual = { email: "a@local", role: "admin", sub: "1" };
  });

  it("HTML declarado como image/png é recusado e nada sobe", async () => {
    const res = await enviarImagem(envio(new Uint8Array(new TextEncoder().encode("<html><script>alert(1)</script>")), "image/png"));
    expect(res.status).toBe(400);
    expect(enviados).toHaveLength(0);
  });

  it("PNG de verdade sobe como PNG, mesmo declarado como text/html", async () => {
    const res = await enviarImagem(envio(PNG, "text/html"));
    expect(res.status).toBe(200);
    expect(enviados).toEqual([expect.objectContaining({ contentType: "image/png" })]);
    expect(enviados[0].caminho).toMatch(/\.png$/);
  });
});
