@echo off
rem Rend RepLieu accessible depuis ton telephone, sur le meme Wi-Fi que ce PC. Garde cette fenetre ouverte.
cd /d "%~dp0"
start "" http://localhost:8765
python serve.py --reseau
pause
