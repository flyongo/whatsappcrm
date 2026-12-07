@echo off
title FLYONGO WhatsApp QR Bridge
cd /d "%~dp0"
if not exist "node_modules" (
  echo Installing WhatsApp Bridge dependencies...
  call npm install
)
echo Starting FLYONGO WhatsApp QR Bridge on http://localhost:3101 ...
call npm start
pause
