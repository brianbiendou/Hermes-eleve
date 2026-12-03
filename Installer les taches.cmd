@echo off
rem Installe les 3 taches planifiees gratuites de Hermes, dans le dossier "Hermes" du Planificateur de taches :
rem   publieur (toutes les 5 min), veille (8 h et 17 h, avec le classement par Claude), archiveur (toutes les heures).
rem Pour tout retirer : ajoute -Retirer a la fin de la ligne powershell ci-dessous.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\taches\installer.ps1"
pause
