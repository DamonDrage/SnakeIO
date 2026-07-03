@echo off
title NEON SNAKE .io - Server
cd /d "%~dp0"

echo.
echo   ============================================
echo      NEON SNAKE .io  -  starting server...
echo   ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   [!] Node.js is not installed on this computer.
  echo.
  echo   Please install it first from:  https://nodejs.org
  echo   ^(pick the "LTS" version, run the installer, then
  echo    double-click this file again^).
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo   First run: installing dependencies ^(needs internet, one time only^)...
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo   [!] npm install failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
  echo.
)

echo   Starting... a browser window will open shortly.
echo.
start "" http://localhost:3000
node server.js

echo.
echo   Server stopped.
pause
