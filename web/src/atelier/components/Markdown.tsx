import { Fragment, type ReactNode } from 'react'

// Rendu Markdown minimal pour les rapports de veille, plans d'ateliers et scripts :
// titres, listes, citations, gras, italique, code, liens et tableaux simples.
function enLigne(texte: string, cle: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*|https?:\/\/[^\s)]+)/g
  let dernier = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(texte))) {
    if (m.index > dernier) out.push(texte.slice(dernier, m.index))
    const t = m[0]
    const k = `${cle}-${i++}`
    if (t.startsWith('**')) out.push(<strong key={k}>{t.slice(2, -2)}</strong>)
    else if (t.startsWith('`')) out.push(<code key={k} className="mono">{t.slice(1, -1)}</code>)
    else if (t.startsWith('[')) {
      const lm = t.match(/^\[([^\]]+)\]\(([^)]+)\)$/)!
      out.push(<a key={k} href={lm[2]} target="_blank" rel="noreferrer">{lm[1]}</a>)
    } else if (t.startsWith('http')) out.push(<a key={k} href={t} target="_blank" rel="noreferrer">{t}</a>)
    else out.push(<em key={k}>{t.slice(1, -1)}</em>)
    dernier = m.index + t.length
  }
  if (dernier < texte.length) out.push(texte.slice(dernier))
  return out
}

export default function Markdown({ texte }: { texte: string }) {
  const lignes = texte.replace(/\r/g, '').split('\n')
  const blocs: ReactNode[] = []
  let i = 0
  while (i < lignes.length) {
    const l = lignes[i]
    const cle = `b${i}`
    if (!l.trim()) {
      i++
      continue
    }
    const titre = l.match(/^(#{1,4})\s+(.*)$/)
    if (titre) {
      const niveau = titre[1].length
      const Tag = (['h2', 'h2', 'h3', 'h3'] as const)[niveau - 1]
      blocs.push(<Tag key={cle} className={`md-h${niveau}`}>{enLigne(titre[2], cle)}</Tag>)
      i++
      continue
    }
    if (/^\s*\|/.test(l)) {
      const rangs: string[][] = []
      while (i < lignes.length && /^\s*\|/.test(lignes[i])) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lignes[i])) rangs.push(lignes[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()))
        i++
      }
      blocs.push(
        <div key={cle} className="md-table">
          <table>
            <thead>
              <tr>{rangs[0]?.map((c, j) => <th key={j}>{enLigne(c, `${cle}h${j}`)}</th>)}</tr>
            </thead>
            <tbody>
              {rangs.slice(1).map((r, k) => (
                <tr key={k}>{r.map((c, j) => <td key={j}>{enLigne(c, `${cle}${k}${j}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }
    if (/^\s*([-*]|\d+[.)])\s+/.test(l)) {
      const ordonnee = /^\s*\d/.test(l)
      const items: string[] = []
      while (i < lignes.length && /^\s*([-*]|\d+[.)])\s+/.test(lignes[i])) {
        items.push(lignes[i].replace(/^\s*([-*]|\d+[.)])\s+/, ''))
        i++
      }
      const Liste = ordonnee ? 'ol' : 'ul'
      blocs.push(<Liste key={cle}>{items.map((it, j) => <li key={j}>{enLigne(it.replace(/^\[[ x]\]\s*/, (m) => (m.includes('x') ? '✓ ' : '☐ ')), `${cle}${j}`)}</li>)}</Liste>)
      continue
    }
    if (l.startsWith('>')) {
      const cit: string[] = []
      while (i < lignes.length && lignes[i].startsWith('>')) cit.push(lignes[i++].replace(/^>\s?/, ''))
      blocs.push(<blockquote key={cle}>{enLigne(cit.join(' '), cle)}</blockquote>)
      continue
    }
    if (l.startsWith('```')) {
      const code: string[] = []
      i++
      while (i < lignes.length && !lignes[i].startsWith('```')) code.push(lignes[i++])
      i++
      blocs.push(<pre key={cle} className="mono md-pre">{code.join('\n')}</pre>)
      continue
    }
    const para: string[] = []
    while (i < lignes.length && lignes[i].trim() && !/^(#{1,4}\s|\s*[-*]\s|\s*\d+[.)]\s|>|```|\s*\|)/.test(lignes[i])) para.push(lignes[i++])
    blocs.push(<p key={cle}>{enLigne(para.join(' '), cle)}</p>)
  }
  return <div className="md">{blocs.map((b, k) => <Fragment key={k}>{b}</Fragment>)}</div>
}
