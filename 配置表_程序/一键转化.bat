@echo off
setlocal
cd /d "%~dp0"

set "RUNNER=%~dp0export-config.exe"
if not exist "%RUNNER%" (
    echo [ERROR] export-config.exe was not found.
    pause
    exit /b 1
)

"%RUNNER%"
set "CONVERT_EXIT_CODE=%ERRORLEVEL%"

if not "%CONVERT_EXIT_CODE%"=="0" (
    echo.
    echo [FAILED] Some configuration files could not be converted.
    pause
    exit /b %CONVERT_EXIT_CODE%
)

echo.
echo [DONE] JSON files were exported to "%~dp0gameConfig"
pause
