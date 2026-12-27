@echo off
title Literature game
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed on this computer.
  echo Get it from https://nodejs.org , then double-click this file again.
  pause
  exit /b
)
start "" http://localhost:3000
node server.js
pause
