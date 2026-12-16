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

  const { data: operator, error: checkError } = await admin.from('platform_operators')
    .select('user_id').eq('user_id', user.id).maybeSingle();
  if (checkError) return json(503, { message: 'No se pudo verificar el acceso.' });
  if (!operator) return json(403, { message: 'Esta acción requiere acceso de operador.' });

  const body = await request.json().catch(() => null);
  if (body?.action === 'list') {
    const { data, error } = await admin.from('profiles').select('id,display_name,suspended,created_at')
      .eq('role', 'admin').order('display_name').range(0, 999);
    return error ? json(503, { message: 'No se pudo cargar la lista.' }) : json(200, { owners: data });
  }
  if (body?.action === 'create') {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = body.password;
    if (!name || name.length > 80 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== 'string' || password.length < 12 || new TextEncoder().encode(password).length > 72) {
      return json(400, { message: 'Revisa el nombre, el correo y la contraseña inicial.' });
    }
    const { data, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, app_metadata: { rentacobro_owner_name: name },
    });
    if (error?.code === 'email_exists' || error?.code === 'user_already_exists') {
      return json(409, { message: 'Ya existe una cuenta con ese correo.' });
    }
    if (error || !data.user) return json(503, { message: 'No se pudo crear la cuenta.' });

    const { error: profileError } = await admin.from('profiles').upsert({
      id: data.user.id, role: 'admin', display_name: name,
    }, { onConflict: 'id', ignoreDuplicates: true });
    if (profileError) return json(503, { message: 'No se pudo completar el perfil del dueño.' });
    return json(201, { ok: true });
  }
  if (body?.action === 'access') {
    if (typeof body.suspended !== 'boolean' || typeof body.ownerId !== 'string' ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.ownerId)) {
      return json(400, { message: 'Selecciona una cuenta válida.' });
    }
    const { data: targetOperator, error: targetError } = await admin.from('platform_operators')
      .select('user_id').eq('user_id', body.ownerId).maybeSingle();
    if (targetError) return json(503, { message: 'No se pudo verificar la cuenta.' });
    if (targetOperator) return json(403, { message: 'Las cuentas de operador tienen acceso protegido.' });
    const { data, error } = await admin.from('profiles').update({ suspended: body.suspended })
      .eq('id', body.ownerId).eq('role', 'admin').select('id').maybeSingle();
    return error ? json(503, { message: 'No se pudo actualizar el acceso.' })
      : data ? json(200, { ok: true }) : json(404, { message: 'No se encontró la cuenta de dueño.' });
  }
  return json(400, { message: 'Acción desconocida.' });
});
