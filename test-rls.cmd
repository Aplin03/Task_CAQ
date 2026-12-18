@echo off
REM Nguoi la cam anon key thi thay duoc gi? Xem test\README.md.
setlocal
set PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe
if not exist "%PY%" set PY=python
"%PY%" "%~dp0test\test_rls_anon.py"
endlocal
