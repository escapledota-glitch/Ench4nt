@echo off
chcp 65001 >nul
title 444 Kino - hadmaltai video
cd /d "%~dp0..\.."
node --no-warnings toolsurn-subsurn.mjs %*
echo.
pause
