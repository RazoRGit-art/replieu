@echo off
rem Lance RepLieu en local (le double-clic sur index.html ne marche pas : le navigateur bloque les modules en file://).
cd /d "%~dp0"
start "" http://localhost:8765
python serve.py
