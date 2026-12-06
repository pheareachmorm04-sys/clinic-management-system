param(
    [Parameter(Mandatory = $true)]
    [string]$ImagePath,
    [int]$MaxPages = 15
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
})[0]

function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    if (-not $netTask.Wait(20000)) { throw "WinRT OCR timed out" }
    $netTask.Result
}

function AwaitAction($WinRtAction) {
    $netTask = $asTaskAction.Invoke($null, @($WinRtAction))
    if (-not $netTask.Wait(20000)) { throw "WinRT action timed out" }
}

function ExtractWordsFromStream($stream, $engine) {
    $stream.Seek(0)
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $words = @()
    foreach ($line in $result.Lines) {
        foreach ($w in $line.Words) {
            $words += [PSCustomObject]@{
                t = $w.Text
                x = [Math]::Round($w.BoundingRect.X, 1)
                y = [Math]::Round($w.BoundingRect.Y, 1)
                w = [Math]::Round($w.BoundingRect.Width, 1)
                h = [Math]::Round($w.BoundingRect.Height, 1)
            }
        }
    }
    return ,$words
}

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (-not $engine) {
    $lang = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]::new("en-US")
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
}

$fullPath = (Resolve-Path $ImagePath).Path
$bytes = [System.IO.File]::ReadAllBytes($fullPath)
$memStream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
$netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForWrite($memStream)
$netStream.Write($bytes, 0, $bytes.Length)
$netStream.Flush()
$memStream.Seek(0)

if ($fullPath.ToLower().EndsWith(".pdf")) {
    $null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
    $null = [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType = WindowsRuntime]
    $pdfDoc = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromStreamAsync($memStream)) ([Windows.Data.Pdf.PdfDocument])
    $totalPages = [int]$pdfDoc.PageCount
    $limit = [Math]::Min($totalPages, $MaxPages)
    $pages = @()
    for ($i = 0; $i -lt $limit; $i++) {
        $page = $pdfDoc.GetPage([uint32]$i)
        try {
            $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
            $opts.DestinationWidth = [uint32][Math]::Min(1800, [Math]::Max(1200, [Math]::Round($page.Size.Width * 2)))
            $pageStream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
            try {
                AwaitAction ($page.RenderToStreamAsync($pageStream, $opts))
                $wList = ExtractWordsFromStream $pageStream $engine
                $pages += [PSCustomObject]@{ page = ($i + 1); words = $wList }
            } finally {
                $pageStream.Dispose()
            }
        } finally {
            $page.Dispose()
        }
    }
    @{ pageCount = $totalPages; pages = $pages } | ConvertTo-Json -Depth 5 -Compress
} else {
    $words = ExtractWordsFromStream $memStream $engine
    $words | ConvertTo-Json -Compress
}
