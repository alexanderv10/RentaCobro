begin;
alter table public.profiles add column if not exists suspended boolean not null default false;
create table if not exists public.platform_operators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.platform_operators enable row level security;
revoke all on public.platform_operators from anon, authenticated;
grant select on public.platform_operators to authenticated, service_role;
create policy operator_reads_self on public.platform_operators for select to authenticated using (user_id = auth.uid());

create or replace function public.account_enabled()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select not suspended from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.protect_profile_ownership()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.id, new.role, new.landlord_id, new.suspended) is distinct from (old.id, old.role, old.landlord_id, old.suspended) then
    raise exception 'No puedes modificar los permisos del perfil.';
  end if;
  return new;
end;
$$;

create policy enabled_departments on public.departments as restrictive for all to authenticated
using (public.account_enabled()) with check (public.account_enabled());
create policy enabled_payments on public.rent_records as restrictive for all to authenticated
using (public.account_enabled()) with check (public.account_enabled());
create policy enabled_history on public.department_occupancies as restrictive for select to authenticated
using (public.account_enabled());
create policy enabled_profiles on public.profiles as restrictive for select to authenticated
using (id = auth.uid() or public.account_enabled());
create policy enabled_vouchers on storage.objects as restrictive for all to authenticated
using (bucket_id <> 'rent-vouchers' or public.account_enabled())
with check (bucket_id <> 'rent-vouchers' or public.account_enabled());

-- Provision operator-created owners atomically with their Auth accounts.
create or replace function public.create_operator_provisioned_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, role, display_name)
  values (new.id, 'admin', new.raw_app_meta_data ->> 'rentacobro_owner_name');
  return new;
end;
$$;
revoke execute on function public.create_operator_provisioned_owner() from public, anon, authenticated;
create trigger create_operator_provisioned_owner after insert on auth.users
for each row when (new.raw_app_meta_data ? 'rentacobro_owner_name')
execute function public.create_operator_provisioned_owner();

-- Replace operator@example.com with the email of the initial administrator before running.
insert into public.platform_operators(user_id)
select u.id from auth.users u join public.profiles p on p.id = u.id
where lower(u.email) = 'operator@example.com' and p.role = 'admin'
on conflict do nothing;
do $$ begin
  if not exists (select 1 from public.platform_operators) then
    raise exception 'No se encontró la cuenta administrativa inicial para el operador.';
  end if;
end $$;
commit;
