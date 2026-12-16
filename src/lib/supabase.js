import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const storageBucket = import.meta.env.VITE_SUPABASE_STORAGE_BUCKET || 'rent-vouchers';
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
export const isOperatorRoute = window.location.pathname.replace(/\/+$/, '') === '/paneloperador';

if (isOperatorRoute) {
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) window.location.reload();
  });
}

function getTabAuthOptions() {
  const tabKey = 'rentacobro-dev-auth-key';
  let storageKey = sessionStorage.getItem(tabKey);
  if (!storageKey) {
    storageKey = `rentacobro-dev-${crypto.randomUUID()}`;
    sessionStorage.setItem(tabKey, storageKey);
  }
  // Supabase also uses storageKey as its cross-tab broadcast channel name.
  return { storage: sessionStorage, storageKey };
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
    auth: isOperatorRoute
      ? { persistSession: false, detectSessionInUrl: false }
      : import.meta.env.DEV ? getTabAuthOptions() : undefined,
  })
  : null;

export function signOut() {
  return supabase.auth.signOut({ scope: isOperatorRoute || import.meta.env.DEV ? 'local' : 'global' });
}
