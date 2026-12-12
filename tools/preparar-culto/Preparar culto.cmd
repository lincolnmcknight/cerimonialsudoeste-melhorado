@echo off
chcp 65001 >nul
title Preparar culto - LouvorJA
cd /d "%~dp0"
node --no-warnings preparar-culto.mjs %*
echo.
pause
