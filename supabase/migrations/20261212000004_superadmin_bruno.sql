-- Lume Nails - Superadmin do Bruno
-- Garante que b.liraa1990@gmail.com seja reconhecido como superadmin ao logar,
-- inclusive se o usuario ainda for criado pelo convite do Supabase Auth.
-- Idempotente. Nao cria usuario nem senha.

create or replace function public.ensure_bruno_superadmin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(coalesce(new.email, '')) = 'b.liraa1990@gmail.com' then
    insert into public.profiles (id, salon_id, role)
    values (new.id, null, 'superadmin')
    on conflict (id) do update set role = 'superadmin';
  end if;
  return new;
end;
$$;

revoke all on function public.ensure_bruno_superadmin() from public;

drop trigger if exists trg_ensure_bruno_superadmin on auth.users;
create trigger trg_ensure_bruno_superadmin
  after insert or update of email on auth.users
  for each row execute function public.ensure_bruno_superadmin();

-- Se o usuario ja existir, promove agora.
insert into public.profiles (id, salon_id, role)
select u.id, null, 'superadmin'
from auth.users u
where lower(u.email) = 'b.liraa1990@gmail.com'
on conflict (id) do update set role = 'superadmin';

-- Remove superadmin de qualquer outro usuario (inclui e-mails de teste
-- promovidos pela migracao antiga, ex.: teste@lumenails.com.br).
update public.profiles p
set role = 'owner'
from auth.users u
where u.id = p.id
  and p.role = 'superadmin'
  and lower(coalesce(u.email, '')) <> 'b.liraa1990@gmail.com';

update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) - 'role'
where lower(coalesce(email, '')) <> 'b.liraa1990@gmail.com'
  and coalesce(raw_app_meta_data ->> 'role', '') = 'superadmin';
