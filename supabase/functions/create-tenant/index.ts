import { createClient } from 'npm:@supabase/supabase-js@2';
import { tenantIdPattern, tenantLoginEmail } from '../_shared/tenant-login.js';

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
  if (body?.action === 'rename' || body?.action === 'details') {
    const displayName = typeof body.name === 'string' ? body.name.trim() : '';
    const id = typeof body.id === 'string' ? body.id : '';
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
      || (body.action === 'rename' && (!displayName || Array.from(displayName).length > 80
        || /[\u0000-\u001f\u007f]/.test(displayName)))) {
      return json(400, { message: 'Ingresa un nombre válido para el inquilino.' });
    }
    const tenantId = typeof body.tenantId === 'string' ? body.tenantId.trim() : '';
    if (tenantId && !tenantIdPattern.test(tenantId)) {
      return json(400, { message: 'Ingresa una cédula de 10 dígitos.' });
    }
    const { data: owned, error: ownershipError } = await admin.from('profiles').select('id')
      .eq('id', id).eq('role', 'tenant').eq('landlord_id', user.id).maybeSingle();
    if (ownershipError) return json(503, { message: 'No se pudo verificar el inquilino.' });
    if (!owned) return json(404, { message: 'No se encontró el inquilino.' });
    if (body.action === 'details') {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (error) return json(503, { message: 'No se pudo consultar la cédula.' });
      return json(200, { tenantId: data.user?.app_metadata.rentacobro_tenant_id ?? '' });
    }
    if (tenantId) {
      const { error: authUpdateError } = await admin.auth.admin.updateUserById(id, {
        email: await tenantLoginEmail(tenantId),
        email_confirm: true,
        app_metadata: { rentacobro_tenant_name: displayName, rentacobro_landlord_id: user.id, rentacobro_tenant_id: tenantId },
      });
      if (authUpdateError) {
        if (authUpdateError.code === 'email_exists' || authUpdateError.code === 'user_already_exists') {
          return json(409, { message: 'Esa cédula ya pertenece a otra cuenta.' });
        }
        return json(503, { message: 'No se pudo actualizar la cédula de acceso.' });
      }
    }
    const { data, error } = await admin.from('profiles').update({ display_name: displayName })
      .eq('id', id).eq('role', 'tenant').eq('landlord_id', user.id)
      .select('id, display_name, role').maybeSingle();
    if (error) return json(503, { message: tenantId
      ? 'Se actualizó la cédula de acceso, pero no se pudo guardar el nombre. Reintenta el cambio de nombre.'
      : 'No se pudo guardar el nombre.' });
    if (!data) return json(404, { message: 'No se encontró el inquilino.' });
    return json(200, data);
  }
  const name = typeof body?.name === 'string' ? body.name.replace(/[\u0000-\u001f\u007f]/g, '').trim() : '';
  const tenantId = typeof body?.tenantId === 'string' ? body.tenantId.trim() : '';
  const password = body?.password;
  if (!name || Array.from(name).length > 80 || !tenantIdPattern.test(tenantId)
    || typeof password !== 'string' || Array.from(password).length < 12 || new TextEncoder().encode(password).length > 72) {
    return json(400, { message: 'Ingresa un nombre, una cédula de 10 dígitos y una contraseña de al menos 12 caracteres (máximo 72 bytes).' });
  }

  const email = await tenantLoginEmail(tenantId);
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { rentacobro_tenant_name: name, rentacobro_landlord_id: user.id, rentacobro_tenant_id: tenantId },
  });
  let account = data.user;
  if (error?.code === 'email_exists' || error?.code === 'user_already_exists') {
    // Require proof of access before completing an earlier registration.
    const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: existing } = await client.auth.signInWithPassword({ email, password });
    if (existing.user?.app_metadata.rentacobro_landlord_id !== user.id) {
      return json(409, { message: 'La cédula ya está registrada. Si el alta quedó incompleta, usa la contraseña original.' });
    }
    account = existing.user;
  } else if (error || !account) {
    return json(502, { message: 'No se pudo crear la cuenta. Verifica la configuración de Supabase e inténtalo de nuevo.' });
  }

  const { error: saveError } = await admin.from('profiles').upsert({
    id: account.id,
    display_name: account.app_metadata.rentacobro_tenant_name,
    role: 'tenant',
    landlord_id: user.id,
  }, { onConflict: 'id', ignoreDuplicates: true });
  if (saveError) {
    return json(503, { message: 'No se pudo completar el perfil. Reintenta con la misma cédula y contraseña.' });
  }
  const { data: tenant, error: tenantError } = await admin.from('profiles')
    .select('id, display_name, role').eq('id', account.id).eq('role', 'tenant').eq('landlord_id', user.id).maybeSingle();
  if (tenantError || !tenant) {
    return json(503, { message: 'No se pudo verificar el perfil de inquilino. Inténtalo de nuevo.' });
  }
  return json(201, tenant);
});
