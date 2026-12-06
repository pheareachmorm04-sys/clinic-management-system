param(
    [Parameter(Mandatory = $true)]
    [string]$PdfPath,
    [Parameter(Mandatory = $true)]
    [string]$OutDir,
    [int]$MaxPages = 10
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
})[0]

function AwaitOp($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    if (-not $netTask.Wait(20000)) { throw "WinRT PDF operation timed out" }
    $netTask.Result
}

function AwaitAction($WinRtAction) {
    $netTask = $asTaskAction.Invoke($null, @($WinRtAction))
    if (-not $netTask.Wait(20000)) { throw "WinRT PDF render timed out" }
}

if (-not (Test-Path $OutDir)) {
    New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

$fullPath = (Resolve-Path $PdfPath).Path
$bytes = [System.IO.File]::ReadAllBytes($fullPath)
$memStream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
$netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForWrite($memStream)
$netStream.Write($bytes, 0, $bytes.Length)
$netStream.Flush()
$memStream.Seek(0)

$pdfDoc = AwaitOp ([Windows.Data.Pdf.PdfDocument]::LoadFromStreamAsync($memStream)) ([Windows.Data.Pdf.PdfDocument])
$totalPages = [int]$pdfDoc.PageCount
$limit = [Math]::Min($totalPages, $MaxPages)
$rendered = @()

for ($i = 0; $i -lt $limit; $i++) {
    $page = $pdfDoc.GetPage([uint32]$i)
    try {
        $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
        $targetW = [uint32][Math]::Min(1800, [Math]::Max(1200, [Math]::Round($page.Size.Width * 2)))
        $opts.DestinationWidth = $targetW
        $outStream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
        AwaitAction ($page.RenderToStreamAsync($outStream, $opts))
        $outStream.Seek(0)
        $readStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($outStream)
        $fileName = ("page_{0:D3}.png" -f ($i + 1))
        $destPath = Join-Path $OutDir $fileName
        $fs = [System.IO.File]::Create($destPath)
        try {
            $readStream.CopyTo($fs)
        } finally {
            $fs.Dispose()
            $readStream.Dispose()
            $outStream.Dispose()
        }
        $rendered += $fileName
    } finally {
        $page.Dispose()
    }
}

$memStream.Dispose()
@{ pageCount = $totalPages; rendered = $rendered } | ConvertTo-Json -Compress
