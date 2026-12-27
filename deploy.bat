@echo off
title Deploy SCMS-Bihar to Firebase Cloud
cd /d "%~dp0"

echo ========================================================
echo   SCMS-Bihar (Children Teaching Centre) - Cloud Deploy
echo ========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [INFO] Node.js installed nahi hai. Installing Node.js LTS via winget...
    winget install OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
    if errorlevel 1 (
        echo.
        echo [ERROR] Please install Node.js LTS manually from https://nodejs.org
        echo Uske baad is deploy.bat ko dubara chalayein.
        pause
        exit /b 1
    )
    echo.
    echo [INFO] Node.js install ho gaya! Is window ko band karke deploy.bat dubara double-click karein.
    pause
    exit /b 0
)

echo [Step 1/2] Firebase Login (pehli baar browser khulega - apni Gmail se Allow karein)...
call npx -y firebase-tools@latest login
if errorlevel 1 (
    echo [ERROR] Login fail hua. Dobara try karein.
    pause
    exit /b 1
)

echo.
echo [Step 2/2] Deploying Security Rules + Live Website to scms-bihar...
call npx -y firebase-tools@latest deploy --only firestore:rules,hosting --project scms-bihar
if errorlevel 1 (
    echo.
    echo [ERROR] Deploy fail hua. Upar ka error message chat mein paste kar dein.
    pause
    exit /b 1
)

echo.
echo ========================================================
echo   SUCCESS! Aapka app LIVE ho gaya hai:
echo   https://scms-bihar.web.app
echo   https://scms-bihar.firebaseapp.com
echo ========================================================
echo.
pause
