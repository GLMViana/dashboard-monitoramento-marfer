@echo off
chcp 65001 >nul
title Alertas Marfer
cd /d "%~dp0"
where node >nul 2>nul || (echo Falta instalar o Node. Baixe em https://nodejs.org & pause & exit /b)
:volta
node telegram.js
if %errorlevel%==2 (pause & exit /b)
echo Caiu. Ligando de novo em 15 segundos...
timeout /t 15 /nobreak >nul
goto volta
