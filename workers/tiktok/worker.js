// Worker TikTok di Krevn Studio: login OAuth una tantum, poi pubblicazione video via GET (gli agenti usano solo WebFetch).
const API = "https://open.tiktokapis.com/v2";
// la pagina Krevn Publisher sul sito chiama il worker dal browser
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "access-control-allow-origin": "https://krevn-studio.pages.dev" } });

async function saveTokens(env, t) {
  const now = Date.now();
  await env.TT.put("tokens", JSON.stringify({
    access: t.access_token, refresh: t.refresh_token, open_id: t.open_id,
    accessExp: now + t.expires_in * 1000, refreshExp: now + t.refresh_expires_in * 1000,
  }));
}

async function tokenCall(env, body) {
  const r = await fetch(`${API}/oauth/token/`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: env.CLIENT_KEY, client_secret: env.CLIENT_SECRET, ...body }),
  });
  const t = await r.json();
  if (!t.access_token) throw new Error("token: " + JSON.stringify(t));
  await saveTokens(env, t);
  return t.access_token;
}

async function access(env) {
  const s = JSON.parse((await env.TT.get("tokens")) || "null");
  if (!s) throw new Error("login mancante: apri /login");
  if (Date.now() < s.accessExp - 5 * 60e3) return s.access;
  if (Date.now() > s.refreshExp) throw new Error("refresh scaduto: rifai /login");
  return tokenCall(env, { grant_type: "refresh_token", refresh_token: s.refresh });
}

async function tt(env, path, body) {
  const r = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${await access(env)}`, "content-type": "application/json; charset=UTF-8" },
    body: JSON.stringify(body || {}),
  });
  return r.json();
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url), q = u.searchParams;
    const redirect = `${u.origin}/callback`;
    try {
      if (u.pathname === "/callback") {
        const state = await env.TT.get("state");
        if (!state || q.get("state") !== state) return new Response("Stato non valido", { status: 400 });
        await env.TT.delete("state");
        await tokenCall(env, { grant_type: "authorization_code", code: q.get("code"), redirect_uri: redirect });
        return Response.redirect("https://krevn-studio.pages.dev/publisher/?connected=1", 302);
      }
      if (q.get("token") !== env.TOKEN) return json({ error: "unauthorized" }, 401);

      if (u.pathname === "/login") {
        const state = crypto.randomUUID();
        await env.TT.put("state", state, { expirationTtl: 600 });
        const a = new URL("https://www.tiktok.com/v2/auth/authorize/");
        a.search = new URLSearchParams({ client_key: env.CLIENT_KEY, scope: "user.info.basic,video.publish", response_type: "code", redirect_uri: redirect, state, disable_auto_auth: "1" });
        return Response.redirect(a.toString(), 302);
      }
      if (u.pathname === "/tt/creator") return json(await tt(env, "/post/publish/creator_info/query/"));

      // /tt/publish?token=&video=<id Drive mp4>&cap=<id Drive .txt con la didascalia>
      // (vecchia forma &url=&caption= ancora valida; quella nuova tiene l'URL corto per WebFetch)
      if (u.pathname === "/tt/publish") {
        const drive = (id) => {
          if (!/^[\w-]{10,100}$/.test(id)) throw new Error("id Drive non valido");
          return `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
        };
        let caption = q.get("caption") || "";
        if (q.get("cap")) {
          const c = await fetch(drive(q.get("cap")));
          if (!c.ok) return json({ error: `download didascalia ${c.status}` });
          caption = (await c.text()).trim();
        }
        const info = await tt(env, "/post/publish/creator_info/query/");
        const levels = info.data?.privacy_level_options || [];
        // app non ancora revisionata da TikTok: solo SELF_ONLY è accettato
        const privacy = levels.includes("PUBLIC_TO_EVERYONE") && env.PUBLIC === "1" ? "PUBLIC_TO_EVERYONE" : "SELF_ONLY";
        const vid = await fetch(q.get("video") ? drive(q.get("video")) : q.get("url"));
        if (!vid.ok) return json({ error: `download video ${vid.status}` });
        const type = vid.headers.get("content-type") || "";
        if (type.startsWith("text/")) return json({ error: `download video: risposta ${type}, non un video` });
        const buf = await vid.arrayBuffer(), size = buf.byteLength;
        const init = await tt(env, "/post/publish/video/init/", {
          post_info: { title: caption.slice(0, 2200), privacy_level: privacy, disable_comment: false, disable_duet: false, disable_stitch: false },
          source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: size, total_chunk_count: 1 },
        });
        if (!init.data?.upload_url) return json({ error: "init", detail: init });
        const put = await fetch(init.data.upload_url, {
          method: "PUT",
          headers: { "content-type": "video/mp4", "content-length": String(size), "content-range": `bytes 0-${size - 1}/${size}` },
          body: buf,
        });
        if (!put.ok) return json({ error: `upload ${put.status}`, detail: await put.text() });
        return json({ publish_id: init.data.publish_id, privacy });
      }
      if (u.pathname === "/tt/status") return json(await tt(env, "/post/publish/status/fetch/", { publish_id: q.get("publish_id") }));
      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: String(e.message || e) });
    }
  },
};
