@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
set "NODE_BIN=node.exe"
if exist "%~dp0runtime\node.exe" set "NODE_BIN=%~dp0runtime\node.exe"
"%NODE_BIN%" server\index.mjs --desktop
if errorlevel 1 pause
popd
endlocal
