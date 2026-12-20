// Edge Function «push»: verschickt Web-Push-Benachrichtigungen an Handys und Computer.
// GET  → gibt den öffentlichen Schlüssel zurück (erzeugt die Schlüssel beim ersten Aufruf)
// POST → wird von der Datenbank aufgerufen (Kopfzeile x-push-secret), Inhalt:
//        { to: '<fahrer-id>' | 'drivers' | 'staff', title, body, url, tag }
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const SITE = "https://mzd-binningen.github.io/mahlzeitendienst/";
const CONTACT = "mailto:mzdplus@spitex-abs.ch";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "content-type": "application/json" } });

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

async function config() {
  let { data, error } = await sb.from("push_config").select("*").eq("id", 1).single();
  if (error) throw error;
  if (!data.public_key) {
    const keys = webpush.generateVAPIDKeys();
    await sb.from("push_config").update({ public_key: keys.publicKey, private_key: keys.privateKey })
      .eq("id", 1).is("public_key", null);
    ({ data, error } = await sb.from("push_config").select("*").eq("id", 1).single());
    if (error) throw error;
  }
  return data as { secret: string; public_key: string; private_key: string };
}

// Zeitkonstante Prüfung des Geheimnisses
function same(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const cfg = await config();
    if (req.method === "GET") return json({ publicKey: cfg.public_key });
    if (req.method !== "POST") return json({ error: "Methode nicht erlaubt" }, 405);
    if (!same(req.headers.get("x-push-secret") ?? "", cfg.secret)) return json({ error: "Kein Zugriff" }, 403);

    const p = await req.json();
    let q = sb.from("push_subscriptions").select("id, endpoint, p256dh, auth");
    if (p.to === "staff") q = q.not("user_id", "is", null);
    else if (p.to === "drivers") q = q.not("driver_id", "is", null);
    else q = q.eq("driver_id", String(p.to));
    const { data: subs, error } = await q;
    if (error) throw error;

    webpush.setVapidDetails(CONTACT, cfg.public_key, cfg.private_key);
    const payload = JSON.stringify({
      title: String(p.title ?? "Mahlzeitendienst").slice(0, 80),
      body: String(p.body ?? "").slice(0, 200),
      url: SITE + String(p.url ?? ""),
      tag: p.tag ?? undefined,
    });
    let sent = 0;
    const gone: number[] = [];
    await Promise.all((subs ?? []).map(async (s) => {
      try {
        // Verschlüsselung und Signatur macht web-push, verschickt wird mit fetch
        const d = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
          { TTL: 60 * 60 * 24, urgency: "normal" });
        const r = await fetch(d.endpoint, { method: d.method, headers: d.headers as Record<string, string>, body: d.body });
        if (r.ok) sent++;
        else if (r.status === 404 || r.status === 410) gone.push(s.id);   // Abo existiert nicht mehr
        else console.error("Push fehlgeschlagen", r.status, await r.text());
      } catch (e) {
        console.error("Push fehlgeschlagen", (e as Error).message);
      }
    }));
    if (gone.length) await sb.from("push_subscriptions").delete().in("id", gone);
    return json({ sent, removed: gone.length, total: subs?.length ?? 0 });
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});
