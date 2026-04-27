$ErrorActionPreference = 'Stop'

$edgePath = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$repoRoot = Split-Path -Parent $PSScriptRoot
$docsRoot = Join-Path $repoRoot 'docs'
$assetDir = Get-ChildItem -LiteralPath $docsRoot -Recurse -Directory |
  Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'architecture.svg') } |
  Select-Object -ExpandProperty FullName -First 1

if (-not (Test-Path -LiteralPath $assetDir)) {
  throw "Asset directory was not found: $assetDir"
}

if (-not (Test-Path -LiteralPath $edgePath)) {
  throw "Edge executable was not found: $edgePath"
}

$jobs = @(
  @{
    SvgPath = (Join-Path $assetDir 'architecture.svg')
    PngPath = (Join-Path $assetDir 'architecture.png')
    Width = 1600
    Height = 980
    Url = 'file:///E:/openSourceProject/vlist/docs/%E6%B5%81%E5%BC%8F%E6%8E%A5%E5%8F%A3/assets/architecture.svg'
  },
  @{
    SvgPath = (Join-Path $assetDir 'runtime-flow.svg')
    PngPath = (Join-Path $assetDir 'runtime-flow.png')
    Width = 1680
    Height = 1260
    Url = 'file:///E:/openSourceProject/vlist/docs/%E6%B5%81%E5%BC%8F%E6%8E%A5%E5%8F%A3/assets/runtime-flow.svg'
  }
)

foreach ($job in $jobs) {
  if (-not (Test-Path -LiteralPath $job.SvgPath)) {
    throw "SVG file was not found: $($job.SvgPath)"
  }

  & $edgePath `
    --headless `
    --disable-gpu `
    --hide-scrollbars `
    "--window-size=$($job.Width),$($job.Height)" `
    "--screenshot=$($job.PngPath)" `
    $job.Url
}

Write-Host 'Exported PNG files from SVG sources.'
