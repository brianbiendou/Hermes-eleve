// SQLite local (module natif de Node 24) : réglages de l'interface et journal d'activité.
// Les contenus eux-mêmes restent des fichiers dans contenu/.
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DONNEES } from './config.mjs'

fs.mkdirSync(DONNEES, { recursive: true })
const db = new DatabaseSync(path.join(DONNEES, 'atelier.db'))
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS journal (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quand TEXT NOT NULL,
    type TEXT NOT NULL,
    texte TEXT NOT NULL,
    projet TEXT
  );
  CREATE INDEX IF NOT EXISTS journal_quand ON journal(quand DESC);
`)

const sLireReglages = db.prepare('SELECT cle, valeur FROM reglages')
const sEcrireReglage = db.prepare(
  'INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur',
)
const sJournaliser = db.prepare('INSERT INTO journal (quand, type, texte, projet) VALUES (?, ?, ?, ?)')
const sLireJournal = db.prepare('SELECT * FROM journal ORDER BY id DESC LIMIT ?')
const sPurger = db.prepare('DELETE FROM journal WHERE id < (SELECT MAX(id) - 2000 FROM journal)')

export function lireReglages() {
  const out = {}
  for (const { cle, valeur } of sLireReglages.all()) {
    try {
      out[cle] = JSON.parse(valeur)
    } catch {
      out[cle] = valeur
    }
  }
  return out
}

export function ecrireReglages(patch) {
  for (const [cle, valeur] of Object.entries(patch ?? {})) {
    if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(cle)) continue
    sEcrireReglage.run(cle, JSON.stringify(valeur))
  }
  return lireReglages()
}

export function journaliser(type, texte, projet = null) {
  sJournaliser.run(new Date().toISOString(), type, texte, projet)
  sPurger.run()
}

export function lireJournal(limite = 40) {
  return sLireJournal.all(Math.min(Math.max(Number(limite) || 40, 1), 200))
}
