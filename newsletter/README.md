# Newsletter

La newsletter di Krevn Studio parte da `studiokrevn@gmail.com`. Iscrizione con doppio consenso dal sito, disiscrizione in un click da ogni mail (link in fondo e intestazione `List-Unsubscribe` per il pulsante di Gmail).

## Come funziona

| Pezzo | Dove |
|---|---|
| Modulo di iscrizione | sezione `#newsletter` in `index.html` |
| Pagina conferma, disiscrizione, privacy | `newsletter/index.html` |
| Worker (iscrizioni, disiscrizioni, invio SMTP) | `workers/newsletter/` → `https://krevn-newsletter.studiokrevn.workers.dev` |
| Impaginazione delle mail | `workers/newsletter/template.js` |
| Numeri da spedire | `newsletter/issues/<id>.json` |
| Iscritti e avanzamento invii (solo numeri) | `newsletter/STATUS.json`, scritto dal workflow |

Il workflow `.github/workflows/newsletter.yml` pubblica il worker, mette in coda i numeri nuovi e aggiorna `STATUS.json` (anche ogni giorno alle 06:23 UTC). Il worker spedisce un gruppo di 40 mail ogni 10 minuti, al massimo 450 al giorno (limite di Gmail).

## Mandare un numero

1. Crea `newsletter/issues/<id>.json`. L'`id` è uguale al nome del file, unico, ordinabile: `AAAA-MM-GG-argomento`.
2. Push su `main`. Il workflow lo mette in coda; un numero già in coda o inviato non parte una seconda volta.
3. Controlla `newsletter/STATUS.json`: `sent`, `failed`, `done`, `error`.

Per una prova solo alla casella dello studio aggiungi `"test": true` e usa un id che finisce con `-prova`. Poi crea il numero vero con un altro id.

```json
{
  "id": "2026-12-01-rinnova",
  "test": false,
  "it": {
    "subject": "Rinnova è sull'App Store",
    "preheader": "Testo di anteprima nella lista della posta",
    "title": "Titolo grande in cima (se manca usa subject)",
    "intro": "Paragrafi separati da una riga vuota.\n\nSi può usare **grassetto**.",
    "items": [
      { "icon": "rinnova", "tag": "Nuova app", "title": "Rinnova", "body": "Cosa fa e cosa cambia.", "link": "https://apps.apple.com/...", "cta": "Scaricala" }
    ],
    "outro": "Chiusura facoltativa.",
    "signature": "GianMattia e il team di Krevn Studio"
  },
  "en": { "subject": "...", "intro": "...", "items": [] }
}
```

- `icon`: nome di un file in `icons/` senza `.png`.
- `link`: solo `https://`.
- Ogni iscritto riceve la lingua scelta sul sito; se manca, l'altra.

## Segreti GitHub richiesti

- `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (già usati dal worker TikTok)
- `SLACK_NEWSLETTER_WEBHOOK` (facoltativo): webhook in entrata di Slack; il worker avvisa a ogni iscrizione confermata e disiscrizione
- `SLACK_SIGNING_SECRET` (facoltativo): Signing Secret dell'app Slack, per il comando `/iscritti` (Request URL `https://krevn-newsletter.studiokrevn.workers.dev/slack/iscritti`)
- `SLACK_ADMIN_IDS` (facoltativo): ID Slack (es. `U012ABCDEF`, separati da virgola) di chi può usare `/mailnewsletter`, che elenca gli indirizzi (Request URL `https://krevn-newsletter.studiokrevn.workers.dev/slack/mailnewsletter`). Senza, il comando risponde sempre "non autorizzato"
- `GMAIL_APP_PASSWORD`: password per le app di `studiokrevn@gmail.com` (Account Google → Sicurezza → Verifica in due passaggi attiva → Password per le app)

## Ticket

La pagina `ticket/` manda un POST a `/ticket` del worker. Il ticket arriva per mail a studiokrevn@gmail.com (Reply-To = email lasciata dall'utente) e, se c'è il webhook, su Slack. Non viene salvato. L'elenco delle app è scritto sia in `ticket/index.html` sia in `TICKET_APPS` di `workers/newsletter/worker.js`: aggiornarli insieme quando esce una nuova app.
