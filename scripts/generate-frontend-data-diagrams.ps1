$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

$repoRoot = Split-Path -Parent $PSScriptRoot
$docsRoot = Join-Path $repoRoot 'docs'
$docDir = Get-ChildItem -LiteralPath $docsRoot -Directory |
  Where-Object { (Get-ChildItem -LiteralPath $_.FullName -Filter '01-*.md' -File | Select-Object -First 1) } |
  Sort-Object LastWriteTime -Descending |
  Select-Object -ExpandProperty FullName -First 1

if (-not $docDir) {
  throw 'Target docs directory was not found.'
}

$assetDir = Join-Path $docDir 'assets'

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
  $graphics.Clear([System.Drawing.Color]::FromArgb(248, 250, 252))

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

function Draw-Title {
  param(
    [System.Drawing.Graphics]$Graphics,
    [string]$Text,
    [string]$SubText
  )

  $titleBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(15, 23, 42))
  $subBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(71, 85, 105))
  $titleFont = New-Object System.Drawing.Font 'Segoe UI', 28, ([System.Drawing.FontStyle]::Bold)
  $subFont = New-Object System.Drawing.Font 'Segoe UI', 12

  $Graphics.DrawString($Text, $titleFont, $titleBrush, 56.0, 34.0)
  $Graphics.DrawString($SubText, $subFont, $subBrush, 60.0, 84.0)

  $titleBrush.Dispose()
  $subBrush.Dispose()
  $titleFont.Dispose()
  $subFont.Dispose()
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
  $radius = 22
  $diameter = $radius * 2

  $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
  $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
  $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()

  $fillBrush = New-Object System.Drawing.SolidBrush $FillColor
  $borderPen = New-Object System.Drawing.Pen $BorderColor, 3
  $titleBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(15, 23, 42))
  $textBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(51, 65, 85))
  $titleFont = New-Object System.Drawing.Font 'Segoe UI', 18, ([System.Drawing.FontStyle]::Bold)
  $textFont = New-Object System.Drawing.Font 'Segoe UI', 10.5

  $Graphics.FillPath($fillBrush, $path)
  $Graphics.DrawPath($borderPen, $path)
  $Graphics.DrawString($Title, $titleFont, $titleBrush, [float]($X + 18), [float]($Y + 14))

  $offsetY = $Y + 52
  foreach ($line in $Lines) {
    $Graphics.DrawString("- $line", $textFont, $textBrush, [float]($X + 18), [float]$offsetY)
    $offsetY += 22
  }

  $fillBrush.Dispose()
  $borderPen.Dispose()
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

  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(71, 85, 105)), 3
  $pen.CustomEndCap = New-Object System.Drawing.Drawing2D.AdjustableArrowCap 6, 8
  $labelBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(71, 85, 105))
  $labelFont = New-Object System.Drawing.Font 'Segoe UI', 10

  $Graphics.DrawLine($pen, $X1, $Y1, $X2, $Y2)

  if ($Label) {
    $labelX = [math]::Min($X1, $X2) + ([math]::Abs($X2 - $X1) / 2) - 58
    $labelY = [math]::Min($Y1, $Y2) + ([math]::Abs($Y2 - $Y1) / 2) - 18
    $Graphics.DrawString($Label, $labelFont, $labelBrush, [float]$labelX, [float]$labelY)
  }

  $pen.Dispose()
  $labelBrush.Dispose()
  $labelFont.Dispose()
}

function New-ArchitectureDiagram {
  $canvas = New-DiagramCanvas -Width 1840 -Height 1120 -OutputPath (Join-Path $assetDir 'architecture.png')
  $g = $canvas.Graphics

  Draw-Title -Graphics $g -Text 'Frontend Data Architecture' -SubText 'Controller, store, worker, SSE transport, and render pipeline.'

  Draw-RoundedBox -Graphics $g -X 72 -Y 164 -Width 310 -Height 252 -Title 'User Input' -Lines @(
    'Type prompt in ChatComposer',
    'Press Enter or click Send',
    'Stop current response manually',
    'Read markdown and code blocks'
  ) -FillColor ([System.Drawing.Color]::FromArgb(236, 253, 245)) -BorderColor ([System.Drawing.Color]::FromArgb(34, 197, 94))

  Draw-RoundedBox -Graphics $g -X 438 -Y 138 -Width 360 -Height 300 -Title 'UI Components' -Lines @(
    'App wires page-level dependencies',
    'ChatHeader shows connection state',
    'ChatComposer owns prompt input',
    'MessageList renders long virtual list',
    'MarkdownMessage parses rich content'
  ) -FillColor ([System.Drawing.Color]::FromArgb(239, 246, 255)) -BorderColor ([System.Drawing.Color]::FromArgb(59, 130, 246))

  Draw-RoundedBox -Graphics $g -X 852 -Y 138 -Width 334 -Height 300 -Title 'Controller Layer' -Lines @(
    'useChatController orchestrates flow',
    'sendMessage prepares request lifecycle',
    'stopStreaming aborts request and queue',
    'runDemoPrompt triggers demo path'
  ) -FillColor ([System.Drawing.Color]::FromArgb(255, 247, 237)) -BorderColor ([System.Drawing.Color]::FromArgb(249, 115, 22))

  Draw-RoundedBox -Graphics $g -X 1240 -Y 138 -Width 328 -Height 300 -Title 'Store Layer' -Lines @(
    'useAppStore keeps messageMap',
    'messageOrder stores render order',
    'sessionId retryMeta runtimeSettings',
    'patchMessage updates assistant text'
  ) -FillColor ([System.Drawing.Color]::FromArgb(245, 243, 255)) -BorderColor ([System.Drawing.Color]::FromArgb(139, 92, 246))

  Draw-RoundedBox -Graphics $g -X 440 -Y 540 -Width 364 -Height 280 -Title 'Service Layer' -Lines @(
    'contextWindow posts tasks to worker',
    'streamPostSse does POST and SSE parse',
    'typewriterSink smooths local flush rate',
    'AbortController supports manual stop'
  ) -FillColor ([System.Drawing.Color]::FromArgb(241, 245, 249)) -BorderColor ([System.Drawing.Color]::FromArgb(100, 116, 139))

  Draw-RoundedBox -Graphics $g -X 852 -Y 540 -Width 334 -Height 280 -Title 'Worker Layer' -Lines @(
    'Count tokens in contextWindow.worker',
    'Trim oversized single messages',
    'Slide recent history into budget',
    'Keep CPU work off the main thread'
  ) -FillColor ([System.Drawing.Color]::FromArgb(254, 249, 195)) -BorderColor ([System.Drawing.Color]::FromArgb(234, 179, 8))

  Draw-RoundedBox -Graphics $g -X 1240 -Y 540 -Width 328 -Height 280 -Title 'Transport Boundary' -Lines @(
    'POST /api/chat with messages',
    'Accept text/event-stream',
    'Consume session message and DONE',
    'Map retry state back into the UI'
  ) -FillColor ([System.Drawing.Color]::FromArgb(254, 242, 242)) -BorderColor ([System.Drawing.Color]::FromArgb(239, 68, 68))

  Draw-RoundedBox -Graphics $g -X 1598 -Y 248 -Width 184 -Height 220 -Title 'Server' -Lines @(
    'Returns SSE events',
    'May send sessionId first',
    'Streams assistant tokens'
  ) -FillColor ([System.Drawing.Color]::FromArgb(250, 245, 255)) -BorderColor ([System.Drawing.Color]::FromArgb(168, 85, 247))

  Draw-Arrow -Graphics $g -X1 382 -Y1 286 -X2 438 -Y2 286 -Label 'input'
  Draw-Arrow -Graphics $g -X1 798 -Y1 286 -X2 852 -Y2 286 -Label 'props'
  Draw-Arrow -Graphics $g -X1 1186 -Y1 286 -X2 1240 -Y2 286 -Label 'read write'
  Draw-Arrow -Graphics $g -X1 1020 -Y1 438 -X2 1020 -Y2 540 -Label 'services'
  Draw-Arrow -Graphics $g -X1 1240 -Y1 680 -X2 1186 -Y2 680 -Label 'store update'
  Draw-Arrow -Graphics $g -X1 804 -Y1 680 -X2 852 -Y2 680 -Label 'worker task'
  Draw-Arrow -Graphics $g -X1 1568 -Y1 680 -X2 1598 -Y2 680 -Label 'POST SSE'
  Draw-Arrow -Graphics $g -X1 1598 -Y1 720 -X2 1568 -Y2 720 -Label 'events'
  Draw-Arrow -Graphics $g -X1 620 -Y1 540 -X2 620 -Y2 438 -Label 'render'

  Save-DiagramCanvas -Canvas $canvas
}

function New-RuntimeFlowDiagram {
  $canvas = New-DiagramCanvas -Width 1840 -Height 1260 -OutputPath (Join-Path $assetDir 'runtime-flow.png')
  $g = $canvas.Graphics

  Draw-Title -Graphics $g -Text 'Frontend Runtime Flow' -SubText 'One message from prompt entry, context trim, SSE parse, typewriter flush, to final render.'

  Draw-RoundedBox -Graphics $g -X 80 -Y 170 -Width 246 -Height 166 -Title '1. Prompt input' -Lines @(
    'User types in ChatComposer',
    'Press Enter or click Send',
    'Empty prompt exits early'
  ) -FillColor ([System.Drawing.Color]::FromArgb(236, 253, 245)) -BorderColor ([System.Drawing.Color]::FromArgb(34, 197, 94))

  Draw-RoundedBox -Graphics $g -X 380 -Y 170 -Width 314 -Height 206 -Title '2. sendMessage guard' -Lines @(
    'Read current composerValue',
    'Block concurrent stream requests',
    'Build fullHistory from latest store',
    'Create user and assistant ids'
  ) -FillColor ([System.Drawing.Color]::FromArgb(255, 247, 237)) -BorderColor ([System.Drawing.Color]::FromArgb(249, 115, 22))

  Draw-RoundedBox -Graphics $g -X 748 -Y 170 -Width 326 -Height 206 -Title '3. Build context' -Lines @(
    'Post build task to worker',
    'Count tokens and trim long content',
    'Slide recent history into budget',
    'Return messages and token meta'
  ) -FillColor ([System.Drawing.Color]::FromArgb(254, 249, 195)) -BorderColor ([System.Drawing.Color]::FromArgb(234, 179, 8))

  Draw-RoundedBox -Graphics $g -X 1128 -Y 170 -Width 326 -Height 230 -Title '4. Prime local state' -Lines @(
    'Append user and assistant placeholder',
    'Assistant starts as pending',
    'Clear composer and set streaming',
    'Create AbortController and sink',
    'Set connectionState to connecting'
  ) -FillColor ([System.Drawing.Color]::FromArgb(239, 246, 255)) -BorderColor ([System.Drawing.Color]::FromArgb(59, 130, 246))

  Draw-RoundedBox -Graphics $g -X 1508 -Y 170 -Width 248 -Height 230 -Title '5. Open request' -Lines @(
    'streamPostSse sends POST /api/chat',
    'Body carries messages and sessionId',
    'Accept text/event-stream',
    'Prepare retry backoff options'
  ) -FillColor ([System.Drawing.Color]::FromArgb(254, 242, 242)) -BorderColor ([System.Drawing.Color]::FromArgb(239, 68, 68))

  Draw-RoundedBox -Graphics $g -X 1508 -Y 492 -Width 248 -Height 214 -Title '6. Parse SSE' -Lines @(
    'reader.read pulls byte chunks',
    'TextDecoder decodes incrementally',
    'buffer handles partial packets',
    'Parse session message and DONE'
  ) -FillColor ([System.Drawing.Color]::FromArgb(254, 242, 242)) -BorderColor ([System.Drawing.Color]::FromArgb(239, 68, 68))

  Draw-RoundedBox -Graphics $g -X 1128 -Y 492 -Width 326 -Height 214 -Title '7. Lifecycle callbacks' -Lines @(
    'onOpen marks streaming state',
    'onSession stores sessionId',
    'onRetry exposes retryMeta',
    'onToken pushes token to sink'
  ) -FillColor ([System.Drawing.Color]::FromArgb(239, 246, 255)) -BorderColor ([System.Drawing.Color]::FromArgb(59, 130, 246))

  Draw-RoundedBox -Graphics $g -X 748 -Y 492 -Width 326 -Height 214 -Title '8. Typewriter flush' -Lines @(
    'Queue incoming token chunks',
    'Flush one chunk every delayMs',
    'patchMessage grows assistant text',
    'Assistant state becomes streaming'
  ) -FillColor ([System.Drawing.Color]::FromArgb(241, 245, 249)) -BorderColor ([System.Drawing.Color]::FromArgb(100, 116, 139))

  Draw-RoundedBox -Graphics $g -X 380 -Y 492 -Width 314 -Height 214 -Title '9. Render update' -Lines @(
    'MessageList reads fresh messages',
    'Virtuoso keeps list stable',
    'MarkdownMessage re-renders rich text',
    'Copy affordances remain available'
  ) -FillColor ([System.Drawing.Color]::FromArgb(236, 253, 245)) -BorderColor ([System.Drawing.Color]::FromArgb(34, 197, 94))

  Draw-RoundedBox -Graphics $g -X 80 -Y 492 -Width 246 -Height 214 -Title '10. User sees result' -Lines @(
    'Assistant text grows gradually',
    'Header reflects connection state',
    'Viewport follows the latest item',
    'User may stop at any time'
  ) -FillColor ([System.Drawing.Color]::FromArgb(236, 253, 245)) -BorderColor ([System.Drawing.Color]::FromArgb(34, 197, 94))

  Draw-RoundedBox -Graphics $g -X 460 -Y 824 -Width 336 -Height 184 -Title '11. Complete path' -Lines @(
    'DONE ends consumeSseStream',
    'drain waits for queued chunks',
    'Assistant state becomes done',
    'connectionState returns to idle'
  ) -FillColor ([System.Drawing.Color]::FromArgb(236, 253, 245)) -BorderColor ([System.Drawing.Color]::FromArgb(34, 197, 94))

  Draw-RoundedBox -Graphics $g -X 1042 -Y 824 -Width 336 -Height 184 -Title '12. Abort or error path' -Lines @(
    'AbortError maps to aborted',
    'Normal error maps to error state',
    'clear removes local queued writes',
    'finally releases refs and flags'
  ) -FillColor ([System.Drawing.Color]::FromArgb(254, 242, 242)) -BorderColor ([System.Drawing.Color]::FromArgb(239, 68, 68))

  Draw-Arrow -Graphics $g -X1 326 -Y1 254 -X2 380 -Y2 254 -Label ''
  Draw-Arrow -Graphics $g -X1 694 -Y1 270 -X2 748 -Y2 270 -Label ''
  Draw-Arrow -Graphics $g -X1 1074 -Y1 270 -X2 1128 -Y2 270 -Label ''
  Draw-Arrow -Graphics $g -X1 1454 -Y1 286 -X2 1508 -Y2 286 -Label ''
  Draw-Arrow -Graphics $g -X1 1632 -Y1 400 -X2 1632 -Y2 492 -Label 'SSE'
  Draw-Arrow -Graphics $g -X1 1508 -Y1 598 -X2 1454 -Y2 598 -Label 'events'
  Draw-Arrow -Graphics $g -X1 1128 -Y1 598 -X2 1074 -Y2 598 -Label 'push'
  Draw-Arrow -Graphics $g -X1 748 -Y1 598 -X2 694 -Y2 598 -Label 'patch'
  Draw-Arrow -Graphics $g -X1 380 -Y1 598 -X2 326 -Y2 598 -Label 'render'
  Draw-Arrow -Graphics $g -X1 880 -Y1 706 -X2 628 -Y2 824 -Label 'done'
  Draw-Arrow -Graphics $g -X1 1272 -Y1 706 -X2 1210 -Y2 824 -Label 'abort error'

  Save-DiagramCanvas -Canvas $canvas
}

New-ArchitectureDiagram
New-RuntimeFlowDiagram

Write-Host 'Generated frontend data processing diagrams.'
