@echo off
setlocal
cd /d "%~dp0"
set "HOST=127.0.0.1"
set "PORT=18867"
set "IRGE_LEARNED=1"
set "IRGE_LEARNED_REHEARSAL=1"
set "IRGE_DATA_DIR=%~dp0rehearsal-data"
echo IRGE learned rehearsal: http://127.0.0.1:18867
echo Use the written brief from the rehearsal instructions.
node server.cjs
if errorlevel 1 pause
