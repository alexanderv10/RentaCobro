-- Run after schema.sql and before deploying the create-tenant Edge Function.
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
