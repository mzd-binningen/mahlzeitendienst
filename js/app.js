// Einstieg und Navigation (Hash-Router)
import { sb } from './api.js';
import { viewNames, viewPin, viewHome, viewPlan, viewForm, viewKonto, viewChat } from './driver.js';
import { staffRoute, passwordRecoveryModal, resetStaff } from './staff.js';
import { viewPrint } from './print.js';
import { viewInstall } from './install.js';
import { registerSW } from './push.js';
import { applyTheme } from './theme.js';
applyTheme();
import { toast, errText, pageSize } from './ui.js';

let recovering = false;
sb.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') { recovering = true; location.hash = '#/admin'; setTimeout(passwordRecoveryModal, 300); }
  if (event === 'SIGNED_OUT') resetStaff();
});

async function route() {
  let hash = location.hash || '#/';
  // Rückkehr von Bestätigungs- oder Reset-Mails (Supabase hängt Tokens an)
  if (/access_token=|error_description=|type=recovery|type=signup/.test(hash)) {
    if (/error_description=/.test(hash)) toast(decodeURIComponent((hash.match(/error_description=([^&]+)/) || [])[1] || '').replace(/\+/g, ' '), true);
    await sb.auth.getSession();
    history.replaceState(null, '', location.pathname + '#/admin');
    hash = '#/admin';
  }
  if (new URLSearchParams(location.search).has('admin') && (hash === '#/' || hash === '#')) {
    history.replaceState(null, '', location.pathname + '#/admin');
    hash = '#/admin';
  }
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  document.querySelectorAll('.pop, .modal-bg').forEach(x => { if (!recovering) x.remove(); });
  recovering = false;
  pageSize('landscape');
  try {
    switch (parts[0]) {
      case undefined: return viewNames();
      case 'pin': return viewPin(parts[1]);
      case 'home': return viewHome();
      case 'plan': return viewPlan();
      case 'umfrage': return viewForm(parts[1]);
      case 'konto': return viewKonto();
      case 'nachrichten': return viewChat();
      case 'druck': return viewPrint(parts[1], parts[2]);
      case 'app': return viewInstall();
      case 'admin': return staffRoute(parts.slice(1));
      default: location.hash = '#/';
    }
  } catch (e) {
    console.error(e);
    toast(errText(e), true);
  }
}

registerSW();
window.addEventListener('hashchange', route);
route();
