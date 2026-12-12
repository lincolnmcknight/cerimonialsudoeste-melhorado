@echo off
chcp 65001 >nul
title Instalar "Preparar culto" (LouvorJA)
setlocal

echo === Instalar "Preparar culto" no PC da projeção ===
echo.

rem 1) Node.js 22 ou mais novo
set "NODE="
for /f "delims=" %%i in ('where node 2^>nul') do if not defined NODE set "NODE=%%i"
if not defined NODE (
  echo Node.js nao encontrado. Instale a versao LTS em https://nodejs.org e rode este instalador de novo.
  goto :fim
)
"%NODE%" -e "process.exit(+process.versions.node.split('.')[0]>=22?0:1)"
if errorlevel 1 (
  echo O Node.js deste PC e antigo. Instale a versao LTS em https://nodejs.org e rode este instalador de novo.
  goto :fim
)

rem 2) Copia os arquivos (mantém o config.json se já existir)
set "DEST=%USERPROFILE%\LouvorJA-Culto"
if not exist "%DEST%" mkdir "%DEST%"
copy /y "%~dp0preparar-culto.mjs" "%DEST%\" >nul
copy /y "%~dp0Preparar culto.cmd" "%DEST%\" >nul
if not exist "%DEST%\config.json" copy /y "%~dp0config.json" "%DEST%\" >nul
echo Arquivos em %DEST%

rem 3) Link do site: louvorja-culto://preparar/<id>
reg add "HKCU\Software\Classes\louvorja-culto" /ve /d "URL:Preparar culto (LouvorJA)" /f >nul
reg add "HKCU\Software\Classes\louvorja-culto" /v "URL Protocol" /d "" /f >nul
reg add "HKCU\Software\Classes\louvorja-culto\DefaultIcon" /ve /d "C:\Program Files (x86)\Louvor JA\LouvorJA.exe,0" /f >nul
reg add "HKCU\Software\Classes\louvorja-culto\shell\open\command" /ve /d "\"%NODE%\" --no-warnings \"%DEST%\preparar-culto.mjs\" \"%%1\"" /f >nul
echo Botao do site ligado a este PC.

rem 4) Atalho na Área de Trabalho
powershell -NoProfile -Command "$d=[Environment]::GetFolderPath('Desktop'); $l=(New-Object -ComObject WScript.Shell).CreateShortcut(\"$d\Preparar culto (LouvorJA).lnk\"); $l.TargetPath='%DEST%\Preparar culto.cmd'; $l.WorkingDirectory='%DEST%'; $l.IconLocation='C:\Program Files (x86)\Louvor JA\LouvorJA.exe,0'; $l.Save()"
echo Atalho "Preparar culto (LouvorJA)" criado na Area de Trabalho.

echo.
echo Pronto! No site, entre como tecnico de projecao e use "Enviar para o LouvorJA".

:fim
echo.
pause
