@echo off
cd /d "%~dp0"
if exist "release\win-unpacked\RETRO HUB.exe" (
  start "" "release\win-unpacked\RETRO HUB.exe"
) else (
  call "scripts\dev.cmd"
)
