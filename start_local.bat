@echo off
cd /d "%~dp0"
title Querkontraktions-Simulator (Kopfzugversuch) - Lokaler Server
echo Starte lokalen Webserver auf http://localhost:8080 ...
echo Zum Beenden dieses Fenster schliessen oder Strg+C druecken.

where python >nul 2>&1
if %ERRORLEVEL% EQU 0 (
  set PY_CMD=python
) else (
  where py >nul 2>&1
  if %ERRORLEVEL% EQU 0 (
    set PY_CMD=py -3
  ) else (
    echo [FEHLER] Weder 'python' noch 'py' wurde gefunden.
    echo Alternativ koennen Sie 'index.html' direkt per Doppelklick im Browser oeffnen.
    pause
    exit /b 1
  )
)

start "" /b cmd /c "timeout /t 1 /nobreak >nul & start "" http://localhost:8080/index.html"
%PY_CMD% -m http.server 8080
