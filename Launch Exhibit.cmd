@echo off
python "%~dp0rebuild\tools\launch_exhibit.py"
if errorlevel 1 pause
