# Crée (ou recrée) les tâches planifiées Windows de Hermes, dans le dossier « Hermes » du Planificateur.
#   powershell -NoProfile -ExecutionPolicy Bypass -File outils\taches\installer.ps1           les trois tâches
#   powershell -NoProfile -ExecutionPolicy Bypass -File outils\taches\installer.ps1 -Retirer  supprime tout
# Trois tâches, toutes gratuites :
#   publieur   toutes les 5 min   publie ou programme par Buffer ce qui est prêt dans le Planning
#   veille     8 h et 17 h        relève les comptes suivis (YouTube, TikTok, Instagram), puis le classement par Claude
#   archiveur  toutes les heures  libère le disque (vidéos publiées, vieilles captures, vieux journaux)
# Les tâches tournent sous ton compte, seulement quand tu es connecté (pas de mot de passe stocké).
# Les chemins se déduisent de l'emplacement de ce fichier : le dossier de Hermes peut être n'importe où.
param([switch]$Retirer)

$dossier = '\Hermes\'
$lanceur = Join-Path $PSScriptRoot 'lancer.ps1'
$taches = 'publieur', 'veille', 'archiveur'

function Tache([string]$nom, $declencheurs) {
  # conhost --headless : aucune fenêtre ne s'ouvre, même une fraction de seconde (« -WindowStyle Hidden » seul
  # laisse PowerShell afficher sa console un instant à chaque passage, toutes les 5 minutes pour le publieur).
  $action = New-ScheduledTaskAction -Execute 'conhost.exe' `
    -Argument "--headless powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$lanceur`" -Nom $nom"
  $reglages = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 45) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskPath $dossier -TaskName $nom -Action $action -Trigger $declencheurs `
    -Settings $reglages -Force | Out-Null
  "ok  $nom"
}

function Toutes([int]$minutes) {
  New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes $minutes)
}

if ($Retirer) {
  Get-ScheduledTask -TaskPath $dossier -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false
  'Tâches de Hermes retirées.'
  exit 0
}

# Une tâche du dossier qui n'est pas l'une des trois (reste d'une ancienne installation) est retirée.
Get-ScheduledTask -TaskPath $dossier -ErrorAction SilentlyContinue | Where-Object { $taches -notcontains $_.TaskName } | ForEach-Object {
  Unregister-ScheduledTask -TaskPath $dossier -TaskName $_.TaskName -Confirm:$false
  "retirée  $($_.TaskName)"
}

Tache 'publieur' (Toutes 5)
Tache 'archiveur' (Toutes 60)
Tache 'veille' @((New-ScheduledTaskTrigger -Daily -At '08:00'), (New-ScheduledTaskTrigger -Daily -At '17:00'))
'Tâches créées dans le Planificateur de tâches > Hermes. Journaux : donnees\taches\<nom>.log'
