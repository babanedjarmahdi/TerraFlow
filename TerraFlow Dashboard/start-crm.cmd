@echo off
title TerraFlow CRM
cd /d "%~dp0"
echo.
echo   ============================================
echo     TerraFlow CRM - http://localhost:5871
echo     اترك هذه النافذة مفتوحة أثناء العمل
echo   ============================================
echo.
node server.js
pause
