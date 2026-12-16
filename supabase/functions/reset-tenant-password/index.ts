import { createClient } from 'npm:@supabase/supabase-js@2';

const allowedOrigins = new Set(
  (Deno.env.get('APP_ORIGINS') ?? 'http://127.0.0.1:5174,http://127.0.0.1:5173')
    .split(',').map((origin) => origin.trim()),
);

Deno.serve(async (request) => {
  const origin = request.headers.get('Origin');
  if (origin && !allowedOrigins.has(origin)) {
    return new Response(null, { status: 403 });
  }

  const headers = {
    'Access-Control-Allow-Origin': origin ?? 'null',
    'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  const json = (status: number, body: object) => Response.json(body, { status, headers });

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return json(405, { message: 'Método no permitido.' });

  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) {
    return json(401, { message: 'Inicia sesión de nuevo.' });
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: { user }, error: authError } = await admin.auth.getUser(authorization.slice(7));
  if (authError || !user) return json(401, { message: 'Inicia sesión de nuevo.' });

  const { data: profile, error: profileError } = await admin.from('profiles')
    .select('role, suspended').eq('id', user.id).maybeSingle();
  if (profileError) return json(503, { message: 'No se pudo verificar tu perfil.' });
  if (profile?.role !== 'admin' || profile.suspended) return json(403, { message: 'Esta acción requiere una cuenta de administrador activa.' });

  const body = await request.json().catch(() => null);
  const tenantId = body?.tenantId;
  if (typeof tenantId !== 'string' || !/^[0-9a-f-]{36}$/i.test(tenantId)) {
    return json(400, { message: 'Selecciona un inquilino válido.' });
  }

  const [assignment, tenant] = await Promise.all([
    admin.from('departments').select('id').eq('owner_id', user.id).eq('tenant_id', tenantId)
      .eq('active', true).limit(1).maybeSingle(),
    admin.from('profiles').select('id').eq('id', tenantId).eq('role', 'tenant').eq('landlord_id', user.id).maybeSingle(),
  ]);
  if (assignment.error || tenant.error) return json(503, { message: 'No se pudo verificar la asignación.' });
  if (!assignment.data || !tenant.data) return json(403, { message: 'Solo puedes restablecer el acceso de un inquilino asignado a una propiedad tuya.' });

  const bytes = crypto.getRandomValues(new Uint8Array(18));
  const password = 'Rc!' + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const { error } = await admin.auth.admin.updateUserById(tenantId, { password });
  return error
    ? json(502, { message: 'No se pudo restablecer la contraseña.' })
    : json(200, { password });
});
