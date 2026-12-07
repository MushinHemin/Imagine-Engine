@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0.." || exit /b 1
set "IMAGINE_NODE=node.exe"
where.exe node.exe >nul 2>&1
if errorlevel 1 (
    if exist ".tools\node-path.txt" (
        set /p "IMAGINE_NODE="<".tools\node-path.txt"
    ) else (
        echo Node.js 24 was not found. Install Node.js or add it to PATH. 1>&2
        popd
        exit /b 1
    )
)
"%IMAGINE_NODE%" scripts\control.mjs "%~1"
set "IMAGINE_EXIT=%ERRORLEVEL%"
popd
exit /b %IMAGINE_EXIT%
