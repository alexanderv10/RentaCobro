# RentaCobro

Aplicacion web minimalista para gestionar el cobro mensual de propiedades en arriendo.

## Ejecutar localmente

```bash
npm install
npm run dev
```

Copia `.env.example` como `.env.local` y agrega las claves publicas de Supabase.

## Supabase

1. Crea un proyecto en Supabase.
2. Ejecuta `supabase/schema.sql` en el SQL editor.
3. Crea o verifica el bucket `rent-vouchers`.
4. Activa Auth por email/password en Supabase.
5. Crea usuarios desde Authentication > Users, copia cada UUID y crea su perfil con rol `admin` o `tenant`.
6. Configura `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` y `VITE_SUPABASE_STORAGE_BUCKET`.

## Roles

- `admin`: crea y ve sus propiedades, registra pagos y confirma comprobantes enviados por inquilinos.
- `tenant`: ve solo las propiedades asignadas a su usuario y envia comprobantes como `EN REVISION`.

La deteccion del dashboard es automatica: al iniciar sesion, la app lee `profiles.role`.
El admin puede registrar propiedades desde el boton `Nueva propiedad` y asignarlas a un inquilino existente.

Ejemplo de perfil admin:

```sql
insert into public.profiles (id, role, display_name)
values ('ADMIN_USER_ID', 'admin', 'Administrador');
```

Ejemplo de perfil inquilino:

```sql
insert into public.profiles (id, role, display_name)
values ('TENANT_USER_ID', 'tenant', 'Nombre del inquilino');
```

Tambien puedes crear una propiedad por SQL si lo necesitas:

```sql
insert into public.departments (owner_id, tenant_id, name, tenant_name, expected_amount, due_day)
values ('ADMIN_USER_ID', 'TENANT_USER_ID', 'Departamento 1', 'Nombre del inquilino', 450.00, 5);
```

La app funciona con datos demo cuando Supabase no esta configurado. Con Supabase configurado, las politicas RLS separan datos y acciones por rol.
