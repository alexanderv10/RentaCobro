  create extension if not exists "pgcrypto";

  create table if not exists public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    role text not null check (role in ('admin', 'tenant')),
    display_name text check (display_name is null or length(trim(display_name)) between 1 and 80),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );

  create table if not exists public.departments (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    tenant_id uuid references public.profiles(id) on delete set null,
    name text not null check (length(trim(name)) between 1 and 80),
    tenant_name text check (tenant_name is null or length(trim(tenant_name)) between 1 and 80),
    expected_amount numeric(10, 2) not null default 0 check (expected_amount >= 0 and expected_amount <= 100000),
    due_day integer not null default 5 check (due_day between 1 and 31),
    active boolean not null default true,
    created_at timestamptz not null default now()
  );

  create table if not exists public.rent_records (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    department_id uuid not null references public.departments(id) on delete cascade,
    rent_month char(7) not null check (rent_month ~ '^[0-9]{4}-[0-9]{2}$'),
    amount numeric(10, 2) not null check (amount >= 0 and amount <= 100000),
    paid_at date not null default current_date,
    status text not null default 'submitted' check (status in ('submitted', 'paid', 'rejected')),
    submitted_by uuid references auth.users(id) on delete set null,
    reviewed_by uuid references auth.users(id) on delete set null,
    bank_reference text check (bank_reference is null or length(trim(bank_reference)) <= 120),
    notes text check (notes is null or length(trim(notes)) <= 500),
    voucher_url text check (voucher_url is null or voucher_url ~ '^https://.+'),
    voucher_path text check (voucher_path is null or length(trim(voucher_path)) <= 500),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (department_id, rent_month)
  );

  alter table public.departments add column if not exists tenant_id uuid references public.profiles(id) on delete set null;
  alter table public.rent_records add column if not exists status text not null default 'paid' check (status in ('submitted', 'paid', 'rejected'));
  alter table public.rent_records add column if not exists submitted_by uuid references auth.users(id) on delete set null;
  alter table public.rent_records add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
  alter table public.rent_records alter column owner_id drop default;

  alter table public.profiles drop constraint if exists profiles_display_name_check;
  alter table public.profiles add constraint profiles_display_name_check
    check (display_name is null or length(trim(display_name)) between 1 and 80);

  alter table public.departments drop constraint if exists departments_name_check;
  alter table public.departments add constraint departments_name_check
    check (length(trim(name)) between 1 and 80);

  alter table public.departments drop constraint if exists departments_tenant_name_check;
  alter table public.departments add constraint departments_tenant_name_check
    check (tenant_name is null or length(trim(tenant_name)) between 1 and 80);

  alter table public.departments drop constraint if exists departments_expected_amount_check;
  alter table public.departments add constraint departments_expected_amount_check
    check (expected_amount >= 0 and expected_amount <= 100000);

  alter table public.rent_records drop constraint if exists rent_records_amount_check;
  alter table public.rent_records add constraint rent_records_amount_check
    check (amount >= 0 and amount <= 100000);

  alter table public.rent_records drop constraint if exists rent_records_bank_reference_check;
  alter table public.rent_records add constraint rent_records_bank_reference_check
    check (bank_reference is null or length(trim(bank_reference)) <= 120);

  alter table public.rent_records drop constraint if exists rent_records_notes_check;
  alter table public.rent_records add constraint rent_records_notes_check
    check (notes is null or length(trim(notes)) <= 500);

  alter table public.rent_records drop constraint if exists rent_records_voucher_url_check;
  alter table public.rent_records add constraint rent_records_voucher_url_check
    check (voucher_url is null or voucher_url ~ '^https://.+');

  alter table public.rent_records drop constraint if exists rent_records_voucher_path_check;
  alter table public.rent_records add constraint rent_records_voucher_path_check
    check (voucher_path is null or length(trim(voucher_path)) <= 500);

  create or replace function public.set_updated_at()
  returns trigger as $$
  begin
    new.updated_at = now();
    return new;
  end;
  $$ language plpgsql;

  drop trigger if exists profiles_updated_at on public.profiles;
  create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

  drop trigger if exists rent_records_updated_at on public.rent_records;
  create trigger rent_records_updated_at
  before update on public.rent_records
  for each row execute function public.set_updated_at();

  create or replace function public.current_user_role()
  returns text
  language sql
  security definer
  set search_path = public
  as $$
    select role from public.profiles where id = auth.uid()
  $$;

  create or replace function public.is_admin()
  returns boolean
  language sql
  security definer
  set search_path = public
  as $$
    select coalesce(public.current_user_role() = 'admin', false)
  $$;

  create or replace function public.user_owns_department(department_uuid uuid)
  returns boolean
  language sql
  security definer
  set search_path = public
  as $$
    select exists (
      select 1 from public.departments
      where id = department_uuid
      and owner_id = auth.uid()
    )
  $$;

  create or replace function public.user_rents_department(department_uuid uuid)
  returns boolean
  language sql
  security definer
  set search_path = public
  as $$
    select exists (
      select 1 from public.departments
      where id = department_uuid
      and tenant_id = auth.uid()
    )
  $$;

  alter table public.profiles enable row level security;
  alter table public.departments enable row level security;
  alter table public.rent_records enable row level security;

  drop policy if exists "users can read own profile" on public.profiles;
  drop policy if exists "admins can read profiles" on public.profiles;
  drop policy if exists "users can update own profile name" on public.profiles;
  drop policy if exists "owners can read departments" on public.departments;
  drop policy if exists "owners can insert departments" on public.departments;
  drop policy if exists "owners can update departments" on public.departments;
  drop policy if exists "admins and tenants can read departments" on public.departments;
  drop policy if exists "admins can insert departments" on public.departments;
  drop policy if exists "admins can update departments" on public.departments;
  drop policy if exists "owners can read rent records" on public.rent_records;
  drop policy if exists "owners can insert rent records" on public.rent_records;
  drop policy if exists "owners can update rent records" on public.rent_records;
  drop policy if exists "admins and tenants can read rent records" on public.rent_records;
  drop policy if exists "admins can insert paid rent records" on public.rent_records;
  drop policy if exists "tenants can submit rent records" on public.rent_records;
  drop policy if exists "admins can update rent records" on public.rent_records;
  drop policy if exists "tenants can update own submitted rent records" on public.rent_records;

  create policy "users can read own profile"
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

  create policy "admins can read profiles"
  on public.profiles for select
  to authenticated
  using (public.is_admin());

  create policy "users can update own profile name"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid() and role = (select role from public.profiles where id = auth.uid()));

  create policy "admins and tenants can read departments"
  on public.departments for select
  to authenticated
  using (
    active = true
    and (
      owner_id = auth.uid()
      or tenant_id = auth.uid()
    )
  );

  create policy "admins can insert departments"
  on public.departments for insert
  to authenticated
  with check (owner_id = auth.uid() and public.is_admin());

  create policy "admins can update departments"
  on public.departments for update
  to authenticated
  using (owner_id = auth.uid() and public.is_admin())
  with check (owner_id = auth.uid() and public.is_admin());

  create policy "admins and tenants can read rent records"
  on public.rent_records for select
  to authenticated
  using (
    owner_id = auth.uid()
    or public.user_rents_department(department_id)
  );

  create policy "admins can insert paid rent records"
  on public.rent_records for insert
  to authenticated
  with check (
    owner_id = auth.uid()
    and submitted_by = auth.uid()
    and status = 'paid'
    and public.is_admin()
    and public.user_owns_department(department_id)
  );

  create policy "tenants can submit rent records"
  on public.rent_records for insert
  to authenticated
  with check (
    submitted_by = auth.uid()
    and status = 'submitted'
    and public.user_rents_department(department_id)
    and owner_id = (
      select owner_id from public.departments where id = department_id
    )
  );

  create policy "admins can update rent records"
  on public.rent_records for update
  to authenticated
  using (owner_id = auth.uid() and public.is_admin())
  with check (owner_id = auth.uid() and public.is_admin());

  create policy "tenants can update own submitted rent records"
  on public.rent_records for update
  to authenticated
  using (
    submitted_by = auth.uid()
    and status = 'submitted'
    and public.user_rents_department(department_id)
  )
  with check (
    submitted_by = auth.uid()
    and status = 'submitted'
    and public.user_rents_department(department_id)
  );

  insert into storage.buckets (id, name, public)
  values ('rent-vouchers', 'rent-vouchers', false)
  on conflict (id) do update set public = false;

  drop policy if exists "owners can upload vouchers" on storage.objects;
  drop policy if exists "owners can read vouchers" on storage.objects;
  drop policy if exists "authenticated users can upload vouchers" on storage.objects;
  drop policy if exists "admins and uploaders can read vouchers" on storage.objects;

  create policy "authenticated users can upload vouchers"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'rent-vouchers'
    and owner = auth.uid()
    and (storage.foldername(name))[1] = auth.uid()::text
    and coalesce((metadata->>'size')::bigint, 0) <= 8388608
    and lower(coalesce(metadata->>'mimetype', '')) in ('image/png', 'image/jpeg', 'application/pdf')
  );

  create policy "admins and uploaders can read vouchers"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'rent-vouchers'
    and (
      owner = auth.uid()
      or exists (
        select 1 from public.rent_records
        where rent_records.voucher_path = storage.objects.name
        and rent_records.owner_id = auth.uid()
      )
    )
  );

  -- Setup examples:
  -- 1) Create your admin user by logging in once.
  -- 2) Copy the admin UUID from Authentication > Users.
  -- 3) Run:
  --
  -- insert into public.profiles (id, role, display_name)
  -- values ('ADMIN_USER_ID', 'admin', 'Administrador');
  --
  -- 4) Each tenant logs in once. Copy each tenant UUID and create their profile:
  --
  -- insert into public.profiles (id, role, display_name)
  -- values ('TENANT_USER_ID', 'tenant', 'Nombre del inquilino');
  --
  -- 5) Create rental units and optionally assign a tenant_id:
  --
  -- insert into public.departments (owner_id, tenant_id, name, tenant_name, expected_amount, due_day)
  -- values
  --   ('ADMIN_USER_ID', 'TENANT_USER_ID', 'Departamento 1', 'Nombre del inquilino', 450.00, 5);
