begin;
alter table public.rent_records add column if not exists rejection_reason text
  check (char_length(btrim(rejection_reason)) between 1 and 300);
alter table public.rent_records add column if not exists tenant_id uuid;
alter table public.rent_records add column if not exists tenant_name text;
alter table public.rent_records add column if not exists department_name text;

update public.rent_records r set department_name = d.name
from public.departments d where d.id = r.department_id and r.department_name is null;

update public.rent_records r
set tenant_id = p.id, tenant_name = p.display_name
from public.profiles p
where r.tenant_id is null and p.id = r.submitted_by and p.role = 'tenant';

create table if not exists public.department_occupancies (
  id bigint generated always as identity primary key,
  department_id uuid not null references public.departments(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  tenant_id uuid not null,
  tenant_name text,
  department_name text,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index if not exists department_open_occupancy
  on public.department_occupancies(department_id) where ended_at is null;
alter table public.department_occupancies enable row level security;
drop policy if exists read_department_occupancies on public.department_occupancies;
create policy read_department_occupancies on public.department_occupancies
  for select to authenticated using (owner_id = auth.uid() or tenant_id = auth.uid());
grant select on public.department_occupancies to authenticated;

alter table public.department_occupancies add column if not exists department_name text;
insert into public.department_occupancies(department_id, owner_id, tenant_id, tenant_name, department_name)
select id, owner_id, tenant_id, tenant_name, name from public.departments where tenant_id is not null
on conflict do nothing;

create or replace function public.track_department_occupancy()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.tenant_id is not distinct from old.tenant_id then return new; end if;
    update public.department_occupancies set ended_at = statement_timestamp()
    where department_id = new.id and ended_at is null;
  end if;
  if new.tenant_id is not null then
    insert into public.department_occupancies (department_id, owner_id, tenant_id, tenant_name, department_name, started_at)
    values (new.id, new.owner_id, new.tenant_id, new.tenant_name, new.name, statement_timestamp());
  end if;
  return new;
end;
$$;
drop trigger if exists track_department_occupancy on public.departments;
create trigger track_department_occupancy after insert or update of tenant_id on public.departments
for each row execute function public.track_department_occupancy();

drop policy if exists "admins and tenants can read rent records" on public.rent_records;
create policy "admins and tenants can read rent records" on public.rent_records
for select to authenticated using (owner_id = auth.uid() or tenant_id = auth.uid());

drop policy if exists "tenants can update own submitted rent records" on public.rent_records;
create policy "tenants can update own submitted rent records" on public.rent_records
for update to authenticated
using (submitted_by = auth.uid() and status in ('submitted', 'rejected') and tenant_id = auth.uid()
  and public.user_rents_department(department_id))
with check (submitted_by = auth.uid() and status = 'submitted' and tenant_id = auth.uid()
  and public.user_rents_department(department_id));

create or replace function public.enforce_tenant_payment()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    select d.tenant_id, coalesce(p.display_name, d.tenant_name), d.name
    into new.tenant_id, new.tenant_name, new.department_name
    from public.departments d left join public.profiles p on p.id = d.tenant_id
    where d.id = new.department_id;
  else
    new.tenant_id := old.tenant_id;
    new.tenant_name := old.tenant_name;
    new.department_name := old.department_name;
  end if;

  if public.current_user_role() is distinct from 'tenant' then return new; end if;

  if tg_op = 'UPDATE' then
    if old.status not in ('submitted', 'rejected')
      or (new.id, new.department_id, new.rent_month, new.owner_id, new.submitted_by)
        is distinct from (old.id, old.department_id, old.rent_month, old.owner_id, old.submitted_by)
      or (old.status = 'rejected' and new.voucher_path is not distinct from old.voucher_path) then
      raise exception 'Adjunta un comprobante nuevo para corregir el reporte.';
    end if;
    new.amount := old.amount;
    new.paid_at := old.paid_at;
  else
    select expected_amount into new.amount from public.departments
      where id = new.department_id and tenant_id = auth.uid();
    new.paid_at := (statement_timestamp() at time zone 'America/Guayaquil')::date;
  end if;

  if new.amount is null or not exists (
    select 1 from storage.objects
    where bucket_id = 'rent-vouchers' and name = new.voucher_path
      and split_part(name, '/', 1) = auth.uid()::text
      and split_part(name, '/', 2) = new.department_id::text
      and split_part(name, '/', 3) = new.rent_month::text
  ) then raise exception 'Adjunta un comprobante para el departamento y mes seleccionados.'; end if;

  new.voucher_url := null;
  new.reviewed_by := null;
  new.rejection_reason := null;
  return new;
end;
$$;
drop trigger if exists enforce_tenant_payment on public.rent_records;
create trigger enforce_tenant_payment before insert or update on public.rent_records
for each row execute function public.enforce_tenant_payment();

drop policy if exists "admins and uploaders can read vouchers" on storage.objects;
create policy "admins and uploaders can read vouchers" on storage.objects
for select to authenticated using (
  bucket_id = 'rent-vouchers' and (owner = auth.uid() or exists (
    select 1 from public.rent_records r where r.voucher_path = storage.objects.name
      and (r.owner_id = auth.uid() or r.tenant_id = auth.uid())
  ))
);
commit;
