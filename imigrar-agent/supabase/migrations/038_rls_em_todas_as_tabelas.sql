-- ─────────────────────────────────────────────────────────────────────────────
-- 038 — RLS LIGADO EM TODA TABELA, E O PAPEL ANÔNIMO SEM ACESSO A NADA.
--
-- A 004 ligou RLS nas tabelas daquela época e explicou a regra: o app fala com o banco
-- 100% pelo servidor, com a service_role, que ignora RLS. Ligar RLS sem policy fecha a
-- porta da chave `anon` — que é PÚBLICA por desenho (vai em qualquer app de navegador do
-- Supabase) e fala direto com o PostgREST.
--
-- As tabelas criadas depois da 024 nasceram sem essa linha, e cada uma ficou aberta para
-- quem tivesse a URL do projeto e a chave anon:
--
--   rag_chunks (017) · zapi_instancias (023, guarda o token/API Key do WhatsApp) ·
--   rascunhos_agente (023, respostas sobre casos reais) · crm_funis, crm_etapas (026) ·
--   followup_modelos, followup_toques (029) · crm_motivos (034) ·
--   site_conteudo, site_eventos (035)
--
-- Em zapi_instancias isso é a chave do número do escritório: quem lê a linha manda
-- WhatsApp em nome da Imigrar Brasil.
--
-- SEM POLICY, de propósito. Nenhuma tela lê o banco pelo navegador; uma policy aqui seria
-- uma porta que ninguém usa e alguém um dia alarga. E o REVOKE vai junto: RLS sem policy
-- já recusa as linhas, mas o GRANT padrão do Supabase para `anon`/`authenticated`
-- continua dizendo que a tabela existe e quais colunas ela tem. Sem o grant, nem isso.
--
-- A service_role NÃO é afetada (ela tem BYPASSRLS e grants próprios), nem o `postgres`
-- que roda as migrations. O painel continua igual.
--
-- Idempotente: rodar de novo não muda nada.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. As tabelas que ficaram sem RLS, uma a uma ─────────────────────────────────────
--
-- A lista escrita por extenso é a que se audita lendo. O bloco 2 pega o que esta lista
-- não sabe (tabela criada à mão no SQL Editor, schema_migrations do scripts/migrar.mjs).
alter table if exists rag_chunks        enable row level security;
alter table if exists zapi_instancias   enable row level security;
alter table if exists rascunhos_agente  enable row level security;
alter table if exists crm_funis         enable row level security;
alter table if exists crm_etapas        enable row level security;
alter table if exists followup_modelos  enable row level security;
alter table if exists followup_toques   enable row level security;
alter table if exists crm_motivos       enable row level security;
alter table if exists site_conteudo     enable row level security;
alter table if exists site_eventos      enable row level security;

-- ── 2. Toda tabela do schema public, inclusive as que ninguém lembrou ────────────────
--
-- Uma tabela que o `postgres` não é dono recusaria o ALTER e derrubaria a migration
-- inteira (cada arquivo é uma transação, ver scripts/migrar.mjs). O bloco interno com
-- EXCEPTION vira um savepoint: a recusa vira aviso e o resto segue.
do $$
declare
  t record;
begin
  for t in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
  loop
    begin
      execute format('alter table public.%I enable row level security', t.relname);
      execute format('revoke all on table public.%I from anon, authenticated', t.relname);
    exception when others then
      raise warning '038: não consegui fechar public.% (%)', t.relname, sqlerrm;
    end;
  end loop;
end $$;

-- Sequências (os `generated always as identity`): sem grant, o anon não consegue nem
-- consumir um número.
revoke all on all sequences in schema public from anon, authenticated;

-- ── 3. O que for criado DAQUI PARA FRENTE já nasce fechado ───────────────────────────
--
-- O Supabase concede, por padrão, acesso de `anon` e `authenticated` a toda tabela nova
-- do schema public. Foi assim que as dez tabelas acima ficaram abertas: bastou esquecer
-- uma linha. Tirando o padrão, esquecer passa a ser seguro.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- ── 4. O bucket público `site` (035): ler sim, escrever não ──────────────────────────
--
-- O bucket é público para LEITURA — as imagens vão para o site de qualquer jeito. O
-- envio é só pelo painel (app/api/site/imagem), com a service_role. Uma policy de
-- INSERT/UPDATE/DELETE em storage.objects aberta a `anon`/`public`/`authenticated` que
-- alcance este bucket transformaria o domínio do Supabase em hospedagem de arquivo para
-- qualquer um. Nenhuma migration deste projeto cria uma; se alguém criou pelo painel do
-- Supabase, ela sai aqui.
--
-- O `postgres` pode não ser dono de storage.objects (o Supabase mudou isso em 2024). Se
-- não for, o DROP é recusado: vira aviso, com o nome da policy, para tirar à mão em
-- Storage → Policies. A migration não para por isso.
do $$
declare
  p record;
begin
  for p in
    select policyname
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
      and roles && array['anon', 'public', 'authenticated']::name[]
      and (
        coalesce(qual, '') ~ '''site'''
        or coalesce(with_check, '') ~ '''site'''
        -- Sem filtro de bucket nenhum, a policy vale para TODOS — inclusive o `site`.
        or (coalesce(qual, '') !~ 'bucket_id' and coalesce(with_check, '') !~ 'bucket_id')
      )
  loop
    begin
      execute format('drop policy %I on storage.objects', p.policyname);
      raise notice '038: removida a policy de escrita "%" em storage.objects', p.policyname;
    exception when others then
      raise warning '038: a policy "%" deixa escrever no bucket site e não pude removê-la (%). Tire em Storage → Policies.', p.policyname, sqlerrm;
    end;
  end loop;
end $$;
