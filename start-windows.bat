@echo off
title Hyderabad Realty Leads
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Download the LTS version from https://nodejs.org, install it, then run this file again. & start https://nodejs.org & pause & exit /b 1)
echo Installing (first run takes a minute)...
call npx --yes pnpm@10.18.0 install || (pause & exit /b 1)
echo Starting at http://localhost:3000 ...
start "" http://localhost:3000
call npx --yes pnpm@10.18.0 dev
pause
