@echo off
rem Lance Hermes et l'ouvre dans Chrome. Fermer cette fenetre arrete le serveur.
title Hermes
cd /d "%~dp0"
if not exist node_modules call npm install || goto erreur
if not exist web\dist\index.html call npm run build || goto erreur
start "" "http://127.0.0.1:4900"
call npm start
goto :eof
:erreur
echo.
echo Echec du lancement. Copie le message ci-dessus a Claude.
pause
