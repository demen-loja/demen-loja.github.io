-- A contagem é administrativa. A vitrine recebe apenas os tamanhos com uma unidade.
alter table public.produtos add column ultimas_unidades text[] not null default '{}'::text[];

create table public.produto_estoque (
  produto_id text primary key references public.produtos(id) on delete cascade,
  quantidades jsonb not null default '{}'::jsonb,
  bloqueado_manualmente boolean not null default false,
  constraint produto_estoque_objeto check (jsonb_typeof(quantidades) = 'object')
);
alter table public.produto_estoque enable row level security;
revoke all on table public.produto_estoque from public, anon, authenticated;
grant select, insert, update on table public.produto_estoque to authenticated;
create policy produto_estoque_ler on public.produto_estoque
  for select to authenticated using ((select demen_private.eh_admin()));
create policy produto_estoque_inserir on public.produto_estoque
  for insert to authenticated with check ((select demen_private.eh_admin()));
create policy produto_estoque_atualizar on public.produto_estoque
  for update to authenticated using ((select demen_private.eh_admin()))
  with check ((select demen_private.eh_admin()));

create function public.salvar_produto_com_estoque(
  p_produto jsonb, p_quantidades jsonb, p_existente boolean
) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  r public.produtos;
  chaves text[];
  faltas text[];
  ultimas text[];
  bloqueado boolean;
begin
  if not coalesce(demen_private.eh_admin(), false) then
    raise exception 'Apenas administradores podem gerenciar o estoque.' using errcode='42501';
  end if;
  if jsonb_typeof(p_produto) is distinct from 'object' or
     jsonb_typeof(p_quantidades) is distinct from 'object' or p_existente is null then
    raise exception 'Confira os dados da peça e as quantidades.' using errcode='22023';
  end if;
  r := jsonb_populate_record(null::public.produtos, p_produto);
  if coalesce(r.id, '') !~ '^[a-z0-9][a-z0-9-]{0,139}$'
      or coalesce(cardinality(r.tam), 0) > 20
      or coalesce('__unico__' = any(r.tam), false) then
    raise exception 'Confira o código e os tamanhos da peça.' using errcode='22023';
  end if;
  chaves := case when coalesce(cardinality(r.tam), 0) = 0
    then array['__unico__']::text[] else r.tam end;
  if exists (
    select 1 from jsonb_each(p_quantidades) j(key, value)
    where not coalesce(j.key = any(chaves), false)
       or jsonb_typeof(j.value) <> 'number'
       or j.value::text !~ '^(0|[1-9][0-9]{0,4})$'
  ) then
    raise exception 'Use quantidades inteiras entre 0 e 99.999.' using errcode='22023';
  end if;
  bloqueado := coalesce(r.sem_estoque, false);
  select coalesce(array_agg(t order by n), '{}'::text[]) into faltas
  from unnest(coalesce(r.tam, '{}'::text[])) with ordinality a(t,n)
  where (p_quantidades ->> t = '0') or
    (not (p_quantidades ? t) and t = any(coalesce(r.esgotados, '{}'::text[])));
  select coalesce(array_agg(t order by n), '{}'::text[]) into ultimas
  from unnest(chaves) with ordinality a(t,n)
  where not bloqueado and p_quantidades ->> t = '1';
  r.sem_estoque := bloqueado or coalesce((p_quantidades ->> '__unico__') = '0', false);
  if p_existente then
    update public.produtos set nome=r.nome, marca=r.marca, cat=r.cat, sub=r.sub,
      preco=r.preco, tam=r.tam, esgotados=faltas, sem_estoque=r.sem_estoque,
      foto=r.foto, foto2=r.foto2, fotos=r.fotos, selo=r.selo, descr=r.descr, oculto=r.oculto,
      ultimas_unidades=ultimas where id=r.id;
    if not found then
      raise exception 'A peça não existe mais. Atualize a lista.' using errcode='P0002';
    end if;
  else
    insert into public.produtos
      (id,nome,marca,cat,sub,preco,tam,esgotados,sem_estoque,foto,foto2,fotos,selo,descr,oculto,ordem,ultimas_unidades)
    values (r.id,r.nome,r.marca,r.cat,r.sub,r.preco,r.tam,faltas,r.sem_estoque,
      r.foto,r.foto2,r.fotos,r.selo,r.descr,r.oculto,coalesce(r.ordem,0),ultimas);
  end if;
  insert into public.produto_estoque(produto_id,quantidades,bloqueado_manualmente)
    values(r.id,p_quantidades,bloqueado)
  on conflict (produto_id) do update
    set quantidades=excluded.quantidades, bloqueado_manualmente=excluded.bloqueado_manualmente;
end;
$$;
revoke all on function public.salvar_produto_com_estoque(jsonb,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.salvar_produto_com_estoque(jsonb,jsonb,boolean) to authenticated;

comment on column public.produtos.ultimas_unidades is 'Apenas tamanhos com uma unidade. __unico__ representa uma peça sem tamanho.';
comment on table public.produto_estoque is 'Quantidades lançadas pela loja; ausente é quantidade desconhecida. Sem baixa automática.';
