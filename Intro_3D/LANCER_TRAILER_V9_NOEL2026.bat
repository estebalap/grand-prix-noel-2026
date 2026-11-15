@echo off
rem Intro V9 "Ring" avec l'habillage optionnel noel2026 : planche de controle puis video 1080p60 sur la carte graphique.
rem A lancer depuis 00_Lab_Vision_2.0\Intro_3D ou depuis depot_github_2026\Intro_3D (le dossier v9_ring doit etre a cote).
rem Les sorties portent le suffixe _noel2026 : le film d'origine et ses references ne sont jamais ecrases.
setlocal
cd /d "%~dp0"
if not exist "%~dp0v9_ring\render_v9.py" (echo [ECHEC] v9_ring\render_v9.py introuvable a cote de ce fichier. Lancez d'abord SYNCHRONISER_DEPUIS_GITHUB.bat. & goto :fin)
if not exist "%~dp0v9_ring\da_noel2026_v9.js" (echo [ECHEC] v9_ring\da_noel2026_v9.js introuvable : le code de l'habillage n'est pas encore synchronise. & goto :fin)

where py >nul 2>nul
if errorlevel 1 (echo [ECHEC] Python introuvable : installez Python depuis https://www.python.org puis relancez. & goto :fin)
py -3 -c "import playwright" >nul 2>nul
if errorlevel 1 (
  echo Installation de Playwright ^(pilote Python seul : le rendu utilise votre Google Chrome^) ...
  py -3 -m pip install --user --upgrade playwright
  if errorlevel 1 (echo [ECHEC] installation de Playwright impossible. & goto :fin)
)
where ffmpeg >nul 2>nul
if errorlevel 1 (echo [ECHEC] ffmpeg introuvable dans le PATH : winget install --id Gyan.FFmpeg -e  puis rouvrez cette fenetre. & goto :fin)
if not exist "%~dp0v9_ring\audio\mix_v9.wav" echo ATTENTION : v9_ring\audio\mix_v9.wav absent, la video sera muette ^(lancez sound_v9.py d'abord^).

echo.
echo --- 1/2 : planche de controle stricte avec l'habillage noel2026
py -3 "%~dp0v9_ring\render_v9.py" --controle --gpu --da noel2026
if errorlevel 1 echo ATTENTION : la planche signale des rejets ou une difference de determinisme ^(voir sorties\controle_v9_noel2026.json a cote de v9_ring^).

echo.
echo --- 2/2 : video 1920x1080 a 60 images/s
py -3 "%~dp0v9_ring\render_v9.py" --video --gpu --largeur 1920 --fps 60 --da noel2026 --sortie Trailer_GP_Noel_V9_noel2026.mp4
if errorlevel 1 (echo [ECHEC] le rendu video s'est arrete en erreur. & goto :fin)
echo.
echo Termine : la planche et la video sont dans le dossier sorties, a cote de v9_ring.

:fin
echo.
pause
endlocal
