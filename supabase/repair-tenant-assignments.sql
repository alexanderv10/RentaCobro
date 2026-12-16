begin;

-- Restore automatic profile creation for future accounts as part of the repair.
create or replace function public.create_provisioned_tenant_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, role, display_name)
  values (new.id, 'tenant', new.raw_app_meta_data ->> 'rentacobro_tenant_name');
  return new;
end;
$$;

revoke execute on function public.create_provisioned_tenant_profile()
from public, anon, authenticated;

drop trigger if exists create_provisioned_tenant_profile on auth.users;
create trigger create_provisioned_tenant_profile
after insert on auth.users
for each row
when (new.raw_app_meta_data ? 'rentacobro_tenant_name')
execute function public.create_provisioned_tenant_profile();

-- Recover profiles only for accounts provisioned by the admin Edge Function.
insert into public.profiles (id, role, display_name)
select id, 'tenant', btrim(raw_app_meta_data ->> 'rentacobro_tenant_name')
from auth.users
where jsonb_typeof(raw_app_meta_data -> 'rentacobro_tenant_name') = 'string'
  and char_length(btrim(raw_app_meta_data ->> 'rentacobro_tenant_name')) between 1 and 80
on conflict (id) do nothing;

-- Preserve assignments. If an ID has no profile, validation fails and rolls back.
alter table public.departments drop constraint if exists departments_tenant_id_fkey;
alter table public.departments add constraint departments_tenant_id_fkey
  foreign key (tenant_id) references public.profiles(id) on delete set null;

commit;
