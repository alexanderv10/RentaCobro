alter table public.rent_records
  add column if not exists payment_method text
  check (payment_method in ('cash', 'deposit', 'transfer'));

create or replace function public.set_rent_payment_method()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.current_user_role() = 'tenant' then
    new.payment_method := 'transfer';
  elsif tg_op = 'INSERT' and public.current_user_role() = 'admin'
    and (new.payment_method is null or new.payment_method not in ('cash', 'deposit')) then
    raise exception 'Selecciona efectivo o depósito bancario.';
  end if;
  return new;
end;
$$;

drop trigger if exists set_rent_payment_method on public.rent_records;
create trigger set_rent_payment_method
before insert or update on public.rent_records
for each row execute function public.set_rent_payment_method();
