// Dates du planning : un « jour » est une date de calendrier AAAA-MM-JJ dans le fuseau choisi ;
// un instant est un ISO UTC. Les calculs sur les jours se font en UTC pur, sans décalage.

const formats = new Map<string, Intl.DateTimeFormat>()
function format(fuseau: string) {
  let f = formats.get(fuseau)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: fuseau, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    })
    formats.set(fuseau, f)
  }
  return f
}

export interface Parties { jour: string; heure: number; minute: number }

export function parties(iso: string | number | Date, fuseau: string): Parties {
  const p = Object.fromEntries(format(fuseau).formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return { jour: `${p.year}-${p.month}-${p.day}`, heure: Number(p.hour), minute: Number(p.minute) }
}

// Jour + heure + minute dans le fuseau → instant ISO. Deux passes suffisent, y compris aux changements d'heure.
export function instant(jour: string, heure: number, minute: number, fuseau: string) {
  const [a, m, j] = jour.split('-').map(Number)
  const naif = Date.UTC(a, m - 1, j, heure, minute)
  const decalage = (t: number) => {
    const p = parties(t, fuseau)
    const [pa, pm, pj] = p.jour.split('-').map(Number)
    return Date.UTC(pa, pm - 1, pj, p.heure, p.minute) - Math.floor(t / 60000) * 60000
  }
  let t = naif - decalage(naif)
  t = naif - decalage(t)
  return new Date(t).toISOString()
}

const utc = (jour: string) => new Date(`${jour}T12:00:00Z`)
export const ajouterJours = (jour: string, n: number) => {
  const d = utc(jour)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const ajouterMois = (jour: string, n: number) => {
  const d = utc(jour.slice(0, 8) + '01')
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 10)
}
// 0 = lundi.
export const jourDeSemaine = (jour: string) => (utc(jour).getUTCDay() + 6) % 7
export const lundi = (jour: string) => ajouterJours(jour, -jourDeSemaine(jour))
export const plage = (debut: string, n: number) => Array.from({ length: n }, (_, i) => ajouterJours(debut, i))

const fr = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...o })
const FMT = {
  court: fr({ weekday: 'short' }),
  long: fr({ weekday: 'long', day: 'numeric', month: 'long' }),
  jourMois: fr({ day: 'numeric', month: 'short' }),
  mois: fr({ month: 'long', year: 'numeric' }),
}
const sansPoint = (s: string) => s.replace('.', '')
export const nomCourt = (jour: string) => sansPoint(FMT.court.format(utc(jour)))
export const dateLongue = (jour: string) => FMT.long.format(utc(jour))
export const jourMois = (jour: string) => sansPoint(FMT.jourMois.format(utc(jour)))
export const nomMois = (jour: string) => FMT.mois.format(utc(jour))

export const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`

// « UTC+01:00 » pour un fuseau, à l'instant donné.
export function decalageLibelle(fuseau: string, quand = new Date()) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: fuseau, timeZoneName: 'longOffset' }).formatToParts(quand)
  const brut = p.find((x) => x.type === 'timeZoneName')?.value ?? 'GMT'
  return brut === 'GMT' ? 'UTC+00:00' : brut.replace('GMT', 'UTC')
}

export function fuseauValide(fuseau: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: fuseau })
    return true
  } catch {
    return false
  }
}
