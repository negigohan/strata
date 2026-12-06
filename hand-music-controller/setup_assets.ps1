$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$models = Join-Path $root "assets\models"
$sf = Join-Path $root "assets\soundfont"
New-Item -ItemType Directory -Force -Path $models, $sf | Out-Null

curl.exe -L -s -o (Join-Path $models "hand_landmarker.task") `
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"
curl.exe -L -s -o (Join-Path $sf "GeneralUser-GS.sf2") `
  "https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/main/GeneralUser-GS.sf2"

Write-Host "assets downloaded:"
Get-ChildItem -Recurse (Join-Path $root "assets") | Where-Object { -not $_.PSIsContainer } | Select-Object FullName, Length
