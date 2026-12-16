begin;
alter table public.profiles add column if not exists landlord_id uuid references auth.users(id) on delete set null;
create index if not exists profiles_landlord_idx on public.profiles(landlord_id);

-- Recover ownership only when the historical evidence is unambiguous.
with candidates as (
  select tenant_id, owner_id from public.departments where tenant_id is not null
  union
  select tenant_id, owner_id from public.department_occupancies
), unique_owner as (
  select tenant_id, min(owner_id::text)::uuid as owner_id
  from candidates group by tenant_id having count(*) = 1
)
update public.profiles p set landlord_id = u.owner_id
from unique_owner u where p.id = u.tenant_id and p.role = 'tenant' and p.landlord_id is null;

drop policy if exists "admins can read profiles" on public.profiles;
create policy "admins can read profiles" on public.profiles for select to authenticated
using (public.is_admin() and role = 'tenant' and landlord_id = auth.uid());

create or replace function public.protect_profile_ownership()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.id, new.role, new.landlord_id) is distinct from (old.id, old.role, old.landlord_id) then
    raise exception 'No puedes modificar el rol ni el propietario del perfil.';
  end if;
  return new;
end;
$$;
drop trigger if exists protect_profile_ownership on public.profiles;
create trigger protect_profile_ownership before update on public.profiles
for each row execute function public.protect_profile_ownership();

drop policy if exists "admins can insert departments" on public.departments;
create policy "admins can insert departments" on public.departments for insert to authenticated
with check (owner_id = auth.uid() and public.is_admin() and (
  tenant_id is null or exists (select 1 from public.profiles p where p.id = tenant_id and p.landlord_id = auth.uid() and p.role = 'tenant')
));
drop policy if exists "admins can update departments" on public.departments;
create policy "admins can update departments" on public.departments for update to authenticated
using (owner_id = auth.uid() and public.is_admin())
with check (owner_id = auth.uid() and public.is_admin() and (
  tenant_id is null or exists (select 1 from public.profiles p where p.id = tenant_id and p.landlord_id = auth.uid() and p.role = 'tenant')
));

drop policy if exists "admins and uploaders can read vouchers" on storage.objects;
create policy "admins and uploaders can read vouchers" on storage.objects for select to authenticated
using (bucket_id = 'rent-vouchers' and (owner = auth.uid() or exists (
  select 1 from public.rent_records r where r.voucher_path = storage.objects.name
    and (r.owner_id = auth.uid() or r.tenant_id = auth.uid())
)));

create or replace function public.create_provisioned_tenant_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, role, display_name, landlord_id)
  values (new.id, 'tenant', new.raw_app_meta_data ->> 'rentacobro_tenant_name',
          (new.raw_app_meta_data ->> 'rentacobro_landlord_id')::uuid);
  return new;
end;
$$;
revoke execute on function public.create_provisioned_tenant_profile() from public, anon, authenticated;
commit;
