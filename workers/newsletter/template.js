// Impaginazione delle mail della newsletter (HTML a tabelle con stili in linea, più versione testo).
const SITE = "https://krevn-studio.pages.dev";
const C = { night: "#061713", paper: "#F4ECD8", card: "#FBF6EA", ink: "#10281D", ink2: "#4B5E4C", leaf: "#4F6B47", cream: "#EFE2C4", line: "#D9CFB6" };
const SERIF = "'Newsreader',Georgia,'Times New Roman',serif";
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// testo semplice: righe vuote = paragrafi, **grassetto**
const paras = (s, style) => String(s ?? "").split(/\n{2,}/).filter(Boolean)
  .map((p) => `<p style="margin:0 0 14px;${style}">${esc(p).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>")}</p>`).join("");
const plain = (s) => String(s ?? "").replace(/\*\*(.+?)\*\*/g, "$1");
const safeUrl = (u) => (/^https:\/\//.test(u || "") ? u : SITE);

const L = {
  it: {
    why: "Ricevi questa mail perché ti sei iscritto alla newsletter di Krevn Studio su krevn-studio.pages.dev.",
    unsub: "Disiscriviti", site: "Il sito", contact: "Scrivici",
    confirmSubject: "Conferma l'iscrizione alla newsletter di Krevn Studio",
    confirmPre: "Un click e sei dentro.",
    confirmTitle: "Ci sei quasi",
    confirmBody: "Hai chiesto di ricevere la newsletter di Krevn Studio: lanci di nuove app e aggiornamenti importanti, niente di più.\n\nPer confermare tocca il pulsante qui sotto. Se non sei stato tu, ignora questa mail: senza conferma non ti scriveremo.",
    confirmCta: "Confermo l'iscrizione",
    confirmWhy: "Hai ricevuto questa mail perché qualcuno ha inserito questo indirizzo nel modulo su krevn-studio.pages.dev. Il link scade tra 48 ore. Dopo la conferma, rispondi a questa mail con un \"ok\": aiuta a non finire in spam.",
  },
  en: {
    why: "You're receiving this because you subscribed to the Krevn Studio newsletter on krevn-studio.pages.dev.",
    unsub: "Unsubscribe", site: "Website", contact: "Write to us",
    confirmSubject: "Confirm your Krevn Studio newsletter subscription",
    confirmPre: "One click and you're in.",
    confirmTitle: "Almost there",
    confirmBody: "You asked to receive the Krevn Studio newsletter: new app launches and major updates, nothing more.\n\nTap the button below to confirm. If this wasn't you, ignore this email: without confirmation we won't write to you.",
    confirmCta: "Confirm subscription",
    confirmWhy: "You got this email because someone entered this address in the form on krevn-studio.pages.dev. The link expires in 48 hours. After confirming, reply to this email with an \"ok\": it helps keep us out of spam.",
  },
};

function button(url, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:${C.ink};" bgcolor="${C.ink}">
<a href="${esc(url)}" style="display:inline-block;padding:12px 22px;font-family:${SANS};font-size:14px;font-weight:600;color:${C.cream};text-decoration:none;">${esc(label)}&nbsp;&rarr;</a></td></tr></table>`;
}

function layout({ lang, title, preheader, content, footer }) {
  return `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${C.paper};" bgcolor="${C.paper}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.paper};">${esc(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.paper};" bgcolor="${C.paper}"><tr><td align="center" style="padding:0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
<tr><td style="background:${C.night};padding:22px 32px;" bgcolor="${C.night}">
<a href="${SITE}" style="text-decoration:none;color:${C.cream};font-family:${SERIF};font-size:20px;font-weight:500;"><img src="${SITE}/favicon.png" width="26" height="26" alt="" style="vertical-align:-6px;border:0;margin-right:8px;">Krevn Studio</a>
</td></tr>
<tr><td style="padding:40px 32px 8px;font-family:${SERIF};color:${C.ink};">${content}</td></tr>
<tr><td style="padding:8px 32px 40px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:2px solid ${C.ink};padding-top:18px;font-family:${SANS};font-size:12px;line-height:1.55;color:${C.ink2};">${footer}</td></tr></table>
</td></tr>
</table></td></tr></table></body></html>`;
}

function footerHtml(lang, unsubUrl, why) {
  const t = L[lang];
  const links = [`<a href="${SITE}" style="color:${C.ink};">${t.site}</a>`, `<a href="mailto:studiokrevn@gmail.com" style="color:${C.ink};">${t.contact}</a>`];
  if (unsubUrl) links.push(`<a href="${esc(unsubUrl)}" style="color:${C.ink};">${t.unsub}</a>`);
  return `${esc(why)}<br><br>${links.join(" &nbsp;·&nbsp; ")}<br><br>Krevn Studio · Italia · studiokrevn@gmail.com`;
}

function itemHtml(it) {
  const icon = it.icon ? `<td width="64" valign="top" style="padding:0 16px 0 0;"><img src="${SITE}/icons/${encodeURIComponent(it.icon)}.png" width="56" height="56" alt="" style="display:block;border:0;border-radius:12px;"></td>` : "";
  const tag = it.tag ? `<div style="font-family:${SANS};font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:${C.leaf};margin:0 0 4px;">${esc(it.tag)}</div>` : "";
  const cta = it.link ? `<p style="margin:4px 0 0;font-family:${SANS};font-size:14px;"><a href="${esc(safeUrl(it.link))}" style="color:${C.ink};font-weight:600;">${esc(it.cta || "→")}</a></p>` : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${C.line};"><tr><td style="padding:22px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${icon}<td valign="top">${tag}
<div style="font-family:${SERIF};font-size:21px;line-height:1.25;font-weight:500;color:${C.ink};margin:0 0 8px;">${esc(it.title)}</div>
${paras(it.body, `font-size:16px;line-height:1.55;color:${C.ink2};`)}${cta}</td></tr></table></td></tr></table>`;
}

export function renderIssue(d, lang, unsubUrl) {
  const t = L[lang] || L.en;
  const content = `<h1 style="margin:0 0 18px;font-family:${SERIF};font-size:30px;line-height:1.15;font-weight:500;color:${C.ink};">${esc(d.title || d.subject)}</h1>
${paras(d.intro, `font-size:18px;line-height:1.55;color:${C.ink};`)}
<div style="height:10px;line-height:10px;">&nbsp;</div>
${(d.items || []).map(itemHtml).join("")}
${d.outro ? `<div style="border-top:1px solid ${C.line};padding-top:22px;">${paras(d.outro, `font-size:16px;line-height:1.55;color:${C.ink2};`)}</div>` : ""}
${d.signature ? `<p style="margin:6px 0 22px;font-size:16px;font-style:italic;color:${C.ink};">${esc(d.signature)}</p>` : ""}`;
  const html = layout({ lang, title: d.subject, preheader: d.preheader || "", content, footer: footerHtml(lang, unsubUrl, t.why) });
  const text = [
    plain(d.title || d.subject), "", plain(d.intro), "",
    ...(d.items || []).flatMap((it) => ["— " + plain(it.title), plain(it.body), it.link ? safeUrl(it.link) : "", ""]),
    d.outro ? plain(d.outro) : "", d.signature || "", "", "—", t.why, `${t.unsub}: ${unsubUrl || ""}`, SITE,
  ].join("\n");
  return { subject: d.subject, html, text };
}

export function renderConfirm(lang, url) {
  const t = L[lang] || L.en;
  const content = `<h1 style="margin:0 0 18px;font-family:${SERIF};font-size:30px;line-height:1.15;font-weight:500;color:${C.ink};">${t.confirmTitle}</h1>
${paras(t.confirmBody, `font-size:17px;line-height:1.55;color:${C.ink};`)}
<div style="padding:8px 0 30px;">${button(url, t.confirmCta)}</div>`;
  return {
    subject: t.confirmSubject,
    html: layout({ lang, title: t.confirmSubject, preheader: t.confirmPre, content, footer: footerHtml(lang, null, t.confirmWhy) }),
    text: `${t.confirmTitle}\n\n${t.confirmBody}\n\n${t.confirmCta}: ${url}\n\n—\n${t.confirmWhy}`,
  };
}
