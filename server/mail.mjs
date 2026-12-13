// E-mails de Sacado (code pour confirmer l'adresse, code « mot de passe oublié »).
//
// Envoi par Resend (offre gratuite : 3 000 e-mails par mois, 100 par jour), avec le domaine ed-sacado.com.
// À faire une fois, par le propriétaire du site :
//   1. créer un compte sur resend.com et y ajouter le domaine ed-sacado.com (enregistrements DNS à
//      ajouter dans Cloudflare) ;
//   2. créer une clé API « envoi seulement », puis : npx wrangler@4 secret put RESEND_API_KEY
// Sans clé, rien n'est envoyé : l'inscription et la connexion marchent, mais pas « mot de passe oublié ».
//
// Tests en local seulement : wrangler dev --var MAIL_DEV:log-local-test → l'e-mail est écrit dans le
// terminal et le code est renvoyé dans la réponse. Cette variable n'est jamais définie sur le vrai serveur.

const FROM = 'Sacado <compte@ed-sacado.com>'

/**
 * @param {{ RESEND_API_KEY?: string, MAIL_FROM?: string, MAIL_DEV?: string }} env
 * @param {string} to @param {string} subject @param {string} text
 * @returns {Promise<{ sent: boolean, dev?: boolean }>}
 */
export async function sendMail(env, to, subject, text) {
  if (env.MAIL_DEV === 'log-local-test') {
    console.log(`\n--- e-mail pour ${to} ---\n${subject}\n\n${text}\n---\n`)
    return { sent: true, dev: true }
  }
  if (!env.RESEND_API_KEY) return { sent: false }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM || FROM, to: [to], subject, text, html: toHtml(text) })
    })
    return { sent: r.ok }
  } catch {
    return { sent: false }
  }
}

/** @param {string} s */
const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)

/** Version HTML toute simple : les paragraphes, et le code en gros. @param {string} text */
function toHtml(text) {
  const body = text
    .split('\n\n')
    .map((p) => (/^\d{6}$/.test(p.trim()) ? `<p style="font-size:28px;font-weight:700;letter-spacing:6px">${p.trim()}</p>` : `<p>${escape(p).replace(/\n/g, '<br>')}</p>`))
    .join('')
  return `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#14120f;max-width:520px">${body}</div>`
}
