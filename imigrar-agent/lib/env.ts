const isProd = () => process.env.NODE_ENV === "production";

/**
 * Segredo com default só de desenvolvimento. Em produção, cair no default é
 * tratado como ausência de configuração — o chamador decide como falhar.
 */
function devOnlyDefault(value: string, devFallback: string): string {
  if (value) return value;
  return isProd() ? "" : devFallback;
}

export const env = {
  // DeepSeek (OpenAI-compatible) — o provedor de LLM de origem do agente. Quem responde
  // de fato é escolhido no painel (Integrações): ver lib/agent/llm.ts.
  deepseekKey: process.env.DEEPSEEK_API_KEY ?? "",
  deepseekBaseUrl: process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com",
  deepseekModel: process.env.DEEPSEEK_MODEL ?? "deepseek-chat",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  whatsappToken: process.env.WHATSAPP_ACCESS_TOKEN ?? "",
  phoneNumberId: process.env.PHONE_NUMBER_ID ?? "",
  // D-API (gateway de WhatsApp) — provedor ativo de envio/recebimento.
  // DAPI_SESSION_ID é o ID da sessão (ex.: "imigrarbrasil"); DAPI_API_KEY é a chave dela.
  dapiSessionId: process.env.DAPI_SESSION_ID ?? "",
  dapiApiKey: process.env.DAPI_API_KEY ?? "",
  // WhatsApp da equipe que recebe os leads quentes transferidos (só dígitos, ex.: 552135400693).
  teamWhatsapp: process.env.TEAM_WHATSAPP ?? "",
  // WhatsApp do dono/gestor que recebe um aviso a CADA proposta enviada (controle interno).
  // Brevo (envio de e-mail das propostas) — fallback do que for salvo no painel.
  brevoApiKey: process.env.BREVO_API_KEY ?? "",
  brevoSenderEmail: process.env.BREVO_SENDER_EMAIL ?? "",
  brevoSenderName: process.env.BREVO_SENDER_NAME ?? "Imigrar Brasil",
  // E-mail que recebe currículos/documentos de candidato encaminhados pelo webhook.
  rhEmail: process.env.RH_EMAIL ?? "",
  // OpenAI — o embedding da consulta ao RAG e a transcrição de áudio, sempre. E também o
  // ChatGPT como provedor do agente, quando escolhido no painel (lib/agent/llm.ts).
  openaiKey: process.env.OPENAI_API_KEY ?? "",
  // Segredo do cron de follow-up (Vercel manda como Authorization: Bearer; cron externo usa ?secret=).
  cronSecret: process.env.CRON_SECRET ?? "",
  // Em produção fica vazio se não configurado — e o webhook rejeita tudo (fail-closed),
  // em vez de aceitar um token público conhecido.
  webhookVerifyToken: devOnlyDefault(process.env.WEBHOOK_VERIFY_TOKEN ?? "", "imigrar_webhook_dev"),
  // Segredo da captura de lead do site (formulário / chat do Danilo). Mesma postura do
  // webhook: em produção, sem ele configurado a rota recusa tudo em vez de ficar aberta.
  siteCaptureToken: devOnlyDefault(process.env.SITE_CAPTURE_TOKEN ?? "", "imigrar_site_dev"),
  // O SITE (painel → build). O build do site busca o conteúdo em /api/site/exportar com
  // este segredo; sem ele configurado a rota recusa tudo (fail-closed). Segredo PRÓPRIO, e
  // não o da captura: quem tem o de criar lead não deve conseguir ler o site inteiro, e
  // vice-versa.
  siteExportToken: devOnlyDefault(process.env.SITE_EXPORT_TOKEN ?? "", "imigrar_export_dev"),
  // Para o botão Publicar disparar o GitHub Actions (repository_dispatch) e para importar
  // o conteúdo que já está no repositório. Token fine-grained: Contents read + Actions write.
  githubToken: process.env.GITHUB_TOKEN ?? "",
  githubRepo: process.env.GITHUB_REPO ?? "studioneedbr-collab/imigrarbrasil",
  // De onde o site manda os cliques (CORS de /api/site/evento). Mesma lista da captura.
  siteOrigins: (process.env.SITE_CAPTURE_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean),
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
};

// AUTH_SECRET não é exposto aqui de propósito: quem precisa dele é lib/auth/session.ts,
// que o valida e falha alto em produção. ADMIN_EMAIL/ADMIN_PASSWORD foram REMOVIDOS —
// credencial de usuário não mora em variável de ambiente; o 1º admin é criado
// pelo fluxo de /setup, que se tranca sozinho depois (lib/auth/bootstrap.ts).

/**
 * Embeddings da BUSCA na base jurídica. As variáveis são deliberadamente as MESMAS do
 * `ingestao/embed_upsert.py`, com os mesmos defaults: o vetor da consulta precisa sair do
 * mesmo modelo e da mesma dimensão que indexaram os chunks, e divergir aqui não dá erro —
 * dá recuperação silenciosamente ruim, que é muito pior de descobrir.
 */
export const embeddingsConfig = {
  provider: (process.env.EMBEDDINGS_PROVIDER ?? "openai") as "openai" | "tei",
  model: process.env.EMBEDDINGS_MODEL ?? "text-embedding-3-large",
  dim: Number(process.env.EMBEDDINGS_DIM ?? "1024"),
  /** provider=tei — endpoint do Text Embeddings Inference (BGE-M3). */
  url: process.env.EMBEDDINGS_URL ?? "",
  openaiKey: process.env.OPENAI_API_KEY ?? "",
};

/**
 * DENTRO DE TESTE, NUNCA O BANCO DE VERDADE.
 *
 * Isto não é zelo abstrato: aconteceu. Bastou uma execução de `vitest` com o `.env.local`
 * carregado no ambiente para a suíte inteira trocar o repositório de memória pelo
 * Supabase e escrever 43 leads, 83 conversas e 343 mensagens no banco de produção — com
 * a service role, que passa por cima de qualquer RLS. Os testes não sabem que são
 * testes; quem sabe é o processo, e é aqui que ele avisa.
 *
 * `VITEST` é setado pelo próprio runner, então a proteção vale mesmo quando alguém roda
 * o binário direto, com env exportada na mão, ou dentro de um script de CI.
 */
//
// A EXCEÇÃO, explícita e nomeada: a suíte de recuperação (`npm run test:rag`) existe
// justamente para falar com a base real, e é a única. Ela liga esta porta pelo próprio
// config (vitest.rag.config.ts), não pelo ambiente de quem roda — assim ninguém liga sem
// querer, e ninguém precisa lembrar de exportar variável nenhuma.
const testeComServicosReais = Boolean(process.env.SERVICOS_REAIS_NO_TESTE);
export const emTeste =
  (Boolean(process.env.VITEST) || process.env.NODE_ENV === "test") && !testeComServicosReais;

export const useSupabase = !emTeste && Boolean(env.supabaseUrl && env.supabaseServiceKey);
// Mesma proteção, outro motivo: uma suíte que encontra a chave do DeepSeek deixa de
// exercitar o motor determinístico que ela foi escrita para testar (ver o comentário no
// topo de tests/fallback.test.ts) E passa a fazer chamadas pagas de verdade a cada
// execução. As duas coisas em silêncio.
export const useDeepseek = !emTeste && Boolean(env.deepseekKey);
// ATENÇÃO: isto responde só "o DeepSeek tem chave no ambiente?". Quem quer saber se HÁ
// um modelo respondendo (DeepSeek ou ChatGPT, com chave do ambiente ou do painel)
// pergunta a `llmEmUso()` em lib/agent/llm.ts.
export const useSmartAgent = useDeepseek;
export const whatsappConfigured = Boolean(env.whatsappToken && env.phoneNumberId);
// WhatsApp via D-API: exige o ID da sessão + a API Key.
export const dapiConfigured = Boolean(env.dapiSessionId && env.dapiApiKey);
