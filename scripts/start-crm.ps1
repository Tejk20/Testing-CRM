param(
    [ValidateRange(15, 600)]
    [int]$StartupTimeoutSeconds = 180
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'
$python = Join-Path $backend '.venv/Scripts/python.exe'
$vite = Join-Path $frontend 'node_modules/vite/bin/vite.js'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source
$npmRoot = & $npm root -g
if ($LASTEXITCODE -ne 0) { throw 'Could not find the npm global package directory.' }
$n8n = Join-Path $npmRoot 'n8n/bin/n8n'

foreach ($requirement in @(
    @{ Path = $python; Message = 'Set up the backend virtual environment using backend/README.md.' }
    @{ Path = $vite; Message = 'Run npm.cmd ci in frontend before starting the CRM.' }
    @{ Path = $n8n; Message = 'Install the supported n8n version described in workflows/n8n/README.md.' }
)) {
    if (!(Test-Path -LiteralPath $requirement.Path -PathType Leaf)) { throw $requirement.Message }
}

function Get-HttpStatus([string]$Url) {
    & curl.exe --silent --max-time 3 --output NUL --write-out '%{http_code}' $Url
}

function Start-LocalService($Service) {
    $connection = [System.Net.Sockets.TcpClient]::new()
    try {
        $listening = $connection.ConnectAsync(([uri]$Service.Url).Host, $Service.Port).Wait(500) -and $connection.Connected
    } catch {
        $listening = $false
    } finally {
        $connection.Dispose()
    }
    if ($listening) { return }

    Write-Host "Starting $($Service.Name)..."
    $Service.Process = Start-Process -FilePath $Service.Executable -ArgumentList $Service.Arguments -WorkingDirectory $Service.Directory -WindowStyle Hidden -PassThru
}

$env:VITE_API_BASE_URL = 'http://127.0.0.1:8012'
$env:VITE_N8N_EXCEL_EMAIL_FORM_URL = 'http://localhost:5678/form/crm-excel-email-campaign'
$env:N8N_LISTEN_ADDRESS = '127.0.0.1'
$env:N8N_HOST = 'localhost'
$env:N8N_PORT = '5678'
$services = @(
    @{ Name = 'Django'; Port = 8012; Url = 'http://127.0.0.1:8012/health/'; Executable = $python; Arguments = 'manage.py runserver 127.0.0.1:8012 --noreload'; Directory = $backend; Process = $null }
    @{ Name = 'CRM frontend'; Port = 5174; Url = 'http://localhost:5174/connect/login'; Executable = $node; Arguments = 'node_modules/vite/bin/vite.js --host localhost --port 5174 --strictPort'; Directory = $frontend; Process = $null }
    @{ Name = 'Legacy CRM link redirect'; Port = 5175; Url = 'http://127.0.0.1:5175/connect/login'; ReadyStatus = '307'; Executable = $node; Arguments = 'node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5175 --strictPort'; Directory = $frontend; Process = $null }
    @{ Name = 'Customer enquiry form'; Port = 5176; Url = 'http://127.0.0.1:5176/'; Executable = $node; Arguments = 'node_modules/vite/bin/vite.js ../customer-enquiry --host 127.0.0.1 --port 5176 --strictPort'; Directory = $frontend; Process = $null }
    @{ Name = 'n8n'; Port = 5678; Url = 'http://localhost:5678/healthz/readiness'; Executable = $node; Arguments = ('"' + $n8n + '" start'); Directory = $root; Process = $null }
)
foreach ($service in $services) { Start-LocalService $service }

$deadline = [DateTime]::UtcNow.AddSeconds($StartupTimeoutSeconds)
$pending = $services
do {
    $pending = @($pending | Where-Object {
        $readyStatus = if ($_.ReadyStatus) { $_.ReadyStatus } else { '200' }
        if ((Get-HttpStatus $_.Url) -eq $readyStatus) { return $false }
        if ($_.Process -and $_.Process.HasExited) { throw "$($_.Name) stopped during startup. Check its local setup and port $($_.Port)." }
        return $true
    })
    if ($pending.Count -gt 0) { Start-Sleep -Seconds 2 }
} while ($pending.Count -gt 0 -and [DateTime]::UtcNow -lt $deadline)

if ($pending.Count -gt 0) { throw "Services did not become ready: $($pending.Name -join ', ')." }
Write-Host 'CRM sign-in: http://localhost:5174/connect/login'
Write-Host 'Customer enquiry form: http://127.0.0.1:5176/'
Write-Host 'n8n editor:  http://localhost:5678'
$formStatus = Get-HttpStatus $env:VITE_N8N_EXCEL_EMAIL_FORM_URL
if ($formStatus -notin @('200', '302', '303', '307', '308')) {
    throw "n8n is running but the campaign form returned HTTP $formStatus. Import and publish the campaign workflow using workflows/n8n/README.md."
}
Write-Host 'Excel campaign form is reachable. Submit the workbook in n8n to trigger the workflow.'
