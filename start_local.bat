@echo off
title Querkontraktions-Simulator (Kopfzugversuch) - Lokaler Server
echo Starte lokalen Webserver auf http://localhost:8080 ...
echo Zum Beenden dieses Fenster schliessen oder Strg+C druecken.
start "" http://localhost:8080/index.html
python -m http.server 8080
