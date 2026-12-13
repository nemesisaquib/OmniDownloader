@echo off
echo ========================================================
echo   OmniDownloader All-Browsers Extension Setup
echo ========================================================
echo.
echo 1. Copying Chromium extension path to clipboard...
echo|set /p="%~dp0browser-extension" | clip
echo    Path copied: %~dp0browser-extension
echo.
echo 2. Opening extension manager in installed browsers...
start "" chrome "chrome://extensions" 2>nul
start "" brave "brave://extensions" 2>nul
start "" msedge "edge://extensions" 2>nul
start "" firefox "about:debugging#/runtime/this-firefox" 2>nul
echo.
echo ========================================================
echo   HOW TO ENABLE IN EACH BROWSER:
echo ========================================================
echo   Chrome / Brave / Edge:
echo     a) Turn ON "Developer mode" (top right)
echo     b) Click "Load unpacked"
echo     c) Paste path (Ctrl+V) and press Enter
echo.
echo   Firefox:
echo     a) Click "Load Temporary Add-on..."
echo     b) Select: %~dp0firefox-extension\manifest.json
echo ========================================================
pause
