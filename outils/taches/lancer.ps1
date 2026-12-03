# Lance une tâche de Hermes (appelé par le Planificateur de tâches Windows).
#   powershell -NoProfile -ExecutionPolicy Bypass -File outils\taches\lancer.ps1 -Nom publieur
# Ce sont des scripts Node ; le classement de la veille passe par `claude -p` sur ton abonnement Claude, jamais par une
# clé API. Journal : donnees\taches\<nom>.log
param([Parameter(Mandatory = $true)][string]$Nom)

$ErrorActionPreference = 'Continue'
# La racine de Hermes se déduit de l'emplacement de ce fichier (outils\taches\) : aucun chemin en dur.
$racine = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $racine
$journaux = Join-Path $racine 'donnees\taches'
New-Item -ItemType Directory -Force $journaux | Out-Null
$log = Join-Path $journaux "$Nom.log"

# Garde le journal court : on repart de zéro au-delà de 2 Mo.
if ((Test-Path $log) -and (Get-Item $log).Length -gt 2MB) { Remove-Item $log -Force }

$commandes = @{
  # Toutes les 5 min : publie par Buffer ce qui est dû, programme dans Buffer ce qui sort dans les 7 jours.
  'publieur'  = { node outils/moteurs/publier.mjs }
  # 8 h et 17 h, gratuit : relevés YouTube (yt-dlp), TikTok et Instagram (Chrome), puis classement par Claude Opus.
  'veille'    = { node outils/moteurs/veille.mjs }
  # Toutes les heures : supprime les vidéos publiées, range les vieilles captures et les vieux journaux.
  'archiveur' = { node outils/moteurs/archiver.mjs }
}

if (-not $commandes.ContainsKey($Nom)) {
  "Tâche inconnue : $Nom. Connues : $($commandes.Keys -join ', ')" | Out-File $log -Append -Encoding utf8
  exit 2
}

"`n===== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Nom =====" | Out-File $log -Append -Encoding utf8
& $commandes[$Nom] *>> $log
$code = $LASTEXITCODE
"----- fin (code $code)" | Out-File $log -Append -Encoding utf8
exit $code
