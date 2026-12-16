begin;
insert into auth.users(id) values
('b0000000-0000-4000-8000-000000000001'),('b0000000-0000-4000-8000-000000000002'),
('b0000000-0000-4000-8000-000000000003'),('b0000000-0000-4000-8000-000000000004');
insert into public.profiles(id,role,landlord_id) values
('b0000000-0000-4000-8000-000000000001','admin',null),('b0000000-0000-4000-8000-000000000002','admin',null),
('b0000000-0000-4000-8000-000000000003','tenant','b0000000-0000-4000-8000-000000000001'),
('b0000000-0000-4000-8000-000000000004','tenant','b0000000-0000-4000-8000-000000000002');
insert into public.departments(id,name,owner_id,tenant_id,expected_amount,due_day) values
('d0000000-0000-4000-8000-000000000001','Test A','b0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000003',100,5),
('d0000000-0000-4000-8000-000000000002','Test B','b0000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-000000000004',100,5);
insert into public.rent_records(owner_id,department_id,rent_month,amount,status,payment_method,voucher_path)
select owner_id,id,'2026-01',100,'paid','deposit',id::text || '/test.pdf'
from public.departments where id::text like 'd0000000-0000-4000-8000-00000000000%';
insert into storage.objects(bucket_id,name)
select 'rent-vouchers', voucher_path from public.rent_records
where department_id::text like 'd0000000-0000-4000-8000-00000000000%';

set local role authenticated;
do $$
declare n int; other int; own uuid; foreign_tenant uuid; affected int;
begin
  for n in 1..2 loop
    other := 3 - n;
    perform set_config('request.jwt.claim.sub','b0000000-0000-4000-8000-00000000000' || n,true);
    own := ('d0000000-0000-4000-8000-00000000000' || n)::uuid;
    foreign_tenant := ('b0000000-0000-4000-8000-00000000000' || (other+2))::uuid;
    if (select count(*) from public.departments) <> 1
      or (select count(*) from public.profiles where role='tenant') <> 1
      or (select count(*) from public.rent_records) <> 1
      or (select count(*) from public.department_occupancies) <> 1
      or (select count(*) from storage.objects where bucket_id='rent-vouchers') <> 1
      or exists (select 1 from public.profiles where id=foreign_tenant)
      or not exists (select 1 from storage.objects where name=own::text || '/test.pdf')
    then raise exception 'Isolation failed for landlord %',n; end if;
    update public.departments set name='Blocked' where id=('d0000000-0000-4000-8000-00000000000' || other)::uuid;
    get diagnostics affected = row_count;
    if affected <> 0 then raise exception 'Cross-owner update succeeded'; end if;
    begin
      update public.departments set tenant_id=foreign_tenant where id=own;
      raise exception 'Cross-owner assignment succeeded';
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
rollback;
select 'Both landlord identities passed RLS checks' as result;
