@echo off
REM Chay bo kiem thu giao dien. Xem test\README.md.
setlocal
set PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe
if not exist "%PY%" set PY=python
"%PY%" "%~dp0test\test_ui.py" "%~dp0."
endlocal
