// Faux `claude -p` pour le classement de la veille (HERMES_CLAUDE_CMD) : lit la demande sur l'entrée standard et
// répond une ligne « id<TAB>sujet<TAB>intemporel<TAB>raison » par vidéo, plus une ligne parasite à ignorer.
// Le sujet est le premier de la liste permise (celle de la niche de la marque, sinon les sujets génériques).
// Une légende qui contient « vient de sortir » est classée datée. FAUX_CLAUDE_JOURNAL=<fichier> : une ligne par appel.
import { appendFileSync } from 'node:fs'

let demande = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => (demande += d))
process.stdin.on('end', () => {
  const videos = demande.split(/\r?\n/).filter((l) => /^[^\t\s]+\t@/.test(l)).map((l) => l.split('\t'))
  if (process.env.FAUX_CLAUDE_JOURNAL) appendFileSync(process.env.FAUX_CLAUDE_JOURNAL, `${videos.length}\n`)
  const sujet = demande.split(/sujet, un seul parmi[^\n]*\n/)[1]?.match(/^- ([a-z0-9-]+)/)?.[1] ?? 'autre'
  const lignes = ['Voici le classement :']
  for (const [id, , , , legende = ''] of videos) {
    lignes.push(/vient de sortir/i.test(legende) ? `${id}\t${sujet}\t0\tannonce d’un produit — récent` : `${id}\t${sujet}\t1\t`)
  }
  process.stdout.write(lignes.join('\n') + '\n')
})
