// 自作アプリの見回り（共通設定 app-settings の一部）
// 毎朝 7:00（JST, pg_cron）に、各アプリの GitHub Pages のページが開くかと、Supabase の関数が返事するかを確かめる。
// ふだんは無料の確認だけ（ページの読み込み・関数への OPTIONS）。AIは呼ばない。
// 共通設定の「AIも確かめる」（app_settings system/monitor_ai）がオンのときだけ、共通設定で選んでいる各モデルに
// ごく短い質問を1回ずつ送って答えるかを見る（文章のモデル。文字起こし・読み上げ・画像・埋め込みはモデルの有無だけで無料）。
// 結果は app_settings system/monitor_result。止まっているものがあれば Web Push で知らせる（表 am_push_subs、鍵は wl_secrets の VAPID）。
// action: run_part（part 0/1）・finish（cron の x-cron-key か、ログイン中の本人） / set_ai / vapid / subscribe / unsubscribe / test_push（ログイン中の本人）
import webpush from "npm:web-push@3.6.7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

// シークレットの名前は大文字・小文字や記号の違いがあっても読めるようにする（ほかの関数と同じ読み方）
const norm = (k: string) => k.toUpperCase().replace(/[^A-Z0-9]/g, "");
function env(name: string): string {
  for (const [k, v] of Object.entries(Deno.env.toObject())) if (norm(k) === norm(name)) return v.trim().replace(/^["']|["']$/g, "").trim();
  return "";
}
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });

async function allowedEmail(req: Request): Promise<string | null> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: ANON } });
  if (!r.ok) return null;
  const u = await r.json();
  const allowed = (Deno.env.get("ALLOWED_EMAIL") ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
  const e = String(u.email ?? "").toLowerCase();
  return e && allowed.includes(e) ? e : null;
}

// 見回る相手。app は共通設定の app 名（モデルの設定と結びつける）、repo は GitHub のリポジトリ名
// fns: 関数の名前。OPTIONS を送って返事を見る（どの関数も OPTIONS では何もせずに返すことを確認済み）
// fresh: OPTIONS でも本体が動く関数は呼ばず、最後に動いた時刻で見る
type Target = { app: string; repo: string; name: string; fns: string[]; fresh?: { label: string; app: string; key: string; field?: string; hours: number }[] };
const TARGETS: Target[] = [
  { app: "minutes", repo: "Minutes", name: "Minutes", fns: ["minutes"] },
  { app: "quick-note", repo: "Jotion", name: "Jotion", fns: ["quick-note"] },
  { app: "sake-wine-log", repo: "Brewdex", name: "Brewdex", fns: ["read-label", "research-drink"] },
  { app: "diary", repo: "Pastalk", name: "Pastalk", fns: ["diary", "diary-reminder"] },
  { app: "eikaiwa", repo: "Lingrow", name: "Lingrow", fns: ["eikaiwa"] },
  { app: "pdf-app", repo: "PDFolio", name: "PDFolio", fns: [] },
  { app: "workout-log", repo: "Gritlog", name: "Gritlog", fns: ["workout-rest-push"] },
  { app: "stock-trader", repo: "Bullsight", name: "Bullsight", fns: ["stock-trader", "stock-weekly", "stock-events", "stock-news", "stock-health"], fresh: [
    { label: "stock-news（持ち株ニュースの毎朝8時のまとめ）", app: "stock-trader", key: "news_run", field: "at", hours: 30 } ] },
  { app: "talk-coach", repo: "Sidekix", name: "Sidekix", fns: ["talk-coach"] },
  { app: "contract-check", repo: "Finelens", name: "Finelens", fns: ["contract-check"] },
  { app: "book-clip", repo: "Booklip", name: "Booklip", fns: ["book-clip"] },
  { app: "nomikai", repo: "Tipsee", name: "Tipsee", fns: ["nomikai"] },
  { app: "copipe", repo: "Clipchain", name: "Clipchain", fns: [] },
  { app: "study", repo: "Lerno", name: "Lerno", fns: ["study", "study-lesson", "study-push"] },
  { app: "okuru", repo: "Okuru", name: "Okuru", fns: ["okuru"] },
  { app: "suikou", repo: "Drafinal", name: "Drafinal", fns: ["suikou"] },
  { app: "menkai", repo: "MRoute", name: "MRoute", fns: ["menkai"] },
  { app: "house-builder", repo: "House-builder", name: "House builder", fns: ["house-builder", "house-builder-land", "house-builder-equip", "house-builder-board", "house-builder-layout", "house-builder-paint", "house-builder-estimate"] },
  { app: "yugen", repo: "Re-mind", name: "Re-mind", fns: ["yugen", "remind-quotes"] },
  { app: "stash", repo: "Mindcache", name: "Mindcache", fns: ["stash"] },
  { app: "payscope", repo: "Payscope", name: "Payscope", fns: ["payscope"] },
  { app: "money-flow", repo: "Homeflow", name: "Homeflow", fns: ["moneyflow"] },
  { app: "kampo-kurabe", repo: "Kampare", name: "Kampare", fns: ["kampo-kurabe"] },
  { app: "bunken", repo: "Pubsevier", name: "Pubsevier", fns: ["bunken"] },
  { app: "mindmap-voice", repo: "Speaktree", name: "Speaktree", fns: ["mindmap-voice"] },
  { app: "wakeup", repo: "Wakelap", name: "Wakelap", fns: ["wakeup"] },
  { app: "photo-toolbox", repo: "Lenskit", name: "Lenskit", fns: [] }, // 関数なし（端末の中だけで動く）
  { app: "app-settings", repo: "Orbix", name: "Orbix", fns: ["app-settings"], fresh: [
    { label: "update-fx（ドル円の毎朝の更新）", app: "global", key: "usd_jpy", hours: 30 },
    { label: "check-models（新しいモデルの週1回の確認）", app: "system", key: "model_check", field: "checked_at", hours: 8 * 24 + 6 } ] },
];

const withTimeout = async (url: string, init: RequestInit = {}, ms = 15000) => {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...init, signal: c.signal }); } finally { clearTimeout(t); }
};
const errText = (e: unknown) => (e as Error)?.name === "AbortError" ? "15秒たっても返事がありません" : `つながりません（${String((e as Error)?.message ?? e).slice(0, 80)}）`;

type Check = { what: string; state: "ok" | "ng" | "off" | "warn"; msg: string };

async function checkPage(t: Target): Promise<Check> {
  const url = `https://quruquruyuki.github.io/${t.repo}/`;
  try {
    const r = await withTimeout(url, { redirect: "follow" });
    const body = await r.text();
    if (r.ok && /<html|<!doctype/i.test(body)) return { what: "ページ", state: "ok", msg: "開きます" };
    if (r.status !== 404) return { what: "ページ", state: "ng", msg: `開きません（${r.status}）` };
  } catch (e) { return { what: "ページ", state: "ng", msg: errText(e) }; }
  // 404 のとき：まだ公開していない（private・Pagesなし・リポジトリなし）なら「未公開」
  try {
    const g = await withTimeout(`https://api.github.com/repos/quruquruyuki/${t.repo}`, { headers: { "User-Agent": "app-monitor", Accept: "application/vnd.github+json" } });
    if (g.status === 404) return { what: "ページ", state: "off", msg: "未公開（リポジトリが非公開か、まだない）" };
    if (g.ok) {
      const d = await g.json();
      if (d.private) return { what: "ページ", state: "off", msg: "未公開（リポジトリが非公開）" };
      if (!d.has_pages) return { what: "ページ", state: "off", msg: "未公開（GitHub Pages が未設定）" };
      return { what: "ページ", state: "ng", msg: "開きません（404。Pages は設定済み）" };
    }
    return { what: "ページ", state: "warn", msg: `開きません（404）。公開状態は確かめられませんでした（GitHub ${g.status}）` };
  } catch (e) { return { what: "ページ", state: "warn", msg: `開きません（404）。公開状態は確かめられませんでした` }; }
}

async function checkFn(fn: string): Promise<Check> {
  try {
    const r = await withTimeout(`${SB_URL}/functions/v1/${fn}`, { method: "OPTIONS", headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
    await r.body?.cancel();
    if (r.status === 404) return { what: `関数 ${fn}`, state: "ng", msg: "見つかりません（404）" };
    if (r.status >= 500) return { what: `関数 ${fn}`, state: "ng", msg: `エラー（${r.status}）。起動に失敗している可能性があります` };
    return { what: `関数 ${fn}`, state: "ok", msg: `返事あり（${r.status}）` };
  } catch (e) { return { what: `関数 ${fn}`, state: "ng", msg: errText(e) }; }
}

function checkFresh(f: NonNullable<Target["fresh"]>[number], settings: any[]): Check {
  const s = settings.find((x) => x.app === f.app && x.key === f.key);
  const at = f.field ? s?.value?.[f.field] : s?.updated_at;
  if (!at) return { what: f.label, state: "ng", msg: "動いた記録がありません" };
  const h = (Date.now() - new Date(at).getTime()) / 3600000;
  return h <= f.hours
    ? { what: f.label, state: "ok", msg: `${Math.round(h)}時間前に動いています` }
    : { what: f.label, state: "ng", msg: `最後に動いたのは${Math.round(h)}時間前です` };
}

// ── AI（オンのときだけ）。同じモデルは1回だけ確かめる ──
const kind = (m: string) => /tts/.test(m) ? "tts" : /transcribe|whisper/.test(m) ? "audio" : /live|realtime/.test(m) ? "live" : /embed/.test(m) ? "embed" : /image/.test(m) ? "image" : "text";
async function checkModel(model: string): Promise<{ ok: boolean; msg: string; paid: boolean }> {
  const k = kind(model);
  try {
    if (model.startsWith("claude-")) {
      const key = env("ANTHROPIC_API_KEY");
      if (!key) return { ok: false, msg: "ANTHROPIC_API_KEY がありません", paid: false };
      const r = await withTimeout("https://api.anthropic.com/v1/messages", { method: "POST",
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model, max_tokens: 1, messages: [{ role: "user", content: "ok" }] }) }, 30000);
      const d = await r.json().catch(() => ({}));
      return r.ok ? { ok: true, msg: "答えました", paid: true } : { ok: false, msg: `答えません（${r.status} ${String(d?.error?.message ?? "").slice(0, 80)}）`, paid: true };
    }
    if (model.startsWith("gemini-")) {
      const key = env("GEMINI_API_KEY");
      if (!key) return { ok: false, msg: "GEMINI_API_KEY がありません", paid: false };
      const base = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`;
      if (k !== "text") {
        const r = await withTimeout(`${base}?key=${key}`);
        await r.body?.cancel();
        return r.ok ? { ok: true, msg: "モデルあり（無料の確認）", paid: false } : { ok: false, msg: `モデルが見つかりません（${r.status}）`, paid: false };
      }
      const r = await withTimeout(`${base}:generateContent?key=${key}`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: "ok" }] }], generationConfig: { maxOutputTokens: 8 } }) }, 30000);
      const d = await r.json().catch(() => ({}));
      return r.ok ? { ok: true, msg: "答えました", paid: true } : { ok: false, msg: `答えません（${r.status} ${String(d?.error?.message ?? "").slice(0, 80)}）`, paid: true };
    }
    const key = env("OPENAI_API_KEY");
    if (!key) return { ok: false, msg: "OPENAI_API_KEY がありません", paid: false };
    if (k !== "text") {
      const r = await withTimeout(`https://api.openai.com/v1/models/${encodeURIComponent(model)}`, { headers: { Authorization: `Bearer ${key}` } });
      await r.body?.cancel();
      return r.ok ? { ok: true, msg: "モデルあり（無料の確認）", paid: false } : { ok: false, msg: `モデルが見つかりません（${r.status}）`, paid: false };
    }
    const r = await withTimeout("https://api.openai.com/v1/responses", { method: "POST",
      headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model, input: "ok", max_output_tokens: 16 }) }, 30000);
    const d = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, msg: "答えました", paid: true } : { ok: false, msg: `答えません（${r.status} ${String(d?.error?.message ?? "").slice(0, 80)}）`, paid: true };
  } catch (e) { return { ok: false, msg: errText(e), paid: true }; }
}

async function getSettings() {
  const r = await rest("app_settings?select=app,key,value,updated_at");
  return r.ok ? await r.json() : [];
}
async function setSetting(app: string, key: string, value: unknown, note: string) {
  const q = `app_settings?app=eq.${encodeURIComponent(app)}&key=eq.${encodeURIComponent(key)}`;
  const r = await rest(q, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ value, updated_at: new Date().toISOString() }) });
  const rows = r.ok ? await r.json() : [];
  if (!rows.length) await rest("app_settings", { method: "POST", body: JSON.stringify({ app, key, value, note }) });
}

// Supabase は1回の呼び出しの中から別の関数を呼べる回数に上限があるので、関数の確認は2つに分けて別々の呼び出しで行う
// （cron は part 0 と 1 を同時に呼び、数分後に finish で合わせる。画面の「今すぐ見回る」も同じ順）
const PARTS = 2;
const partOf = (i: number) => {
  // 関数の数がだいたい半分ずつになるように分ける
  const total = TARGETS.reduce((n, t) => n + t.fns.length, 0);
  let acc = 0;
  for (let k = 0; k <= i; k++) acc += TARGETS[k].fns.length;
  return acc - TARGETS[i].fns.length < total / PARTS ? 0 : 1;
};

async function runPart(part: number) {
  const list = TARGETS.filter((_, i) => partOf(i) === part);
  const apps = await Promise.all(list.map(async (t) => {
    const checks: Check[] = [await checkPage(t)];
    // 未公開のアプリでも関数は確かめる（関数が動いていれば公開したときにすぐ使える）
    checks.push(...await Promise.all(t.fns.map(checkFn)));
    return { app: t.app, checks };
  }));
  await rest("am_parts?on_conflict=part", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ part, apps, checked_at: new Date().toISOString() }) });
  return apps.length;
}

async function finish(useAi: boolean) {
  const settings = await getSettings();
  const pr = await rest("am_parts?select=part,apps,checked_at");
  const parts: any[] = pr.ok ? await pr.json() : [];
  const fresh = new Map<string, Check[]>();
  for (const p of parts) {
    if (Date.now() - new Date(p.checked_at).getTime() > 15 * 60000) continue; // 古い結果は使わない
    for (const a of p.apps) fresh.set(a.app, a.checks);
  }
  // 定期実行（pg_cron）の失敗：直近26時間
  const since = new Date(Date.now() - 26 * 3600000).toISOString();
  const cr = await rest("rpc/am_cron_failures", { method: "POST", body: JSON.stringify({ since }) });
  const cronFails: any[] = cr.ok ? await cr.json() : [];

  const models = new Map<string, { ok: boolean; msg: string; paid: boolean }>();
  if (useAi) {
    const list = [...new Set(settings.filter((s: any) => !["global", "system"].includes(s.app) && s.key !== "tts_voice" && typeof s.value === "string").map((s: any) => s.value as string))];
    await Promise.all(list.map(async (m) => models.set(m, await checkModel(m))));
  }

  const apps = TARGETS.map((t) => {
    const checks: Check[] = fresh.get(t.app) ?? [{ what: "見回り", state: "warn", msg: "このアプリの確認が終わっていません（もう一度見回ってください）" }];
    for (const f of t.fresh ?? []) checks.push(checkFresh(f, settings));
    for (const c of cronFails) {
      if (t.fns.some((fn) => String(c.command).includes(`/functions/v1/${fn}'`)) && !checks.some((x) => x.what === `定期実行 ${c.jobname}`)) {
        checks.push({ what: `定期実行 ${c.jobname}`, state: "ng", msg: `失敗（${String(c.return_message ?? "").slice(0, 80)}）` });
      }
    }
    if (useAi) {
      for (const s of settings.filter((s: any) => s.app === t.app && s.key !== "tts_voice" && typeof s.value === "string")) {
        const m = models.get(s.value);
        if (m) checks.push({ what: `AI ${s.key}（${s.value}）`, state: m.ok ? "ok" : "ng", msg: m.msg });
      }
    }
    const page = checks.find((c) => c.what === "ページ");
    const state = checks.some((c) => c.state === "ng") ? "ng" : checks.some((c) => c.state === "warn") ? "warn" : page?.state === "off" ? "off" : "ok";
    return { app: t.app, repo: t.repo, name: t.name, url: `https://quruquruyuki.github.io/${t.repo}/`, state, checks };
  });
  const count = (s: string) => apps.filter((a) => a.state === s).length;
  const result = {
    checked_at: new Date().toISOString(), ai: useAi, paidCalls: [...models.values()].filter((m) => m.paid).length,
    summary: { ok: count("ok"), ng: count("ng"), warn: count("warn"), off: count("off") }, apps,
  };
  await setSetting("system", "monitor_result", result, "自作アプリの見回りの結果（app-monitor が毎朝更新）");
  return result;
}
const aiOn = (settings: any[]) => settings.find((s: any) => s.app === "system" && s.key === "monitor_ai")?.value === true;

let vapidReady = false;
async function vapid() {
  const r = await rest("wl_secrets?select=name,value&name=in.(vapid_public,vapid_private)");
  const rows: any[] = r.ok ? await r.json() : [];
  const pub = rows.find((x) => x.name === "vapid_public")?.value, priv = rows.find((x) => x.name === "vapid_private")?.value;
  if (!pub || !priv) throw new Error("通知の鍵（VAPID）が見つかりません");
  if (!vapidReady) { webpush.setVapidDetails("https://quruquruyuki.github.io/Orbix/", pub, priv); vapidReady = true; }
  return pub as string;
}
async function push(title: string, body: string) {
  await vapid();
  const r = await rest("am_push_subs?select=endpoint,p256dh,auth");
  const subs: any[] = r.ok ? await r.json() : [];
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title, body, tag: "app-monitor", url: "https://quruquruyuki.github.io/Orbix/#monitor" }), { TTL: 6 * 3600 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await rest(`am_push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: "DELETE" });
      else console.error("push failed", code, String(e));
    }
  }
  return { subs: subs.length, sent };
}
function problemText(result: any) {
  const ng = result.apps.filter((a: any) => a.state === "ng");
  return ng.map((a: any) => `${a.name}（${a.checks.filter((c: any) => c.state === "ng").map((c: any) => c.what).join("・")}）`).join("、");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POSTのみ対応" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const cronKey = req.headers.get("x-cron-key");
    if (cronKey) {
      const r = await rest("am_config?select=value&key=eq.cron_key");
      const rows: any[] = r.ok ? await r.json() : [];
      if (!rows[0]?.value || rows[0].value !== cronKey) return json({ error: "forbidden" }, 403);
      if (typeof body.part === "number") return json({ ok: true, part: body.part, apps: await runPart(body.part) });
      const result = await finish(aiOn(await getSettings()));
      let pushed = null;
      if (result.summary.ng) pushed = await push(`見回り：${result.summary.ng}件のアプリで止まっている所があります`, problemText(result));
      return json({ ok: true, summary: result.summary, pushed });
    }

    const email = await allowedEmail(req);
    if (!email) return json({ error: "ログインし直してください" }, 401);

    if (body.action === "run_part") return json({ part: body.part, apps: await runPart(Number(body.part) === 1 ? 1 : 0) });
    if (body.action === "finish") return json({ result: await finish(aiOn(await getSettings())) });
    if (body.action === "set_ai") {
      await setSetting("system", "monitor_ai", body.on === true, "見回りでAIも実際に答えるか確かめるか（app-monitor。オンだと少し料金がかかる）");
      return json({ on: body.on === true });
    }
    if (body.action === "vapid") return json({ key: await vapid() });
    if (body.action === "subscribe") {
      const s = body.sub;
      if (!s?.endpoint || !s?.keys?.p256dh || !s?.keys?.auth) return json({ error: "通知の登録情報が正しくありません" }, 400);
      const r = await rest("am_push_subs?on_conflict=endpoint", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify({ endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, email }) });
      if (!r.ok) throw new Error(`通知を登録できませんでした (${r.status})`);
      return json({ ok: true });
    }
    if (body.action === "unsubscribe") {
      if (body.endpoint) await rest(`am_push_subs?endpoint=eq.${encodeURIComponent(body.endpoint)}`, { method: "DELETE" });
      return json({ ok: true });
    }
    if (body.action === "test_push") return json(await push("見回りのテスト通知", "止まっているアプリがあると、毎朝7時ごろにこう届きます"));
    return json({ error: "不明な処理" }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
