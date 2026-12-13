@echo off
setlocal EnableDelayedExpansion
title OmniDownloader - IDM-Style One-Click Setup

echo ======================================================================
echo   OMNIDOWNLOADER - INTERNET DOWNLOAD MANAGER (IDM) INTEGRATION SETUP
echo ======================================================================
echo.

set "APP_DIR=%~dp0"
set "EXE_PATH=%APP_DIR%release\OmniDownloader-win32-x64\OmniDownloader.exe"
set "EXT_DIR=%APP_DIR%browser-extension"

echo [1/3] Registering 'omnidl://' Windows URL Protocol...
reg add "HKCU\Software\Classes\omnidl" /ve /t REG_SZ /d "URL:OmniDownloader Protocol" /f >nul
reg add "HKCU\Software\Classes\omnidl" /v "URL Protocol" /t REG_SZ /d "" /f >nul
reg add "HKCU\Software\Classes\omnidl\shell\open\command" /ve /t REG_SZ /d "\"!EXE_PATH!\" \"%%1\"" /f >nul
echo       Successfully registered omnidl:// protocol in Windows registry!
echo.

echo [2/3] Copying browser extension path to clipboard...
echo|set /p="!EXT_DIR!" | clip
echo       Extension folder copied to clipboard!
echo.

echo [3/3] Opening extension managers for Chrome, Brave, Edge, and Firefox...
start "" chrome "chrome://extensions" 2>nul
start "" brave "brave://extensions" 2>nul
start "" msedge "edge://extensions" 2>nul
start "" firefox "about:debugging#/runtime/this-firefox" 2>nul
explorer "!EXT_DIR!"
echo.

echo ======================================================================
echo   QUICK ACTIVATION FOR ALL BROWSERS:
echo ======================================================================
echo   Chrome / Brave / Edge:
echo     1. Turn ON "Developer mode" (top right).
echo     2. Click "Load unpacked" (top left).
echo     3. Paste into folder bar (Ctrl+V) and select "browser-extension".
echo.
echo   Firefox:
echo     1. Click "Load Temporary Add-on..."
echo     2. Select: !APP_DIR!firefox-extension\manifest.json
echo ======================================================================
echo.

echo Starting OmniDownloader in background...
start "" "!EXE_PATH!"

echo.
pause
