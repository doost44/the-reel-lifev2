@echo off
setlocal
title Reel Life - Current Exhibit
echo Opening the current Reel Life build from "%~dp0"
python "%~dp0rebuild\tools\launch_exhibit.py" %*
if errorlevel 1 (
    if /I not "%~1"=="--check" pause
    exit /b 1
)
