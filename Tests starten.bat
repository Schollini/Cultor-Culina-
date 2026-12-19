@echo off
chcp 65001 >nul
title Culina-Tests
cd /d "%~dp0"
node tools\test.mjs
echo.
pause
