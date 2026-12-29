@echo off
rem Verifie, teste et compile RETRO HUB. "build.cmd installer" produit aussi l'installateur.
cd /d "%~dp0.."
where npm >nul 2>nul || (echo Node.js est requis : https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install || (pause & exit /b 1)
if not exist "node_modules\electron\dist\electron.exe" node node_modules\electron\install.js || (pause & exit /b 1)
call npm test || (echo Les tests ont echoue. & pause & exit /b 1)
call npm run package || (echo La compilation a echoue. Fermez RETRO HUB puis reessayez. & pause & exit /b 1)
if /i "%~1"=="installer" call npm run installer || (pause & exit /b 1)
echo Termine : dossier release
