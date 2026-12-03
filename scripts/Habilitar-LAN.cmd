@echo off
powershell.exe -NoProfile -File "%~dp0enable-lan-access.ps1"
if errorlevel 1 pause
