CREATE OR REPLACE FUNCTION public.demen_painel_pedidos(p_busca text DEFAULT ''::text, p_pagina integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 q text := pg_catalog.upper(pg_catalog.btrim(coalesce(p_busca,'')));
 edita boolean := coalesce(demen_private.pode_gerir_pedidos(),false);
begin
 if not edita and not (coalesce(demen_private.eh_admin(), false) and exists (
   select 1 from auth.users u where u.id=(select auth.uid())
     and lower(u.email)='daisymelo4@gmail.com' and u.email_confirmed_at is not null
 )) then raise exception 'Sem acesso ao painel' using errcode='42501'; end if;
 if char_length(q)>33 or (q<>'' and q !~ '^[A-Z0-9-]+$') or coalesce(p_pagina,0) not between 0 and 200 then
   raise exception 'Confira os critérios da busca' using errcode='22023';
 end if;
 return coalesce((
   select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(d) order by d.criado_em desc,d.id desc)
   from (
     select id::text as id,codigo,status,itens,total,frete_desc,cliente_nome,cliente_contato,cep,endereco,criado_em,
       entrega_status,entrega_transportadora,entrega_rastreio,entrega_atualizada_em,
       edita as pode_editar_entrega
     from public.pedidos
     where q='' or codigo like q || '%'
     order by criado_em desc,public.pedidos.id desc limit 21 offset (coalesce(p_pagina,0)*20)
   ) d
 ),'[]'::jsonb);
end;$function$;
