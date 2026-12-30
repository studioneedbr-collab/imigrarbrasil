import { describe, expect, it } from "vitest";
import {
  FALHAS_PARA_TROCAR,
  comMotivo,
  ehFaltaDeCredito,
  montarMotivo,
  motivoDaFalha,
  provedorFora,
  semCreditoDesde,
} from "@/lib/agent/falha-do-provedor";

// 22/12 a 29/12/2026: a OpenAI recusou tudo por falta de crédito, o registro guardou só
// "HTTP 429", só a conversa trocou para o DeepSeek e a faixa do painel não acendeu.

const COTA = JSON.stringify({
  error: {
    message: "You exceeded your current quota, please check your plan and billing details.",
    type: "insufficient_quota",
    code: "insufficient_quota",
  },
});

const agora = new Date("2026-12-29T18:00:00Z");
const ha = (min: number) => new Date(agora.getTime() - min * 60_000).toISOString();

describe("o motivo da falha", () => {
  it("guarda o código e a mensagem da OpenAI, não só o status", () => {
    expect(montarMotivo(429, COTA)).toBe(
      "HTTP 429 · insufficient_quota: You exceeded your current quota, please check your plan and billing details.",
    );
  });
  it("corpo que não é JSON vira o próprio texto; corpo vazio fica só o status", () => {
    expect(montarMotivo(502, "Bad Gateway")).toBe("HTTP 502 · Bad Gateway");
    expect(montarMotivo(500, "")).toBe("HTTP 500");
  });
  it("a resposta continua legível para quem chamou", async () => {
    const res = await comMotivo(new Response(COTA, { status: 429 }));
    expect(motivoDaFalha(res)).toMatch(/insufficient_quota/);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("insufficient_quota");
  });
  it("resposta boa passa intacta", async () => {
    const original = new Response("{}", { status: 200 });
    expect(await comMotivo(original)).toBe(original);
  });
  it("reconhece falta de crédito nos dois provedores", () => {
    expect(ehFaltaDeCredito("HTTP 429 · insufficient_quota: You exceeded your current quota")).toBe(true);
    expect(ehFaltaDeCredito("HTTP 402 · Insufficient Balance")).toBe(true);
    expect(ehFaltaDeCredito("HTTP 429 · rate_limit_exceeded: Rate limit reached")).toBe(false);
  });
});

describe("a troca automática para o outro provedor", () => {
  const falha = (min: number) => ({ ok: false, criadoEm: ha(min) });
  const certo = (min: number) => ({ ok: true, criadoEm: ha(min) });

  it(`${FALHAS_PARA_TROCAR} falhas seguidas e recentes tiram o provedor da frente`, () => {
    expect(provedorFora([falha(1), falha(2), falha(3)], agora)).toBe(true);
  });
  it("um sucesso no meio mantém o provedor", () => {
    expect(provedorFora([falha(1), certo(2), falha(3)], agora)).toBe(false);
  });
  it("menos falhas do que o limite não troca", () => {
    expect(provedorFora([falha(1), falha(2)], agora)).toBe(false);
  });
  it("passado o tempo fora, ele é tentado de novo", () => {
    expect(provedorFora([falha(11), falha(12), falha(13)], agora)).toBe(false);
  });
});

describe("a conta sem crédito acende o alarme", () => {
  const cota = (min: number) => ({ ok: false, erro: "HTTP 429 · insufficient_quota: quota", criadoEm: ha(min) });
  const s429 = (min: number) => ({ ok: false, erro: "HTTP 429", criadoEm: ha(min) });

  it("todas as últimas recusadas por cota: diz desde quando", () => {
    const desde = semCreditoDesde([cota(1), cota(5), cota(9), s429(60), { ok: true, erro: null, criadoEm: ha(120) }]);
    expect(desde).toBe(ha(60));
  });
  it("os registros antigos, só com 'HTTP 429', também contam", () => {
    expect(semCreditoDesde([s429(1), s429(2), s429(3)])).toBe(ha(3));
  });
  it("outro erro no meio não é falta de crédito", () => {
    expect(semCreditoDesde([cota(1), { ok: false, erro: "HTTP 400 · invalid audio", criadoEm: ha(2) }, cota(3)])).toBeNull();
  });
  it("a última chamada deu certo: sem alarme", () => {
    expect(semCreditoDesde([{ ok: true, erro: null, criadoEm: ha(1) }, cota(2), cota(3)])).toBeNull();
  });
});
