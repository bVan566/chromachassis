@echo off
rem ChromaChassis: starts the local launcher (serve.ps1) in this folder and opens the player in your browser.
rem The execution-policy setting below applies to this one PowerShell window only; it changes nothing on your PC.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
