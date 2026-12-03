@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24, then start the demo again.
  pause
  exit /b 1
)
echo Open http://127.0.0.1:18789 in Chrome or Edge.
node serve.cjs
pause
