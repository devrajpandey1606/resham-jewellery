@echo off
title Resham shop
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\start.ps1" -Open
if errorlevel 1 pause
