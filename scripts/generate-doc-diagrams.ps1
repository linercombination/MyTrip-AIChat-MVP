$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

$repoRoot = Split-Path -Parent $PSScriptRoot
$assetDir = Join-Path $repoRoot 'docs\流式接口\assets'

if (-not (Test-Path -LiteralPath $assetDir)) {
  New-Item -ItemType Directory -Path $assetDir | Out-Null
}

function New-DiagramCanvas {
  param(
    [int]$Width,
    [int]$Height,
    [string]$OutputPath
  )

  $bitmap = New-Object System.Drawing.Bitmap $Width, $Height
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $graphics.Clear([System.Drawing.Color]::FromArgb(250, 250, 252))

  return @{
    Bitmap = $bitmap
    Graphics = $graphics
    OutputPath = $OutputPath
  }
}

function Save-DiagramCanvas {
  param($Canvas)

  $Canvas.Bitmap.Save($Canvas.OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $Canvas.Graphics.Dispose()
  $Canvas.Bitmap.Dispose()
}

function Draw-RoundedBox {
  param(
    [System.Drawing.Graphics]$Graphics,
    [int]$X,
    [int]$Y,
    [int]$Width,
    [int]$Height,
    [string]$Title,
    [string[]]$Lines,
    [System.Drawing.Color]$FillColor,
    [System.Drawing.Color]$BorderColor
  )

  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $radius = 20
  $diameter = $radius * 2

  $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
  $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
  $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()

  $brush = New-Object System.Drawing.SolidBrush $FillColor
  $pen = New-Object System.Drawing.Pen $BorderColor, 3
  $titleBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(24, 24, 27))
  $textBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(63, 63, 70))
  $titleFont = New-Object System.Drawing.Font 'Segoe UI', 18, ([System.Drawing.FontStyle]::Bold)
  $textFont = New-Object System.Drawing.Font 'Segoe UI', 11

  $Graphics.FillPath($brush, $path)
  $Graphics.DrawPath($pen, $path)
  $Graphics.DrawString($Title, $titleFont, $titleBrush, [float]($X + 18), [float]($Y + 16))

  $offsetY = $Y + 54
  foreach ($line in $Lines) {
    $Graphics.DrawString("- $line", $textFont, $textBrush, [float]($X + 18), [float]$offsetY)
    $offsetY += 24
  }

  $brush.Dispose()
  $pen.Dispose()
  $titleBrush.Dispose()
  $textBrush.Dispose()
  $titleFont.Dispose()
  $textFont.Dispose()
  $path.Dispose()
}

function Draw-Arrow {
  param(
    [System.Drawing.Graphics]$Graphics,
    [int]$X1,
    [int]$Y1,
    [int]$X2,
    [int]$Y2,
    [string]$Label
  )

  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(82, 82, 91)), 3
  $pen.CustomEndCap = New-Object System.Drawing.Drawing2D.AdjustableArrowCap 6, 8
  $labelBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(82, 82, 91))
  $labelFont = New-Object System.Drawing.Font 'Segoe UI', 10

  $Graphics.DrawLine($pen, $X1, $Y1, $X2, $Y2)

  if ($Label) {
    $labelX = [math]::Min($X1, $X2) + [math]::Abs($X2 - $X1) / 2 - 70
    $labelY = [math]::Min($Y1, $Y2) + [math]::Abs($Y2 - $Y1) / 2 - 20
    $Graphics.DrawString($Label, $labelFont, $labelBrush, [float]$labelX, [float]$labelY)
  }

  $pen.Dispose()
  $labelBrush.Dispose()
  $labelFont.Dispose()
}

function Draw-Title {
  param(
    [System.Drawing.Graphics]$Graphics,
    [string]$Text,
    [string]$SubText
  )

  $titleBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(17, 24, 39))
  $subBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(75, 85, 99))
  $titleFont = New-Object System.Drawing.Font 'Segoe UI', 28, ([System.Drawing.FontStyle]::Bold)
  $subFont = New-Object System.Drawing.Font 'Segoe UI', 12

  $Graphics.DrawString($Text, $titleFont, $titleBrush, 60.0, 40.0)
  $Graphics.DrawString($SubText, $subFont, $subBrush, 64.0, 88.0)

  $titleBrush.Dispose()
  $subBrush.Dispose()
  $titleFont.Dispose()
  $subFont.Dispose()
}

function New-ArchitectureDiagram {
  $canvas = New-DiagramCanvas -Width 1800 -Height 1080 -OutputPath (Join-Path $assetDir 'architecture.png')
  $g = $canvas.Graphics

  Draw-Title -Graphics $g -Text 'AI Streaming Architecture' -SubText 'Frontend owns UX. Backend owns security, protocol, and model access.'

  Draw-RoundedBox -Graphics $g -X 70 -Y 180 -Width 320 -Height 260 -Title 'User / Browser' -Lines @(
    'Type a message or click a prompt card',
    'Read markdown output',
    'Switch light or dark theme',
    'Stop the stream manually'
  ) -FillColor ([System.Drawing.Color]::FromArgb(232, 245, 233)) -BorderColor ([System.Drawing.Color]::FromArgb(76, 175, 80))

  Draw-RoundedBox -Graphics $g -X 450 -Y 150 -Width 380 -Height 320 -Title 'Web App (React + Vite)' -Lines @(
    'Zustand stores sessionId, settings, and message map',
    'fetch + ReadableStream + TextDecoder consume SSE',
    'react-markdown renders rich output',
    'react-virtuoso virtualizes long chat lists',
    'Web Worker handles token count and context window'
  ) -FillColor ([System.Drawing.Color]::FromArgb(227, 242, 253)) -BorderColor ([System.Drawing.Color]::FromArgb(33, 150, 243))

  Draw-RoundedBox -Graphics $g -X 900 -Y 150 -Width 380 -Height 320 -Title 'Node SSE Gateway' -Lines @(
    'Load env and runtime settings',
    'Clean request body and normalize data',
    'Create or validate sessionId',
    'Handle CORS, OPTIONS, health, and mock',
    'Retry, map errors, and emit SSE events'
  ) -FillColor ([System.Drawing.Color]::FromArgb(255, 243, 224)) -BorderColor ([System.Drawing.Color]::FromArgb(255, 152, 0))

  Draw-RoundedBox -Graphics $g -X 1340 -Y 180 -Width 320 -Height 260 -Title 'Gemini API' -Lines @(
    'Receive chat input from the server',
    'Return real model chunks',
    'Server converts them into standard SSE'
  ) -FillColor ([System.Drawing.Color]::FromArgb(243, 229, 245)) -BorderColor ([System.Drawing.Color]::FromArgb(156, 39, 176))

  Draw-RoundedBox -Graphics $g -X 450 -Y 560 -Width 380 -Height 250 -Title 'Frontend Layers' -Lines @(
    'components: UI rendering',
    'hooks: chat controller',
    'services: stream, typewriter, context window',
    'worker: token compute and trimming'
  ) -FillColor ([System.Drawing.Color]::FromArgb(245, 245, 245)) -BorderColor ([System.Drawing.Color]::FromArgb(113, 113, 122))

  Draw-RoundedBox -Graphics $g -X 900 -Y 560 -Width 380 -Height 250 -Title 'Backend Layers' -Lines @(
    'entry: route and server bootstrap',
    'services: gemini, mock, stream logic',
    'utils: http, env, normalize, helpers',
    'All outputs become SSE events'
  ) -FillColor ([System.Drawing.Color]::FromArgb(245, 245, 245)) -BorderColor ([System.Drawing.Color]::FromArgb(113, 113, 122))

  Draw-Arrow -Graphics $g -X1 390 -Y1 300 -X2 450 -Y2 300 -Label 'input'
  Draw-Arrow -Graphics $g -X1 830 -Y1 300 -X2 900 -Y2 300 -Label 'POST /api/chat'
  Draw-Arrow -Graphics $g -X1 1280 -Y1 300 -X2 1340 -Y2 300 -Label 'model request'
  Draw-Arrow -Graphics $g -X1 1340 -Y1 350 -X2 1280 -Y2 350 -Label 'stream chunks'
  Draw-Arrow -Graphics $g -X1 900 -Y1 350 -X2 830 -Y2 350 -Label 'SSE events'
  Draw-Arrow -Graphics $g -X1 450 -Y1 350 -X2 390 -Y2 350 -Label 'typed output'
  Draw-Arrow -Graphics $g -X1 640 -Y1 470 -X2 640 -Y2 560 -Label 'split'
  Draw-Arrow -Graphics $g -X1 1090 -Y1 470 -X2 1090 -Y2 560 -Label 'split'

  Save-DiagramCanvas -Canvas $canvas
}

function New-RuntimeFlowDiagram {
  $canvas = New-DiagramCanvas -Width 1800 -Height 1180 -OutputPath (Join-Path $assetDir 'runtime-flow.png')
  $g = $canvas.Graphics

  Draw-Title -Graphics $g -Text 'AI Chat Runtime Flow' -SubText 'One request from input, trimming, transport, parsing, retry, and final render.'

  Draw-RoundedBox -Graphics $g -X 80 -Y 180 -Width 250 -Height 170 -Title '1. User input' -Lines @(
    'Type a message',
    'Click send',
    'Or choose a prompt card'
  ) -FillColor ([System.Drawing.Color]::FromArgb(232, 245, 233)) -BorderColor ([System.Drawing.Color]::FromArgb(76, 175, 80))

  Draw-RoundedBox -Graphics $g -X 400 -Y 180 -Width 320 -Height 200 -Title '2. Frontend prep' -Lines @(
    'Append user message',
    'Create assistant placeholder',
    'Ask worker to count tokens',
    'Trim history with a sliding window'
  ) -FillColor ([System.Drawing.Color]::FromArgb(227, 242, 253)) -BorderColor ([System.Drawing.Color]::FromArgb(33, 150, 243))

  Draw-RoundedBox -Graphics $g -X 790 -Y 180 -Width 330 -Height 200 -Title '3. Open request' -Lines @(
    'fetch POST /api/chat',
    'Send messages, sessionId, and model',
    'Create AbortController',
    'Prepare retry settings'
  ) -FillColor ([System.Drawing.Color]::FromArgb(227, 242, 253)) -BorderColor ([System.Drawing.Color]::FromArgb(33, 150, 243))

  Draw-RoundedBox -Graphics $g -X 1190 -Y 180 -Width 320 -Height 200 -Title '4. Server cleanup' -Lines @(
    'Read body',
    'Normalize messages, config, sessionId',
    'Handle CORS, OPTIONS, health',
    'Write SSE headers'
  ) -FillColor ([System.Drawing.Color]::FromArgb(255, 243, 224)) -BorderColor ([System.Drawing.Color]::FromArgb(255, 152, 0))

  Draw-RoundedBox -Graphics $g -X 1190 -Y 460 -Width 320 -Height 200 -Title '5. Model stream' -Lines @(
    'Read API key and model from env or settings',
    'Forward request to Gemini or mock',
    'Receive upstream chunks',
    'Convert them to internal SSE events'
  ) -FillColor ([System.Drawing.Color]::FromArgb(243, 229, 245)) -BorderColor ([System.Drawing.Color]::FromArgb(156, 39, 176))

  Draw-RoundedBox -Graphics $g -X 790 -Y 460 -Width 330 -Height 220 -Title '6. Parse SSE' -Lines @(
    'Read ReadableStream chunk by chunk',
    'Decode bytes with TextDecoder',
    'Accumulate half packets in buffer',
    'Split events on blank lines',
    'Handle session, message, done, and error'
  ) -FillColor ([System.Drawing.Color]::FromArgb(227, 242, 253)) -BorderColor ([System.Drawing.Color]::FromArgb(33, 150, 243))

  Draw-RoundedBox -Graphics $g -X 400 -Y 470 -Width 320 -Height 210 -Title '7. Typewriter render' -Lines @(
    'Write chunks into the sink',
    'Throttle state updates',
    'Keep long lists stable in Virtuoso',
    'Render markdown in real time'
  ) -FillColor ([System.Drawing.Color]::FromArgb(245, 245, 245)) -BorderColor ([System.Drawing.Color]::FromArgb(113, 113, 122))

  Draw-RoundedBox -Graphics $g -X 80 -Y 470 -Width 250 -Height 210 -Title '8. User sees output' -Lines @(
    'Text appears progressively',
    'Copy code or list blocks',
    'Stop manually at any time',
    'Continue to the next round'
  ) -FillColor ([System.Drawing.Color]::FromArgb(232, 245, 233)) -BorderColor ([System.Drawing.Color]::FromArgb(76, 175, 80))

  Draw-RoundedBox -Graphics $g -X 400 -Y 790 -Width 320 -Height 180 -Title '9. Retry path' -Lines @(
    'Retry on weak network or 5xx',
    'Use exponential backoff with jitter',
    'Stop after max retry count'
  ) -FillColor ([System.Drawing.Color]::FromArgb(255, 235, 238)) -BorderColor ([System.Drawing.Color]::FromArgb(244, 67, 54))

  Draw-RoundedBox -Graphics $g -X 790 -Y 790 -Width 330 -Height 180 -Title '10. Finish path' -Lines @(
    'Receive done event',
    'Flush remaining buffered text',
    'Update connection state',
    'Keep sessionId for the next turn'
  ) -FillColor ([System.Drawing.Color]::FromArgb(232, 245, 233)) -BorderColor ([System.Drawing.Color]::FromArgb(76, 175, 80))

  Draw-Arrow -Graphics $g -X1 330 -Y1 265 -X2 400 -Y2 265 -Label ''
  Draw-Arrow -Graphics $g -X1 720 -Y1 280 -X2 790 -Y2 280 -Label ''
  Draw-Arrow -Graphics $g -X1 1120 -Y1 280 -X2 1190 -Y2 280 -Label ''
  Draw-Arrow -Graphics $g -X1 1350 -Y1 380 -X2 1350 -Y2 460 -Label ''
  Draw-Arrow -Graphics $g -X1 1190 -Y1 570 -X2 1120 -Y2 570 -Label 'message chunk'
  Draw-Arrow -Graphics $g -X1 790 -Y1 570 -X2 720 -Y2 570 -Label 'write text'
  Draw-Arrow -Graphics $g -X1 400 -Y1 575 -X2 330 -Y2 575 -Label 'render'
  Draw-Arrow -Graphics $g -X1 555 -Y1 680 -X2 555 -Y2 790 -Label 'fail'
  Draw-Arrow -Graphics $g -X1 955 -Y1 680 -X2 955 -Y2 790 -Label 'done'

  Save-DiagramCanvas -Canvas $canvas
}

New-ArchitectureDiagram
New-RuntimeFlowDiagram

Write-Host 'Generated architecture.png and runtime-flow.png.'
