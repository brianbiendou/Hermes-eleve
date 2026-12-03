// Cloudflare R2 (API compatible S3) : dépôt et retrait d'un fichier, signature AWS v4 faite à la main (pas de dépendance).
//   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET : l'accès en écriture (jamais affiché)
//   R2_PUBLIC_URL : l'adresse publique du bucket (https://pub-….r2.dev ou un domaine relié), d'où Buffer lit la vidéo
import { createHash, createHmac } from 'node:crypto'

export const CLES_R2 = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL']
export const r2Configure = (env) => CLES_R2.every((k) => env[k])

const hmac = (cle, texte) => createHmac('sha256', cle).update(texte).digest()
const sha256 = (texte) => createHash('sha256').update(texte).digest('hex')
// Chaque segment du chemin est encodé comme S3 l'attend (les « / » restent).
const encoder = (cle) => cle.split('/').map((s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join('/')

export function signer(env, methode, cle, maintenant = new Date()) {
  const hote = `${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
  const chemin = `/${env.R2_BUCKET}/${encoder(cle)}`
  const amzDate = maintenant.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const jour = amzDate.slice(0, 8)
  const portee = `${jour}/auto/s3/aws4_request`
  const entetes = { host: hote, 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD', 'x-amz-date': amzDate }
  const signes = Object.keys(entetes).sort()
  const requete = [methode, chemin, '', ...signes.map((k) => `${k}:${entetes[k]}`), '', signes.join(';'), 'UNSIGNED-PAYLOAD'].join('\n')
  const aSigner = ['AWS4-HMAC-SHA256', amzDate, portee, sha256(requete)].join('\n')
  let k = hmac(`AWS4${env.R2_SECRET_ACCESS_KEY}`, jour)
  for (const p of ['auto', 's3', 'aws4_request']) k = hmac(k, p)
  const signature = createHmac('sha256', k).update(aSigner).digest('hex')
  return {
    url: `https://${hote}${chemin}`,
    entetes: { ...entetes, Authorization: `AWS4-HMAC-SHA256 Credential=${env.R2_ACCESS_KEY_ID}/${portee}, SignedHeaders=${signes.join(';')}, Signature=${signature}` },
  }
}

async function appel(env, methode, cle, init = {}) {
  const { url, entetes } = signer(env, methode, cle)
  let r
  try {
    r = await fetch(url, { method: methode, ...init, headers: { ...entetes, ...(init.headers ?? {}) } })
  } catch (e) {
    throw new Error(`R2 : réseau injoignable (${e.cause?.code ?? e.message})`)
  }
  if (!r.ok && !(methode === 'DELETE' && r.status === 404)) throw new Error(`R2 (${methode === 'PUT' ? 'dépôt' : 'retrait'}) : HTTP ${r.status} ${(await r.text()).slice(0, 200)}`)
  return r
}

// L'adresse publique d'un fichier déposé, d'où Buffer le lit.
export const urlR2 = (env, cle) => `${env.R2_PUBLIC_URL.replace(/\/+$/, '')}/${encoder(cle)}`

export async function deposerR2(env, cle, corps, type) {
  await appel(env, 'PUT', cle, { body: corps, headers: { 'Content-Type': type } })
  return urlR2(env, cle)
}

export const retirerR2 = (env, cle) => appel(env, 'DELETE', cle)
