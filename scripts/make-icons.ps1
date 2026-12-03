# Draws icons/icon-192.png and icons/icon-512.png (same design as icons/icon.svg).
# Usage: powershell -ExecutionPolicy Bypass -File scripts\make-icons.ps1
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot

function RoundRect([System.Drawing.Drawing2D.GraphicsPath]$p, [float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
}

foreach ($size in 192, 512) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.ScaleTransform($size / 512, $size / 512)

  # Full-bleed background so the icon also works as "maskable" on Android.
  $g.Clear([System.Drawing.ColorTranslator]::FromHtml('#c1502e'))

  $back = New-Object System.Drawing.Drawing2D.GraphicsPath
  RoundRect $back 150 118 232 300 34
  $m = New-Object System.Drawing.Drawing2D.Matrix
  $m.RotateAt(10, (New-Object System.Drawing.PointF 266, 268))
  $back.Transform($m)
  $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#f4d9cc'))), $back)

  $front = New-Object System.Drawing.Drawing2D.GraphicsPath
  RoundRect $front 130 104 232 300 34
  $m2 = New-Object System.Drawing.Drawing2D.Matrix
  $m2.RotateAt(-6, (New-Object System.Drawing.PointF 246, 254))
  $front.Transform($m2)
  $g.FillPath([System.Drawing.Brushes]::White, $front)

  $tick = New-Object System.Drawing.Drawing2D.GraphicsPath
  $tick.AddLines([System.Drawing.PointF[]]@((New-Object System.Drawing.PointF 206, 262), (New-Object System.Drawing.PointF 240, 296), (New-Object System.Drawing.PointF 310, 216)))
  $tick.Transform($m2)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.ColorTranslator]::FromHtml('#2f7d4f')), 30
  $pen.StartCap = 'Round'; $pen.EndCap = 'Round'; $pen.LineJoin = 'Round'
  $g.DrawPath($pen, $tick)

  $bmp.Save((Join-Path $root "icons\icon-$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
Write-Output 'Icons written.'
