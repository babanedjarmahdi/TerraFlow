@echo off
REM Regenerates data.js from the source Excel file, then opens the dashboard
cd /d "%~dp0"
node build-data.js || (echo [ERROR] Data extraction failed & pause & exit /b 1)
start "" "%~dp0index.html"
