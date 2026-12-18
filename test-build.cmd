@echo off
REM Kiem thu ban deploy (node build.js -> public/). Xem test\README.md.
setlocal
set PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe
if not exist "%PY%" set PY=python
"%PY%" "%~dp0test\test_build.py" "%~dp0."
endlocal
