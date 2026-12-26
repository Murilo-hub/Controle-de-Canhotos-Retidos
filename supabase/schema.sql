-- =====================================================================
-- Controle de canhotos retidos: banco de dados no Supabase
--
-- Como usar: no painel do Supabase, abra SQL Editor, cole este arquivo
-- inteiro e clique em Run. Pode rodar de novo sem perder dados.
--
-- Quem acessa: só usuários com login E liberados na tabela "perfis".
--   editor: vê, cadastra, edita, exclui e dá baixa
--   admin:  tudo isso e também altera os valores da descarga
-- =====================================================================


-- ---------- Tabelas ----------

create table if not exists public.perfis (
  id        uuid primary key references auth.users (id) on delete cascade,
  papel     text not null default 'editor' check (papel in ('admin', 'editor')),
  criado_em timestamptz not null default now()
);

-- Valores cobrados hoje. Tem sempre uma linha só.
create table if not exists public.precos (
  id            smallint primary key default 1 check (id = 1),
  paletes       numeric(10, 2) not null check (paletes >= 0),
  refeitos      numeric(10, 2) not null check (refeitos >= 0),
  batidas       numeric(10, 2) not null check (batidas >= 0),
  strech        numeric(10, 2) not null check (strech >= 0),
  atualizado_em timestamptz not null default now()
);

insert into public.precos (id, paletes, refeitos, batidas, strech)
values (1, 19, 40, 55, 18)
on conflict (id) do nothing;

create table if not exists public.canhotos (
  id             bigint generated always as identity primary key,
  data           date not null,
  fornecedor     text not null check (fornecedor <> '' and length(fornecedor) <= 100),
  carga          text not null check (carga <> '' and length(carga) <= 30),
  obs            text not null default '' check (length(obs) <= 300),

  -- Quantidades da descarga
  paletes        integer not null default 0 check (paletes >= 0),
  refeitos       integer not null default 0 check (refeitos >= 0),
  batidas        integer not null default 0 check (batidas >= 0),
  strech         integer not null default 0 check (strech >= 0),

  -- Valores do dia do cadastro, copiados da tabela "precos"
  preco_paletes  numeric(10, 2) not null check (preco_paletes >= 0),
  preco_refeitos numeric(10, 2) not null check (preco_refeitos >= 0),
  preco_batidas  numeric(10, 2) not null check (preco_batidas >= 0),
  preco_strech   numeric(10, 2) not null check (preco_strech >= 0),

  pago_em        date, -- vazio = pendente; preenchido = pago e retirado
  excluido_em    timestamptz, -- preenchido = excluído no site, mas guardado aqui

  criado_em      timestamptz not null default now(),
  criado_por     uuid references auth.users (id) on delete set null,
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid references auth.users (id) on delete set null,

  constraint canhotos_com_descarga check (paletes + refeitos + batidas + strech > 0)
);

create index if not exists canhotos_data on public.canhotos (data desc) where excluido_em is null;
create index if not exists canhotos_carga on public.canhotos (carga);

-- Nomes sugeridos no campo Fornecedor.
create table if not exists public.fornecedores (
  nome text primary key check (nome <> '')
);


-- ---------- Funções internas ----------
-- Ficam no esquema "privado", que não aparece na API.

create schema if not exists privado;
revoke all on schema privado from public;
grant usage on schema privado to authenticated;

-- Papel de quem está logado, ou nulo se a pessoa não foi liberada.
create or replace function privado.meu_papel() returns text
language sql stable security definer set search_path = ''
as $$
  select papel from public.perfis where id = (select auth.uid())
$$;

-- Libera um usuário já criado em Authentication > Users.
-- Só funciona no SQL Editor. Exemplo:
--   select privado.liberar_usuario('pessoa@empresa.com.br', 'editor');
create or replace function privado.liberar_usuario(email_usuario text, papel_usuario text default 'editor')
returns text
language plpgsql set search_path = ''
as $$
declare
  uid uuid;
begin
  select u.id into uid from auth.users u where lower(u.email) = lower(trim(email_usuario));
  if uid is null then
    raise exception 'Usuário % não encontrado. Crie primeiro em Authentication > Users.', email_usuario;
  end if;
  insert into public.perfis (id, papel) values (uid, papel_usuario)
  on conflict (id) do update set papel = excluded.papel;
  return email_usuario || ' liberado como ' || papel_usuario;
end
$$;

-- Preenche o que o navegador não pode decidir: valores do cadastro e autoria.
-- No SQL Editor não há usuário logado, então importações passam sem mudança.
create or replace function privado.prepara_canhoto() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    select p.paletes, p.refeitos, p.batidas, p.strech
      into strict new.preco_paletes, new.preco_refeitos, new.preco_batidas, new.preco_strech
      from public.precos p where p.id = 1;
    new.criado_em := now();
    new.criado_por := uid;
    new.excluido_em := null;
  else
    new.criado_em := old.criado_em;
    new.criado_por := old.criado_por;
    if (new.preco_paletes, new.preco_refeitos, new.preco_batidas, new.preco_strech)
       is distinct from (old.preco_paletes, old.preco_refeitos, old.preco_batidas, old.preco_strech)
       and privado.meu_papel() is distinct from 'admin' then
      raise exception 'Só administradores alteram valores.' using errcode = '42501';
    end if;
  end if;

  new.atualizado_em := now();
  new.atualizado_por := uid;
  return new;
end
$$;

drop trigger if exists prepara_canhoto on public.canhotos;
create trigger prepara_canhoto before insert or update on public.canhotos
for each row execute function privado.prepara_canhoto();

revoke all on all functions in schema privado from public, anon, authenticated;
grant execute on function privado.meu_papel() to authenticated;


-- ---------- Funções usadas pelo site ----------

-- Troca os valores e, se pedido, aplica aos pendentes. Ou grava tudo, ou nada.
create or replace function public.alterar_valores(
  p_paletes numeric, p_refeitos numeric, p_batidas numeric, p_strech numeric, p_aplicar boolean default false
) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  n integer := 0;
begin
  if privado.meu_papel() is distinct from 'admin' then
    raise exception 'Só administradores alteram valores.' using errcode = '42501';
  end if;

  update public.precos
     set paletes = p_paletes, refeitos = p_refeitos, batidas = p_batidas, strech = p_strech, atualizado_em = now()
   where id = 1;

  if p_aplicar then
    update public.canhotos
       set preco_paletes = p_paletes, preco_refeitos = p_refeitos,
           preco_batidas = p_batidas, preco_strech = p_strech
     where pago_em is null and excluido_em is null
       and (preco_paletes, preco_refeitos, preco_batidas, preco_strech)
           is distinct from (p_paletes, p_refeitos, p_batidas, p_strech);
    get diagnostics n = row_count;
  end if;
  return n;
end
$$;

-- Até 40 fornecedores que contêm o texto; primeiro os que começam com ele.
create or replace function public.buscar_fornecedores(termo text) returns setof text
language sql stable security invoker set search_path = ''
as $$
  select f.nome from public.fornecedores f
   where strpos(f.nome, upper(trim(termo))) > 0
   order by strpos(f.nome, upper(trim(termo))) <> 1, f.nome
   limit 40
$$;

revoke all on function public.alterar_valores(numeric, numeric, numeric, numeric, boolean) from public, anon;
revoke all on function public.buscar_fornecedores(text) from public, anon;
grant execute on function public.alterar_valores(numeric, numeric, numeric, numeric, boolean) to authenticated;
grant execute on function public.buscar_fornecedores(text) to authenticated;


-- ---------- Permissões ----------
-- Primeiro tira tudo, depois dá só o necessário. Visitante sem login (anon)
-- não acessa nada. Ninguém apaga linhas pelo site: excluir só marca "excluido_em".

revoke all on public.perfis, public.precos, public.canhotos, public.fornecedores from anon, authenticated;

grant select on public.perfis, public.fornecedores to authenticated;
grant select, update on public.precos to authenticated;
grant select, insert, update on public.canhotos to authenticated;

alter table public.perfis enable row level security;
alter table public.precos enable row level security;
alter table public.canhotos enable row level security;
alter table public.fornecedores enable row level security;

drop policy if exists "ver o próprio perfil" on public.perfis;
create policy "ver o próprio perfil" on public.perfis
  for select to authenticated using (id = (select auth.uid()));

drop policy if exists "liberados veem os valores" on public.precos;
create policy "liberados veem os valores" on public.precos
  for select to authenticated using ((select privado.meu_papel()) is not null);

drop policy if exists "admin altera os valores" on public.precos;
create policy "admin altera os valores" on public.precos
  for update to authenticated
  using ((select privado.meu_papel()) = 'admin')
  with check ((select privado.meu_papel()) = 'admin');

drop policy if exists "liberados veem os canhotos" on public.canhotos;
create policy "liberados veem os canhotos" on public.canhotos
  for select to authenticated using ((select privado.meu_papel()) is not null);

drop policy if exists "liberados cadastram canhotos" on public.canhotos;
create policy "liberados cadastram canhotos" on public.canhotos
  for insert to authenticated with check ((select privado.meu_papel()) is not null);

drop policy if exists "liberados editam canhotos" on public.canhotos;
create policy "liberados editam canhotos" on public.canhotos
  for update to authenticated
  using ((select privado.meu_papel()) is not null)
  with check ((select privado.meu_papel()) is not null);

drop policy if exists "liberados veem os fornecedores" on public.fornecedores;
create policy "liberados veem os fornecedores" on public.fornecedores
  for select to authenticated using ((select privado.meu_papel()) is not null);


-- ---------- Atualização em tempo real ----------
-- Faz a tela de todos mudar assim que alguém grava.

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['canhotos', 'precos'] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end
$$;

notify pgrst, 'reload schema';
