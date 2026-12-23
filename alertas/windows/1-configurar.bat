@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Falta instalar o Node. Baixe em https://nodejs.org & pause & exit /b)
node telegram.js configurar
pause
