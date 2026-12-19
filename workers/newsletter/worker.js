// Worker newsletter di Krevn Studio.
// Iscrizione con doppio consenso, disiscrizione in un click, invio dalla casella Gmail dello studio via SMTP.
// I numeri vengono scritti dal workflow .github/workflows/newsletter.yml: lui mette in KV i numeri (issue:<id>)
// e la coda (q:<id>), il cron qui sotto li spedisce a gruppi rispettando il limite giornaliero di Gmail.
import { connect } from "cloudflare:sockets";
import { renderIssue, renderConfirm } from "./template.js";

const SITE = "https://krevn-studio.it";
const FROM = "studiokrevn@gmail.com";
const DAILY_CAP = 450; // Gmail gratuito: ~500 destinatari al giorno, teniamo margine
const BATCH = 40; // mail per giro di cron (ogni 10 minuti)
const enc = new TextEncoder(), dec = new TextDecoder();

// ---------- utilità ----------
const okOrigin = (o) => /^https:\/\/([a-z0-9-]+\.)?(krevn-studio\.it|krevn-studio\.pages\.dev)$/.test(o || "");
function cors(req) {
  const o = req.headers.get("origin");
  return okOrigin(o) ? { "access-control-allow-origin": o, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", vary: "origin" } : {};
}
const json = (req, o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", ...cors(req) } });
const token = () => [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, "0")).join("");
const today = () => new Date().toISOString().slice(0, 10);
const validEmail = (e) => typeof e === "string" && e.length <= 254 && /^[^\s@<>()",;:\\]+@[^\s@<>()",;:\\]+\.[a-z]{2,}$/i.test(e);

function b64(str) {
  const bytes = enc.encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const wrap76 = (s) => s.replace(/.{1,76}/g, "$&\r\n");
const encWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);

export function buildMime({ to, subject, html, text, unsubUrl, replyTo }) {
  const b = "kv" + token();
  const h = [
    `From: Krevn Studio <${FROM}>`,
    `To: <${to}>`,
    `Reply-To: ${replyTo || FROM}`,
    `Subject: ${encWord(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0",
  ];
  if (unsubUrl) {
    h.push(`List-Unsubscribe: <${unsubUrl}>, <mailto:${FROM}?subject=unsubscribe>`, "List-Unsubscribe-Post: List-Unsubscribe=One-Click", "List-Id: Krevn Studio <newsletter.krevn-studio.pages.dev>");
  }
  h.push(`Content-Type: multipart/alternative; boundary="${b}"`);
  const part = (type, body) => `--${b}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(body))}`;
  return `${h.join("\r\n")}\r\n\r\n${part("text/plain", text)}${part("text/html", html)}--${b}--\r\n`;
}

// ---------- SMTP minimo (TLS implicito, porta 465) ----------
export class Smtp {
  constructor(opts = {}) { this.connect = opts.connect || connect; this.host = opts.host || "smtp.gmail.com"; this.port = opts.port || 465; this.tls = opts.tls ?? "on"; }
  async open(user, pass) {
    this.sock = this.connect({ hostname: this.host, port: this.port }, { secureTransport: this.tls });
    this.w = this.sock.writable.getWriter();
    this.r = this.sock.readable.getReader();
    this.buf = ""; this.lines = [];
    await this.expect(220);
    await this.cmd("EHLO krevn-studio.it", 250);
    await this.cmd("AUTH PLAIN " + b64(`\0${user}\0${pass}`), 235);
  }
  async reply() {
    for (;;) {
      let i;
      while ((i = this.buf.indexOf("\r\n")) >= 0) {
        const line = this.buf.slice(0, i);
        this.buf = this.buf.slice(i + 2);
        this.lines.push(line);
        if (line[3] !== "-") { const text = this.lines.join(" | "); this.lines = []; return { code: +line.slice(0, 3), text }; }
      }
      const { value, done } = await this.r.read();
      if (done) throw new Error("smtp: connessione chiusa");
      this.buf += dec.decode(value, { stream: true });
    }
  }
  async expect(code) { const r = await this.reply(); if (r.code !== code) { const e = new Error("smtp: " + r.text); e.code = r.code; throw e; } return r; }
  async cmd(line, code) { await this.w.write(enc.encode(line + "\r\n")); return this.expect(code); }
  async send(to, data) {
    try {
      await this.cmd(`MAIL FROM:<${FROM}>`, 250);
      await this.cmd(`RCPT TO:<${to}>`, 250);
      await this.cmd("DATA", 354);
      await this.w.write(enc.encode(data.replace(/^\./gm, "..") + "\r\n.\r\n"));
      await this.expect(250);
    } catch (e) {
      // errore permanente sul destinatario (5xx): resetta e prosegui; il resto lo rilancia
      if (e.code >= 500 && e.code < 600) { await this.cmd("RSET", 250).catch(() => {}); return false; }
      throw e;
    }
    return true;
  }
  async close() { try { await this.w.write(enc.encode("QUIT\r\n")); } catch {} try { this.sock.close(); } catch {} }
}

// ---------- limite giornaliero ----------
async function quota(env) {
  const k = "d:" + today();
  const used = +((await env.NL.get(k)) || 0);
  return { left: Math.max(0, DAILY_CAP - used), add: (n) => env.NL.put(k, String(used + n), { expirationTtl: 172800 }), used };
}

async function sendOne(env, to, mail) {
  const s = new Smtp();
  await s.open(env.SMTP_USER || FROM, env.SMTP_PASS);
  try { return await s.send(to, buildMime({ to, ...mail })); } finally { await s.close(); }
}

// ---------- avviso Slack (webhook in entrata, facoltativo) ----------
function slack(env, ctx, text) {
  if (!env.SLACK_WEBHOOK) return;
  ctx.waitUntil(fetch(env.SLACK_WEBHOOK, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) }).catch((e) => console.log("slack", e.message)));
}

// ---------- ticket dal sito (arrivano via mail allo studio e su Slack) ----------
const TICKET_TYPES = { feedback: "Feedback", idea: "Idea", bug: "Bug" };
const TICKET_APPS = ["Aethel", "Bora", "Micro Viaggi del Tempo", "Pixel Routines", "Placeline", "Relics", "Rinnova"]; // le app disponibili: aggiornare quando ne esce una
async function ticket(req, env, ctx) {
  let b;
  try { b = await req.json(); } catch { return json(req, { ok: false, error: "bad_request" }, 400); }
  if (b.website) return json(req, { ok: true }); // honeypot
  const type = TICKET_TYPES[b.type], app = TICKET_APPS.includes(b.app) ? b.app : null;
  const msg = String(b.message || "").trim();
  const email = String(b.email || "").trim().toLowerCase();
  if (!type) return json(req, { ok: false, error: "type" }, 400);
  if (!app) return json(req, { ok: false, error: "app" }, 400);
  if (msg.length < 10 || msg.length > 2000) return json(req, { ok: false, error: "message" }, 400);
  if (email && !validEmail(email)) return json(req, { ok: false, error: "invalid_email" }, 400);

  const rk = "rt:" + (req.headers.get("cf-connecting-ip") || "x"), n = +((await env.NL.get(rk)) || 0);
  if (n >= 5) return json(req, { ok: false, error: "rate" }, 429);
  await env.NL.put(rk, String(n + 1), { expirationTtl: 3600 });

  const subject = `[Ticket] ${type} · ${app}`;
  const text = `${subject}\n\n${msg}\n\nRisposta a: ${email || "(nessuna email lasciata)"}\nLingua: ${b.lang === "it" ? "IT" : "EN"}`;
  const q = await quota(env);
  let sent = false;
  if (q.left > 0) {
    try { await sendOne(env, FROM, { subject, text, html: `<pre style="font:15px/1.5 system-ui,sans-serif;white-space:pre-wrap">${esc(text)}</pre>`, replyTo: email || undefined }); await q.add(1); sent = true; } catch (e) { console.log("ticket mail", e.message); }
  }
  slack(env, ctx, `[Ticket] ${{ feedback: "💬", idea: "💡", bug: "🐞" }[b.type]} *${type}* su *${app}*${email ? ` (${esc(email)})` : ""}\n>${esc(msg).replace(/\n/g, "\n>")}`);
  return sent || env.SLACK_WEBHOOK ? json(req, { ok: true }) : json(req, { ok: false, error: "send" }, 502);
}
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ---------- comando Slack /iscritti ----------
async function slackCommand(req, env, list) {
  const body = await req.text();
  const ts = req.headers.get("x-slack-request-timestamp") || "0";
  const sig = req.headers.get("x-slack-signature") || "";
  if (!env.SLACK_SIGNING_SECRET || Math.abs(Date.now() / 1000 - +ts) > 300) return new Response("forbidden", { status: 403 });
  const key = await crypto.subtle.importKey("raw", enc.encode(env.SLACK_SIGNING_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`v0:${ts}:${body}`)));
  const want = "v0=" + [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (want.length !== sig.length || !crypto.subtle.timingSafeEqual(enc.encode(want), enc.encode(sig))) return new Response("forbidden", { status: 403 });

  // /mailnewsletter mostra gli indirizzi: solo per gli utenti Slack in SLACK_ADMIN_IDS (ids separati da virgola)
  if (list && !(env.SLACK_ADMIN_IDS || "").split(",").includes(new URLSearchParams(body).get("user_id"))) {
    return new Response(JSON.stringify({ response_type: "ephemeral", text: "Non sei autorizzato a vedere gli iscritti." }), { headers: { "content-type": "application/json" } });
  }
  let n = 0, it = 0, cursor;
  const mails = [];
  do {
    const r = await env.NL.list({ prefix: "s:", cursor, limit: 1000 });
    for (const k of r.keys) { n++; if (k.metadata?.l === "it") it++; mails.push(`${k.name.slice(2)} (${(k.metadata?.l || "?").toUpperCase()})`); }
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  let text = `Iscritti alla newsletter: *${n}* (IT ${it} · EN ${n - it})`;
  if (list && n) {
    let body = "";
    for (const m of mails) { if (body.length + m.length > 2600) { body += `\n… e altri ${n - body.split("\n").length}`; break; } body += (body ? "\n" : "") + m; } // limite messaggio Slack ~3000 caratteri
    text += "\n```" + body + "```";
  }
  return new Response(JSON.stringify({ response_type: "ephemeral", text }), { headers: { "content-type": "application/json" } });
}

// ---------- endpoint ----------
async function subscribe(req, env) {
  let body;
  try { body = await req.json(); } catch { return json(req, { ok: false, error: "bad_request" }, 400); }
  if (body.website) return json(req, { ok: true }); // honeypot: i bot compilano il campo nascosto
  const email = String(body.email || "").trim().toLowerCase();
  const lang = body.lang === "it" ? "it" : "en";
  if (!validEmail(email)) return json(req, { ok: false, error: "invalid_email" }, 400);
  if (body.consent !== true) return json(req, { ok: false, error: "consent" }, 400);

  const ip = req.headers.get("cf-connecting-ip") || "x";
  const rk = "rl:" + ip, n = +((await env.NL.get(rk)) || 0);
  if (n >= 5) return json(req, { ok: false, error: "rate" }, 429);
  await env.NL.put(rk, String(n + 1), { expirationTtl: 3600 });

  if (await env.NL.get("s:" + email)) return json(req, { ok: true }); // già iscritto: stessa risposta, niente mail
  const q = await quota(env);
  if (q.left < 1) return json(req, { ok: false, error: "busy" }, 503);

  const t = token();
  await env.NL.put("p:" + t, JSON.stringify({ e: email, l: lang }), { expirationTtl: 172800 });
  const url = `${new URL(req.url).origin}/confirm?t=${t}`;
  try {
    await sendOne(env, email, renderConfirm(lang, url));
  } catch (e) {
    console.log("confirm mail", e.message);
    return json(req, { ok: false, error: "send" }, 502);
  }
  await q.add(1);
  return json(req, { ok: true });
}

async function confirm(u, env, ctx) {
  const t = u.searchParams.get("t") || "";
  const p = JSON.parse((await env.NL.get("p:" + t)) || "null");
  if (!p) return Response.redirect(`${SITE}/newsletter/?s=invalid`, 302);
  await env.NL.delete("p:" + t);
  const existing = await env.NL.getWithMetadata("s:" + p.e);
  if (!existing.value) {
    const ut = token();
    const meta = { l: p.l, u: ut };
    await env.NL.put("u:" + ut, p.e);
    await env.NL.put("s:" + p.e, JSON.stringify({ ...meta, at: new Date().toISOString() }), { metadata: meta });
    slack(env, ctx, `[Newsletter] 🟢 Nuovo iscritto: ${p.e} (${p.l.toUpperCase()})`);
  }
  return Response.redirect(`${SITE}/newsletter/?s=confirmed&l=${p.l}`, 302);
}

async function unsubscribe(req, u, env, ctx) {
  const t = u.searchParams.get("t") || "";
  if (req.method === "GET") return Response.redirect(`${SITE}/newsletter/?u=${encodeURIComponent(t)}`, 302); // i filtri antispam aprono i link: serve un click vero
  const email = await env.NL.get("u:" + t);
  if (email) {
    await Promise.all([env.NL.delete("u:" + t), env.NL.delete("s:" + email)]);
    slack(env, ctx, `[Newsletter] 🔴 Disiscritto: ${email}`);
  }
  return json(req, { ok: true, removed: !!email });
}

// ---------- invio dei numeri ----------
async function processQueue(env) {
  // la coda è fatta di chiavi q:<id> scritte dal workflow; si spedisce un numero alla volta, in ordine di id
  const queued = (await env.NL.list({ prefix: "q:", limit: 10 })).keys;
  if (!queued.length) return;
  const id = queued[0].name.slice(2);
  const issue = JSON.parse((await env.NL.get("issue:" + id)) || "null");
  const job = JSON.parse((await env.NL.get("job:" + id)) || "{}");
  const drop = () => env.NL.delete("q:" + id);
  if (!issue || job.done) return drop();

  const q = await quota(env);
  if (q.left < 1) return;
  const origin = env.ORIGIN;
  let targets, next = null;
  if (issue.test) {
    targets = [{ name: "s:" + FROM, metadata: { l: issue.it ? "it" : "en", u: "test" } }];
  } else {
    // pagina fissa di BATCH chiavi; "skip" ricorda chi della pagina ha già ricevuto la mail se il giro si è interrotto
    const list = await env.NL.list({ prefix: "s:", cursor: job.cursor || undefined, limit: BATCH });
    targets = list.keys;
    next = list.list_complete ? null : list.cursor;
  }

  const skip = new Set(job.skip || []);
  let sent = 0, failed = 0, complete = true, err = null;
  const todo = targets.filter((k) => !skip.has(k.name));
  if (todo.length) {
    const s = new Smtp();
    try {
      await s.open(env.SMTP_USER || FROM, env.SMTP_PASS);
      for (const k of todo) {
        if (sent + failed >= q.left) { complete = false; break; }
        const to = k.name.slice(2), m = k.metadata || {};
        const lang = m.l === "it" && issue.it ? "it" : issue.en ? "en" : "it";
        const unsubUrl = `${origin}/unsubscribe?t=${m.u}`;
        const mail = renderIssue(issue[lang], lang, unsubUrl);
        (await s.send(to, buildMime({ to, ...mail, unsubUrl }))) ? sent++ : failed++;
        skip.add(k.name);
      }
    } catch (e) {
      complete = false; err = e.message; // es. Gmail rallenta (4xx): si riprende al prossimo giro senza rimandare a chi l'ha già avuta
    } finally { await s.close(); }
  }
  await q.add(sent + failed);
  const now = new Date().toISOString();
  const upd = { ...job, sent: (job.sent || 0) + sent, failed: (job.failed || 0) + failed, updated: now, started: job.started || now };
  if (complete) Object.assign(upd, { cursor: next, skip: [], done: !next, error: null });
  else Object.assign(upd, { skip: [...skip], done: false, error: err });
  await env.NL.put("job:" + id, JSON.stringify(upd));
  if (upd.done) await drop();
}

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    try {
      if (u.pathname === "/subscribe" && req.method === "POST") return subscribe(req, env);
      if (u.pathname === "/ticket" && req.method === "POST") return ticket(req, env, ctx);
      if (u.pathname === "/confirm") return confirm(u, env, ctx);
      if (u.pathname === "/unsubscribe") return unsubscribe(req, u, env, ctx);
      if (u.pathname === "/slack/iscritti" && req.method === "POST") return slackCommand(req, env, false);
      if (u.pathname === "/slack/mailnewsletter" && req.method === "POST") return slackCommand(req, env, true);
      if (u.pathname === "/health") return json(req, { ok: true, smtp: !!env.SMTP_PASS });
      return Response.redirect(`${SITE}/#newsletter`, 302);
    } catch (e) {
      console.log(e.stack || e.message);
      return json(req, { ok: false, error: "server" }, 500);
    }
  },
  async scheduled(_ev, env, ctx) {
    ctx.waitUntil(processQueue(env).catch((e) => console.log("queue", e.stack || e.message)));
  },
};
