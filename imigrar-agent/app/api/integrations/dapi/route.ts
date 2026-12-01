import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/lib/data";
import { DAPI_BASE_URL, getDapiConfig, normalizeBaseUrl } from "@/lib/whatsapp/config";
import { requireAdmin } from "@/lib/auth/guard";

export const dynamic = "force-dynamic";

const DEFAULT_BASE_URL = DAPI_BASE_URL;

// `instanceId` é o ID da sessão na D-API e `token` é a API Key dela — os nomes vêm de
// antes da troca de provedor e ficaram para não mexer no que já está gravado.
type DapiConfig = {
  instanceId: string;
  token: string;
  baseUrl?: string;
};

const putSchema = z.object({
  instanceId: z.string().min(1, "Informe o ID da sessão."),
  // Vazio = manter o que já está salvo. A tela nunca recebe o token de volta (mostra
  // "•••• digite para substituir"), então salvar sem redigitar era apagar o segredo.
  token: z.string().optional(),
  baseUrl: z.string().min(1).optional().default(DEFAULT_BASE_URL),
});

export async function GET() {
  // Config efetiva: o que vale de fato para o envio (painel/banco com ENV de fallback).
  const config = await getDapiConfig();

  return NextResponse.json({
    config: {
      instanceId: config.instanceId ?? "",
      baseUrl: config.baseUrl ?? DEFAULT_BASE_URL,
      tokenSet: Boolean(config.token),
    },
    // O webhook é o caminho de ENTRADA: sem ele a Ana não recebe mensagem nenhuma, e
    // o painel fica com cara de agente mudo. Aqui vai só se o segredo existe — o valor
    // em si não desce para o navegador.
    webhook: {
      tokenSet: Boolean(process.env.WEBHOOK_VERIFY_TOKEN),
      caminho: "/api/webhook/whatsapp",
    },
  });
}

export async function PUT(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const parsed = putSchema.parse(body);
    const repo = getRepository();

    const anterior = (await repo.getConfig<DapiConfig>("dapi")) ?? null;
    const token = parsed.token?.trim() || anterior?.token;
    if (!token) return NextResponse.json({ ok: false, error: "Informe a API Key." }, { status: 400 });

    const value: DapiConfig = {
      instanceId: parsed.instanceId,
      token,
      // Só a origem (ignora se colaram a URL completa do endpoint no campo Base URL).
      baseUrl: normalizeBaseUrl(parsed.baseUrl),
    };

    await repo.setConfig("dapi", value);

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao salvar integração.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
