import { Fragment, type ReactNode } from 'react'

// Le Markdown en ligne d'un script.md (gras, italique, code, liens) rendu proprement dans la fenêtre Refaire :
// jamais d'astérisques, de crochets ni d'accents graves visibles. Les liens http(s) s'ouvrent dans un nouvel onglet.
const MOTIF = /(\*\*[^*]+?\*\*|__[^_]+?__|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|https?:\/\/[^\s)]+|(?<![\w*])\*(?![\s*])[^*]+?\*(?![\w*])|(?<![\w_])_(?![\s_])[^_]+?_(?![\w_]))/g
// Un reste de syntaxe sans sa paire (« **gras » oublié) ne s'affiche pas non plus.
const nettoyer = (t: string) => t.replace(/\*\*|__/g, '')

export function EnLigne({ texte }: { texte: string }) {
  const out: ReactNode[] = []
  let dernier = 0
  let k = 0
  for (const m of texte.matchAll(MOTIF)) {
    const t = m[0]
    const debut = m.index ?? 0
    if (debut > dernier) out.push(nettoyer(texte.slice(dernier, debut)))
    if (t.startsWith('**') || t.startsWith('__')) out.push(<strong key={k++}><EnLigne texte={t.slice(2, -2)} /></strong>)
    else if (t.startsWith('`')) out.push(<code key={k++}>{t.slice(1, -1)}</code>)
    else if (t.startsWith('[')) {
      const [, libelle, url] = t.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/) ?? [t, t, '']
      out.push(/^https?:\/\//i.test(url)
        ? <a key={k++} href={url} target="_blank" rel="noreferrer noopener"><EnLigne texte={libelle} /></a>
        : <Fragment key={k++}><EnLigne texte={libelle} /></Fragment>)
    } else if (/^https?:\/\//i.test(t)) out.push(<a key={k++} href={t} target="_blank" rel="noreferrer noopener">{t}</a>)
    else out.push(<em key={k++}>{t.slice(1, -1)}</em>)
    dernier = debut + t.length
  }
  if (dernier < texte.length) out.push(nettoyer(texte.slice(dernier)))
  return <>{out}</>
}

// Le même texte sans aucune syntaxe : ce que « Copier le script » met dans le presse-papiers.
export function texteBrut(texte: string) {
  return nettoyer(
    texte
      .replace(/\*\*([^*]+?)\*\*/g, '$1')
      .replace(/__([^_]+?)__/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1')
      .replace(/(?<![\w*])\*(?![\s*])([^*]+?)\*(?![\w*])/g, '$1')
      .replace(/(?<![\w_])_(?![\s_])([^_]+?)_(?![\w_])/g, '$1'),
  )
}
