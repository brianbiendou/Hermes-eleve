// Logos des réseaux : lucide n'en fournit plus. Ils se colorent eux-mêmes, sans fond derrière.
import { useId } from 'react'
import type { LucideProps } from 'lucide-react'

function taille(p: LucideProps) {
  const t = p.size ?? 24
  return { width: t, height: t, className: p.className, 'aria-hidden': true as const }
}

export function YouTube(p: LucideProps) {
  return (
    <svg viewBox="0 0 24 24" {...taille(p)}>
      <rect x="1.5" y="4.5" width="21" height="15" rx="4.5" fill="#ff0033" />
      <path d="M10 8.8v6.4l5.4-3.2z" fill="#fff" />
    </svg>
  )
}

// Shorts : le même rouge, mais en format vertical, pour ne pas confondre avec la chaîne longue.
export function Shorts(p: LucideProps) {
  return (
    <svg viewBox="0 0 24 24" {...taille(p)}>
      <rect x="5.5" y="1.5" width="13" height="21" rx="4" fill="#ff0033" />
      <path d="M10 8.6v6.8l5.6-3.4z" fill="#fff" />
    </svg>
  )
}

export function Instagram(p: LucideProps) {
  // useId contient des « : » ou « « » », illisibles dans url(#…).
  const id = 'ig' + useId().replace(/[^\w-]/g, '')
  const degrade = `url(#${id})`
  return (
    <svg viewBox="0 0 24 24" fill="none" {...taille(p)}>
      <defs>
        <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#feda75" />
          <stop offset=".35" stopColor="#fa7e1e" />
          <stop offset=".6" stopColor="#d62976" />
          <stop offset="1" stopColor="#962fbf" />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="18" height="18" rx="5.5" stroke={degrade} strokeWidth="2.2" />
      <circle cx="12" cy="12" r="4.1" stroke={degrade} strokeWidth="2.2" />
      <circle cx="17.3" cy="6.7" r="1.3" fill={degrade} />
    </svg>
  )
}

export function TikTok(p: LucideProps) {
  const note = 'M14.5 3h3c.3 2.1 1.6 3.4 3.5 3.6v3.1c-1.3 0-2.5-.4-3.5-1.1v6.2c0 3.2-2.6 5.7-5.7 5.7S6 18 6 14.8s2.6-5.7 5.7-5.7c.3 0 .6 0 .9.1v3.2a2.6 2.6 0 0 0-.9-.2 2.6 2.6 0 1 0 2.6 2.6z'
  return (
    <svg viewBox="0 0 24 24" {...taille(p)}>
      <path d={note} fill="#25f4ee" transform="translate(-1 -0.8)" />
      <path d={note} fill="#fe2c55" transform="translate(1 0.8)" />
      <path d={note} fill="#fff" />
    </svg>
  )
}
