// DeFit push reminders. Called every 5 min by pg_cron (no auth needed: it only sends what is due),
// and by the app with {test:true} + the user's access token to send a test push to that user.
// Secrets: VAPID_PRIVATE_KEY (Edge Function secrets). SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are built in.
// Deploy with "Verify JWT" OFF.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const VAPID_PUBLIC = "BCnSOA9kGmAnR-ik10V6AddAN47Vt25yR2_5IBeP8U64YM8qGfi1tB6KrBfB_ERBdbL8baGgbjdsWLIwo2n1ptY";
const WINDOW = 9; // minutes after a slot during which it may still be sent
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

let vapidReady = false;
function initVapid() {
  if (vapidReady) return true;
  const priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!priv) { console.error("VAPID_PRIVATE_KEY secret is missing"); return false; }
  webpush.setVapidDetails("https://defit-beta.vercel.app", VAPID_PUBLIC, priv);
  return (vapidReady = true);
}
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

function local(tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday) + 1;
  return { date: `${p.year}-${p.month}-${p.day}`, dow, min: Number(p.hour) * 60 + Number(p.minute) };
}

async function sendTo(userId: string, payload: Record<string, unknown>) {
  const { data: subs } = await sb.from("defit_push_subs").select("endpoint,p256dh,auth").eq("user_id", userId);
  let ok = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 900, urgency: "high" });
      ok++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await sb.from("defit_push_subs").delete().eq("user_id", userId).eq("endpoint", s.endpoint);
      else console.error("push failed", code, (e as Error).message);
    }
  }
  return ok;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!initVapid()) return json({ error: "VAPID_PRIVATE_KEY secret is missing" }, 500);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* cron sends {} */ }

  if (body.test) {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data } = await sb.auth.getUser(token);
    if (!data?.user) return json({ error: "unauthorized" }, 401);
    const sent = await sendTo(data.user.id, { title: "✅ Сповіщення працюють", body: "Так виглядатимуть нагадування про воду й перерви", tag: "defit-test" });
    return json({ sent });
  }

  const { data: rows, error } = await sb.from("defit_reminders").select("*").eq("enabled", true);
  if (error) return json({ error: error.message }, 500);
  let sent = 0;
  for (const r of rows ?? []) {
    const t = local(r.tz || "Europe/Warsaw");
    if (!(r.days ?? []).includes(t.dow) || t.min < r.start_min || t.min > r.end_min) continue;
    const slot = r.start_min + Math.floor((t.min - r.start_min) / r.every_min) * r.every_min;
    const key = `${t.date}:${slot}`;
    if (t.min - slot > WINDOW || r.last_slot === key) continue;
    await sb.from("defit_reminders").update({ last_slot: key }).eq("user_id", r.user_id).eq("id", r.id);
    sent += await sendTo(r.user_id, { title: r.title, body: r.body, tag: "defit-" + r.id });
  }
  return json({ checked: rows?.length ?? 0, sent });
});
