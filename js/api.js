// Verbindung zu Supabase. Alle Daten laufen über freigegebene Funktionen (RPC).
import { store } from './ui.js';

const cfg = window.MZD_CONFIG || {};
const url = (location.hostname === 'localhost' ? location.origin : cfg.supabaseUrl) || location.origin;   // localhost = lokaler Testserver
const key = cfg.supabaseKey || 'local-test-key';

export const sb = window.supabase.createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'mzd-staff-auth' },
});

export async function rpc(fn, args = {}) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) {
    if (error.code === '28000') { driver.clear(); location.hash = '#/'; }
    throw new Error(error.message || 'Unbekannter Fehler');
  }
  return data;
}

// ---------- Fahrerinnen und Fahrer (PIN-Sitzung) ----------
export const driver = {
  get token() { return store('mzd_token'); },
  get id() { return store('mzd_driver'); },
  get name() { return store('mzd_driver_name'); },
  set(s) { store('mzd_token', s.token); store('mzd_driver', s.id); store('mzd_driver_name', s.name); },
  clear() { store('mzd_token', null); store('mzd_driver', null); store('mzd_driver_name', null); },
  call(fn, args = {}) { return rpc(fn, { p_token: this.token, ...args }); },
};
