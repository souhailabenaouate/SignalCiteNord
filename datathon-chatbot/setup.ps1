# SignalCiteNord chatbot - one-command setup (n8n in Docker)
Set-Location $PSScriptRoot

function Wait-N8n {
    Write-Host "Waiting for n8n to be ready (the first start can take a minute or two)..."
    for ($i = 0; $i -lt 90; $i++) {
        try {
            Invoke-WebRequest -Uri "http://localhost:5678/healthz/readiness" -UseBasicParsing -TimeoutSec 5 | Out-Null
            return
        } catch { Start-Sleep -Seconds 2 }
    }
    Write-Host "n8n did not become ready in time. Run 'docker compose logs n8n' to see why."
    exit 1
}

# 1. Create .env from the template on the first run
if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "Created .env. Open it, paste your NVIDIA_API_KEY, then run this script again."
    exit 0
}

# 2. Read .env
$vars = @{}
Get-Content ".env" | ForEach-Object {
    if ($_ -match '^\s*([^#=\s]+)\s*=\s*(.*)$') { $vars[$matches[1]] = $matches[2].Trim() }
}
$key = $vars["NVIDIA_API_KEY"]
if (-not $key -or $key -like "put_*") {
    Write-Host "NVIDIA_API_KEY is missing in .env. Fill it in and run this script again."
    exit 1
}

# 3. Generate the n8n encryption key automatically if it is still the placeholder
if ($vars["N8N_ENCRYPTION_KEY"] -like "put_*") {
    $rand = -join ((48..57 + 65..90 + 97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ })
    (Get-Content ".env") -replace '^N8N_ENCRYPTION_KEY=.*', "N8N_ENCRYPTION_KEY=$rand" | Set-Content ".env"
}

# 4. Start n8n and wait until it is fully ready (database migrated)
docker compose up -d
Wait-N8n

# 5. Import the NVIDIA credential (same ID and name the workflow expects)
$cred = @(@{ id = "PUm4HRiFbhiQVRw9"; name = "NVIDIA Nemotron account"; type = "nvidiaApi"; data = @{ apiKey = $key } })
ConvertTo-Json -InputObject $cred -Depth 5 | Set-Content "creds.tmp.json" -Encoding ascii
docker cp creds.tmp.json n8n:/tmp/creds.json
docker exec n8n n8n import:credentials --input=/tmp/creds.json
docker exec -u root n8n rm -f /tmp/creds.json
Remove-Item "creds.tmp.json" -ErrorAction SilentlyContinue

# 6. Import the 3 workflows (their IDs are kept, so the links between them survive)
docker exec -u root n8n rm -rf /tmp/workflows
docker cp workflows n8n:/tmp/workflows
docker exec n8n n8n import:workflow --separate --input=/tmp/workflows
docker exec -u root n8n rm -rf /tmp/workflows

# 7. Activate the workflows
foreach ($id in "gTI1OJTvKuXF4rKR", "rqmj47kqiCvmvxOM", "1JBWZSmq2KEN6ozB") {
    docker exec n8n n8n publish:workflow --id=$id
    if ($LASTEXITCODE -ne 0) { Write-Host "WARNING: could not activate workflow $id" }
}
docker compose restart n8n
Wait-N8n

Write-Host ""
Write-Host "Done. Open http://localhost:5678 and create the n8n owner account (first time only)."