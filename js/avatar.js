// Profilbilder: laden (einmal pro Sitzung), anzeigen, auswählen und verkleinern.
import { h, initials } from './ui.js';

let cache = null, cacheAt = 0, pending = null;

/** Lädt alle Profilbilder ({driverId: dataUrl}). fetcher = () => Promise<object> */
export async function loadAvatars(fetcher, force = false) {
  if (!force && cache && Date.now() - cacheAt < 5 * 60 * 1000) return cache;
  if (!force && pending) return pending;
  pending = fetcher().then(m => { cache = m || {}; cacheAt = Date.now(); pending = null; return cache; })
    .catch(() => { pending = null; return cache || {}; });
  return pending;
}
export function avatarsNow() { return cache || {}; }
export function setOwnAvatar(id, url) {
  cache = { ...(cache || {}) };
  if (url) cache[id] = url; else delete cache[id];
}

/** Rundes Bild oder, ohne Bild, die Anfangsbuchstaben */
export function avatar(id, name, cls = 'avatar', style) {
  const url = (cache || {})[id];
  return url
    ? h('span', { class: cls + ' has-img', style }, h('img', { src: url, alt: '' }))
    : h('span', { class: cls, style }, initials(name || '?'));
}

/** Öffnet die Fotoauswahl und gibt ein quadratisches JPEG (256 px) als data-URL zurück, oder null */
export function pickImage() {
  return new Promise((resolve, reject) => {
    const inp = h('input', { type: 'file', accept: 'image/*', style: { position: 'fixed', left: '-1000px' } });
    document.body.append(inp);
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      inp.remove();
      if (!f) return resolve(null);
      if (!/^image\//.test(f.type || 'image/')) return reject(new Error('Bitte ein Foto wählen.'));
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => {
        try {
          const S = 256, side = Math.min(img.naturalWidth, img.naturalHeight);
          const c = document.createElement('canvas'); c.width = c.height = S;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, S, S);
          ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, S, S);
          let q = 0.86, out = c.toDataURL('image/jpeg', q);
          while (out.length > 85000 && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
          URL.revokeObjectURL(url);
          resolve(out);
        } catch (e) { reject(new Error('Dieses Bild kann nicht verarbeitet werden.')); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Dieses Bild kann nicht geöffnet werden. Bitte ein anderes Foto wählen.')); };
      img.src = url;
    }, { once: true });
    inp.click();
  });
}
