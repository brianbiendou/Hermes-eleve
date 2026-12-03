#!/usr/bin/env node
// Petit client treg (https://treg.to) pour Claude Code : recherche dans le catalogue, détail
// d'un endpoint (paramètres et prix) et appel, avec le coût de chaque appel noté dans
// contenu/veille/couts.jsonl. Le jeton est lu dans le .env de l'espace de travail.
// FACULTATIF ET PAYANT : rien dans Hermes ne l'appelle tout seul (la veille est gratuite, par yt-dlp et Chrome).
// Il ne sert que si tu le lances toi-même, avec ton propre jeton TREG_TOKEN dans .env.
//
//   node outils/treg.mjs chercher "tiktok trending videos by keyword"
//   node outils/treg.mjs detail tikhub.tiktok.user.profile
//   node outils/treg.mjs appeler tikhub.tiktok.user.profile uniqueId=tiktok [--post '{"a":1}'] [--sortie fichier.json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = 'https://treg.to'

function jeton() {
  if (process.env.TREG_TOKEN) return process.env.TREG_TOKEN
  let env = ''
  try {
    env = fs.readFileSync(path.join(RACINE, '.env'), 'utf8')
  } catch { /* pas de .env */ }
  const m = env.match(/^TREG_TOKEN=(.+)$/m)
  if (!m || !m[1].trim()) throw new Error('treg est facultatif et payant : pour t’en servir, crée un compte sur https://treg.to et colle ton jeton dans .env (TREG_TOKEN=…). La veille de Hermes n’en a pas besoin.')
  return m[1].trim()
}

async function requete(url, init = {}) {
  const r = await fetch(url, { ...init, headers: { 'X-Treg-Token': jeton(), ...(init.headers ?? {}) } })
  const texte = await r.text()
  let corps
  try {
    corps = JSON.parse(texte)
  } catch {
    corps = texte
  }
  return { r, corps }
}

function noterCout(id, r) {
  const micro = Number(r.headers.get('x-treg-cost-micro') ?? 0)
  const ligne = { quand: new Date().toISOString(), id, appel: r.headers.get('x-treg-call-id'), statut: r.status, usd: micro / 1e6 }
  const f = path.join(RACINE, 'contenu', 'veille', 'couts.jsonl')
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.appendFileSync(f, JSON.stringify(ligne) + '\n')
  return ligne
}

const [cmd, ...args] = process.argv.slice(2)
const options = {}
const positionnels = []
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) options[args[i].slice(2)] = args[i + 1]?.startsWith('--') ? true : args[++i]
  else positionnels.push(args[i])
}

try {
  if (cmd === 'chercher') {
    const { corps } = await requete(`${BASE}/catalog/search?q=${encodeURIComponent(positionnels.join(' '))}`)
    for (const e of corps.results ?? []) {
      console.log(`${e.id}  [$${e.cost?.usd ?? '?'}]  ${e.name} : ${e.summary ?? ''}`)
    }
    console.log(`\n${corps.count ?? 0} résultats affichés sur ${corps.total ?? '?'}`)
  } else if (cmd === 'detail') {
    const { corps } = await requete(`${BASE}/catalog/endpoints/${encodeURIComponent(positionnels[0])}`)
    console.log(JSON.stringify(corps, null, 2))
  } else if (cmd === 'appeler') {
    const [id, ...params] = positionnels
    const q = new URLSearchParams(params.map((p) => p.split(/=(.*)/s).slice(0, 2)))
    const init = options.post ? { method: 'POST', body: options.post, headers: { 'content-type': 'application/json' } } : {}
    const { r, corps } = await requete(`${BASE}/call/${id}${q.size ? `?${q}` : ''}`, init)
    const cout = noterCout(id, r)
    const sortie = typeof corps === 'string' ? corps : JSON.stringify(corps, null, 2)
    if (options.sortie) {
      fs.mkdirSync(path.dirname(path.resolve(options.sortie)), { recursive: true })
      fs.writeFileSync(options.sortie, sortie)
      console.log(`Réponse ${r.status} écrite dans ${options.sortie} (coût ${cout.usd} $)`)
    } else {
      console.log(sortie)
      console.error(`\n[treg] ${r.status} · coût ${cout.usd} $ · appel ${cout.appel}`)
    }
    if (!r.ok) process.exitCode = 1
  } else {
    console.log('Usage : node outils/treg.mjs chercher|detail|appeler …')
    process.exitCode = 1
  }
} catch (e) {
  console.error(`[treg] ${e.message}`)
  process.exitCode = 1
}
