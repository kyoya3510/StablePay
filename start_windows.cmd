@echo off
setlocal
pushd "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto :missing
where npm >nul 2>nul
if errorlevel 1 goto :missing
node -e "const v=process.versions.node.split('.').map(Number); process.exit(v[0]>22 || v[0]===22 && v[1]>=13 ? 0:1)"
if errorlevel 1 goto :missing
if exist "node_modules\ganache\package.json" goto :launch
echo Preparing dependencies for the local EVM...
call npm ci --ignore-scripts --no-fund --no-audit
if errorlevel 1 goto :fail
:launch
echo When the server is ready, visit http://127.0.0.1:3000
call npm start
if errorlevel 1 goto :fail
goto :end
:missing
echo Install Node.js 22.16 or 24 with npm, or open docs\StablePay_Demo.html offline.
goto :end
:fail
echo Startup failed. See README.md or open docs\StablePay_Demo.html for offline playback.
:end
popd
pause
