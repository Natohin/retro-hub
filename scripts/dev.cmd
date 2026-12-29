@echo off
rem Lance RETRO HUB en mode developpement (rechargement a chaud, F12 = outils).
cd /d "%~dp0.."
where npm >nul 2>nul || (echo Node.js est requis : https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install || (pause & exit /b 1)
if not exist "node_modules\electron\dist\electron.exe" node node_modules\electron\install.js || (pause & exit /b 1)
call npm run dev || pause
