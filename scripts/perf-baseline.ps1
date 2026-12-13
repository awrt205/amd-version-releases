<#
.SYNOPSIS
  AMD+ Performance Baseline & Regression Sampler (GPUI Optimization Standard).

.DESCRIPTION
  Samples CPU (% of 1 core) and Private RAM (MB) of AMD+.exe and its WebView2/sidecar
  child processes over a configurable window (default 20s) and appends/writes a
  Markdown report into docs/perf/<YYYY-MM-DD>-<Tag>.md.

.EXAMPLE
  .\scripts\perf-baseline.ps1 -Scenario idle -Tag baseline
  .\scripts\perf-baseline.ps1 -Scenario minimized -Tag group-b -DurationSec 20
#>
param(
    [ValidateSet('idle', 'minimized', 'scroll', 'custom')]
    [string]$Scenario = 'idle',
    [string]$Tag = 'baseline',
    [int]$DurationSec = 20,
    [string]$ProcessName = 'AMD+'
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$OutDir = Join-Path $RepoRoot 'docs\perf'
if (-not (Test-Path $OutDir)) {
    New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

$dateStr = Get-Date -Format 'yyyy-MM-dd'
$outFile = Join-Path $OutDir "$dateStr-$Tag.md"

function Get-AmdProcessTree {
    param([string]$RootName)

    $allCim = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue
    if (-not $allCim) { return @() }

    $byParent = @{}
    $byPid = @{}
    foreach ($p in $allCim) {
        $byPid[[int]$p.ProcessId] = $p
        $ppid = [int]$p.ParentProcessId
        if (-not $byParent.ContainsKey($ppid)) {
            $byParent[$ppid] = New-Object System.Collections.Generic.List[object]
        }
        $byParent[$ppid].Add($p)
    }

    $roots = @($allCim | Where-Object {
        $_.Name -ieq "$RootName.exe" -or $_.Name -ieq 'amdpit-tools.exe'
    })
    if ($roots.Count -eq 0) {
        return @()
    }

    $visited = New-Object 'System.Collections.Generic.HashSet[int]'
    $queue = New-Object 'System.Collections.Generic.Queue[int]'
    foreach ($r in $roots) {
        $pidVal = [int]$r.ProcessId
        if ($visited.Add($pidVal)) { $queue.Enqueue($pidVal) }
    }

    while ($queue.Count -gt 0) {
        $cur = $queue.Dequeue()
        if ($byParent.ContainsKey($cur)) {
            foreach ($child in $byParent[$cur]) {
                $cpid = [int]$child.ProcessId
                if ($visited.Add($cpid)) { $queue.Enqueue($cpid) }
            }
        }
    }

    # Also include WebView2 processes associated with AMD+ user-data-dir if reparented
    foreach ($p in $allCim) {
        if ($p.Name -ieq 'msedgewebview2.exe' -and $p.CommandLine -and (
            $p.CommandLine -match 'com\.amdplus\.app' -or $p.CommandLine -match 'amdpit'
        )) {
            [void]$visited.Add([int]$p.ProcessId)
        }
    }

    $result = @()
    foreach ($procId in $visited) {
        if ($byPid.ContainsKey($procId)) {
            $result += $byPid[$procId]
        }
    }
    return $result
}

function Get-ProcessRole {
    param($CimProc)
    $name = [string]$CimProc.Name
    $cmd = [string]$CimProc.CommandLine
    if ($name -ieq 'AMD+.exe' -or $name -ieq 'amdpit-tools.exe') { return 'AMD+ (Rust Host)' }
    if ($name -ieq 'amdpit-native.exe') { return 'amdpit-native (GPUI)' }
    if ($name -ieq 'msedgewebview2.exe') {
        if ($cmd -match '--type=gpu-process') { return 'WebView2 GPU process' }
        if ($cmd -match '--type=renderer') { return 'WebView2 renderer' }
        if ($cmd -match '--type=utility') { return 'WebView2 utility' }
        if ($cmd -match '--type=crashpad-handler') { return 'WebView2 crashpad' }
        return 'WebView2 browser'
    }
    return "Sidecar ($name)"
}

function Capture-Sample {
    param([object[]]$CimProcs)
    $map = @{}
    foreach ($cp in $CimProcs) {
        $pidVal = [int]$cp.ProcessId
        try {
            $p = Get-Process -Id $pidVal -ErrorAction Stop
            $cpuSec = [double]$p.TotalProcessorTime.TotalSeconds
            $privMb = [math]::Round(($p.PrivateMemorySize64 / 1MB), 1)
            $wsMb = [math]::Round(($p.WorkingSet64 / 1MB), 1)
            $map[$pidVal] = [PSCustomObject]@{
                Pid     = $pidVal
                Name    = $cp.Name
                Role    = Get-ProcessRole -CimProc $cp
                CpuSec  = $cpuSec
                PrivMb  = $privMb
                WsMb    = $wsMb
            }
        } catch {
            # Process exited between CIM enumeration and Get-Process
        }
    }
    return $map
}

$initialTree = Get-AmdProcessTree -RootName $ProcessName
if ($initialTree.Count -eq 0) {
    Write-Error "Khong tim thay tien trinh $ProcessName.exe dang chay. Hay mo AMD+.exe truoc khi do."
    exit 1
}

Write-Host "[perf-baseline] Scenario=$Scenario | Tag=$Tag | Duration=${DurationSec}s | Procs=$($initialTree.Count)"
$startTime = [DateTime]::UtcNow
$startSnap = Capture-Sample -CimProcs $initialTree

Start-Sleep -Seconds $DurationSec

$endTree = Get-AmdProcessTree -RootName $ProcessName
$endTime = [DateTime]::UtcNow
$endSnap = Capture-Sample -CimProcs $endTree
$elapsedSec = [math]::Max(0.1, ($endTime - $startTime).TotalSeconds)

$roleAgg = @{}
foreach ($kv in $endSnap.GetEnumerator()) {
    $pidVal = $kv.Key
    $endRec = $kv.Value
    $startCpu = if ($startSnap.ContainsKey($pidVal)) { $startSnap[$pidVal].CpuSec } else { 0.0 }
    $deltaCpu = [math]::Max(0.0, $endRec.CpuSec - $startCpu)
    $cpuPctOneCore = ($deltaCpu / $elapsedSec) * 100.0

    $role = $endRec.Role
    if (-not $roleAgg.ContainsKey($role)) {
        $roleAgg[$role] = [PSCustomObject]@{
            Role   = $role
            Count  = 0
            CpuPct = 0.0
            PrivMb = 0.0
            WsMb   = 0.0
        }
    }
    $roleAgg[$role].Count += 1
    $roleAgg[$role].CpuPct += $cpuPctOneCore
    $roleAgg[$role].PrivMb += $endRec.PrivMb
    $roleAgg[$role].WsMb += $endRec.WsMb
}

$rows = $roleAgg.Values | Sort-Object -Property CpuPct -Descending
$totalCpu = ($rows | Measure-Object -Property CpuPct -Sum).Sum
$totalPriv = ($rows | Measure-Object -Property PrivMb -Sum).Sum
$totalWs = ($rows | Measure-Object -Property WsMb -Sum).Sum

$tsLocal = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
$lines = New-Object System.Collections.Generic.List[string]
if (-not (Test-Path $outFile)) {
    $lines.Add("# AMD+ Perf Report - $dateStr ($Tag)")
    $lines.Add('')
}
$lines.Add("## Scenario: ``$Scenario`` ($tsLocal, $([math]::Round($elapsedSec, 1))s)")
$lines.Add('')
$lines.Add('| Nhom tien trinh | So luong | CPU (% 1 nhan) | RAM rieng (MB) | Working Set (MB) |')
$lines.Add('|---|---:|---:|---:|---:|')
foreach ($r in $rows) {
    $lines.Add("| $($r.Role) | $($r.Count) | $([math]::Round($r.CpuPct, 2))% | $([math]::Round($r.PrivMb, 1)) MB | $([math]::Round($r.WsMb, 1)) MB |")
}
$lines.Add("| **Tong** | **$($endSnap.Count)** | **$([math]::Round($totalCpu, 2))%** | **$([math]::Round($totalPriv, 1)) MB** | **$([math]::Round($totalWs, 1)) MB** |")
$lines.Add('')

$content = ($lines -join "`n") + "`n"
Add-Content -Path $outFile -Value $content -Encoding UTF8

Write-Host ""
Write-Host $content
Write-Host "[perf-baseline] Saved to: $outFile"
