import type { Section } from '../navigation'

export default function OngletsSection({ section, actif }: { section: Section; actif: string }) {
  return (
    <>
      {section.enfants?.map((e) => (
        <a key={e.chemin} href={`#${e.chemin}`} aria-current={e.chemin === actif ? 'page' : undefined}>
          {e.nom}
        </a>
      ))}
    </>
  )
}
