$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

$venvPython = Join-Path $projectRoot '.venv\Scripts\python.exe'
if (Test-Path -LiteralPath $venvPython) {
    & $venvPython -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765 --reload
} else {
    $pythonCommand = Get-Command py -ErrorAction SilentlyContinue
    if ($pythonCommand) {
        py -3 -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765 --reload
    } else {
        python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765 --reload
    }
}
