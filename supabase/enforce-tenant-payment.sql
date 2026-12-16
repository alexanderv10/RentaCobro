begin;

create or replace function public.enforce_tenant_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'tenant' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status is distinct from 'submitted'
      or (new.id, new.department_id, new.rent_month, new.owner_id, new.submitted_by)
        is distinct from (old.id, old.department_id, old.rent_month, old.owner_id, old.submitted_by) then
      raise exception 'Solo puedes actualizar el comprobante de un pago en revisión.';
    end if;
    new.amount := old.amount;
    new.paid_at := old.paid_at;
  else
    select expected_amount into new.amount
    from public.departments
    where id = new.department_id and tenant_id = auth.uid();
    new.paid_at := (statement_timestamp() at time zone 'America/Guayaquil')::date;
  end if;

  if new.amount is null or not exists (
    select 1 from storage.objects
    where bucket_id = 'rent-vouchers' and name = new.voucher_path
      and split_part(name, '/', 1) = auth.uid()::text
      and split_part(name, '/', 2) = new.department_id::text
      and split_part(name, '/', 3) = new.rent_month::text
  ) then
    raise exception 'Adjunta un comprobante para el departamento y mes seleccionados.';
  end if;

  new.voucher_url := null;
  new.reviewed_by := null;
  return new;
end;
$$;

drop trigger if exists enforce_tenant_payment on public.rent_records;
create trigger enforce_tenant_payment
before insert or update on public.rent_records
for each row execute function public.enforce_tenant_payment();

commit;
