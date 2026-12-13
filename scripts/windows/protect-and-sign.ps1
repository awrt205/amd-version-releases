#requires -Version 5.1
<##
AMD+ V2.0.0 Windows Binary Protection & Authenticode Signing Pipeline
- Phase A (optional): Wraps AMD+.exe with commercial VMProtect CLI or Themida CLI when configured.
- Phase B (optional/required): Signs AMD+.exe with Windows SDK signtool.exe (SHA-256 + RFC 3161 timestamp)
  using either a PFX file or a Certificate Store / USB EV Token thumbprint/subject, then verifies signature.
##>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$TargetExe,
    [string]$ConfigPath = '',
    [switch]$EnableProtect,
    [switch]$SkipProtect,
    [switch]$RequireProtect,
    [switch]$EnableSign,
    [switch]$SkipSign,
    [switch]$RequireSigned
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($ConfigPath)) {
    $scriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
    $ConfigPath = Join-Path $scriptDir 'signing.local.json'
}

if (-not (Test-Path -LiteralPath $TargetExe)) {
    throw "Target executable not found: $TargetExe"
}
$TargetExe = (Resolve-Path -LiteralPath $TargetExe).Path

# Load optional local config (gitignored)
$cfg = @{}
if (Test-Path -LiteralPath $ConfigPath) {
    $raw = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8
    $parsed = $raw | ConvertFrom-Json
    foreach ($p in $parsed.PSObject.Properties) {
        $cfg[$p.Name] = $p.Value
    }
    Write-Host "[SECURITY] Loaded local config: $ConfigPath"
}

function Get-Setting([string]$EnvName, [string]$CfgKey, [string]$Default = '') {
    $envVal = [Environment]::GetEnvironmentVariable($EnvName)
    if (-not [string]::IsNullOrWhiteSpace($envVal)) { return $envVal.Trim() }
    if ($cfg.ContainsKey($CfgKey) -and $null -ne $cfg[$CfgKey] -and -not [string]::IsNullOrWhiteSpace([string]$cfg[$CfgKey])) {
        return ([string]$cfg[$CfgKey]).Trim()
    }
    return $Default
}

function Find-SignTool {
    $configured = Get-Setting 'AMDPIT_SIGNTOOL_PATH' 'signtoolPath'
    if ($configured -and (Test-Path -LiteralPath $configured)) { return $configured }
    $cmd = Get-Command signtool.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\*\x64\signtool.exe' -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending
    if ($candidates) { return $candidates[0].FullName }
    return $null
}

function Find-VmProtectCli {
    $configured = Get-Setting 'AMDPIT_VMPROTECT_CLI' 'vmprotectCli'
    if ($configured -and (Test-Path -LiteralPath $configured)) { return $configured }
    foreach ($p in @(
        'C:\Program Files\VMProtect Ultimate\VMProtect_Con.exe',
        'C:\Program Files\VMProtect Professional\VMProtect_Con.exe',
        'C:\Program Files\VMProtect\VMProtect_Con.exe'
    )) {
        if (Test-Path -LiteralPath $p) { return $p }
    }
    return $null
}

function Find-ThemidaCli {
    $configured = Get-Setting 'AMDPIT_THEMIDA_CLI' 'themidaCli'
    if ($configured -and (Test-Path -LiteralPath $configured)) { return $configured }
    return $null
}

# =====================================================================
# Phase A: Native Binary Protection (VMProtect / Themida)
# =====================================================================
$doProtect = (-not $SkipProtect) -and ($EnableProtect -or $RequireProtect -or [bool](Get-Setting 'AMDPIT_VMPROTECT_CLI' 'vmprotectCli') -or [bool](Get-Setting 'AMDPIT_THEMIDA_CLI' 'themidaCli'))
if ($doProtect) {
    $vmpCli = Find-VmProtectCli
    $themidaCli = Find-ThemidaCli
    if ($vmpCli) {
        $vmpProject = Get-Setting 'AMDPIT_VMPROTECT_PROJECT' 'vmprotectProject'
        $protectedOut = "$TargetExe.vmp.exe"
        Remove-Item -LiteralPath $protectedOut -Force -ErrorAction SilentlyContinue
        $vmpArgs = @($TargetExe, $protectedOut)
        if ($vmpProject -and (Test-Path -LiteralPath $vmpProject)) {
            $vmpArgs += @('-pf', $vmpProject)
        }
        Write-Host "[PROTECT] Running VMProtect CLI: $vmpCli"
        & $vmpCli @vmpArgs
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $protectedOut)) {
            throw "VMProtect protection failed with exit code $LASTEXITCODE"
        }
        Move-Item -LiteralPath $protectedOut -Destination $TargetExe -Force
        Write-Host "[PROTECT] VMProtect applied successfully to $TargetExe"
    } elseif ($themidaCli) {
        $themidaProject = Get-Setting 'AMDPIT_THEMIDA_PROJECT' 'themidaProject'
        if (-not $themidaProject -or -not (Test-Path -LiteralPath $themidaProject)) {
            throw 'Themida requires a valid .tmd project file (AMDPIT_THEMIDA_PROJECT / themidaProject).'
        }
        $protectedOut = "$TargetExe.tmd.exe"
        Remove-Item -LiteralPath $protectedOut -Force -ErrorAction SilentlyContinue
        Write-Host "[PROTECT] Running Themida CLI: $themidaCli"
        & $themidaCli '/protect' $themidaProject '/inputfile' $TargetExe '/outputfile' $protectedOut
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $protectedOut)) {
            throw "Themida protection failed with exit code $LASTEXITCODE"
        }
        Move-Item -LiteralPath $protectedOut -Destination $TargetExe -Force
        Write-Host "[PROTECT] Themida applied successfully to $TargetExe"
    } else {
        $msg = '[PROTECT] VMProtect/Themida CLI not found on this machine; keeping built-in Rust hardening (/GUARD:CF + strip + /DEBUG:NONE + anti-debug + DLL hardening).'
        if ($RequireProtect) { throw $msg }
        Write-Host $msg
    }
} else {
    Write-Host '[PROTECT] Skipped external VMProtect/Themida wrapper (using built-in Rust hardening).'
}

# =====================================================================
# Phase B: Windows Authenticode Code Signing (signtool.exe)
# =====================================================================
$pfxPath = Get-Setting 'AMDPIT_SIGN_PFX' 'pfxPath'
$pfxPass = Get-Setting 'AMDPIT_SIGN_PFX_PASSWORD' 'pfxPassword'
$sha1Thumb = Get-Setting 'AMDPIT_SIGN_SHA1' 'certSha1'
$certSubject = Get-Setting 'AMDPIT_SIGN_SUBJECT' 'certSubject'
$timestampUrl = Get-Setting 'AMDPIT_TIMESTAMP_URL' 'timestampUrl' 'http://timestamp.digicert.com'
$fallbackTimestampUrl = 'http://timestamp.sectigo.com'
$allowSelfSigned = (Get-Setting 'AMDPIT_SIGN_ALLOW_SELF_SIGNED' 'allowSelfSigned' 'false').ToLowerInvariant() -eq 'true'

$hasSignCreds = (-not [string]::IsNullOrWhiteSpace($pfxPath)) -or (-not [string]::IsNullOrWhiteSpace($sha1Thumb)) -or (-not [string]::IsNullOrWhiteSpace($certSubject))
$doSign = (-not $SkipSign) -and ($EnableSign -or $RequireSigned -or $hasSignCreds)

if ($doSign) {
    if (-not $hasSignCreds) {
        $msg = '[SIGN] No code signing certificate configured (set AMDPIT_SIGN_PFX / AMDPIT_SIGN_SHA1 / AMDPIT_SIGN_SUBJECT or scripts/windows/signing.local.json).'
        if ($RequireSigned) { throw $msg }
        Write-Host $msg
        exit 0
    }

    $signTool = Find-SignTool
    if (-not $signTool) {
        throw 'signtool.exe not found. Install Windows 10/11 SDK or set AMDPIT_SIGNTOOL_PATH.'
    }
    Write-Host "[SIGN] Using signtool: $signTool"

    $baseArgs = @('sign', '/fd', 'SHA256', '/d', 'AMD+ V2.0.0')
    if ($pfxPath) {
        if (-not (Test-Path -LiteralPath $pfxPath)) {
            throw "Configured PFX certificate not found: $pfxPath"
        }
        $baseArgs += @('/f', $pfxPath)
        if ($pfxPass) {
            $baseArgs += @('/p', $pfxPass)
        }
    } elseif ($sha1Thumb) {
        $baseArgs += @('/sha1', $sha1Thumb)
    } else {
        $baseArgs += @('/n', $certSubject)
    }

    $signedOk = $false
    foreach ($ts in @($timestampUrl, $fallbackTimestampUrl)) {
        if ([string]::IsNullOrWhiteSpace($ts)) { continue }
        $signArgs = @($baseArgs + @('/tr', $ts, '/td', 'SHA256', $TargetExe))
        Write-Host "[SIGN] Signing with RFC 3161 timestamp: $ts"
        & $signTool @signArgs
        if ($LASTEXITCODE -eq 0) {
            $signedOk = $true
            break
        }
        Write-Host "[SIGN] Timestamp server $ts failed (exit=$LASTEXITCODE), trying fallback..."
    }

    if (-not $signedOk -and $allowSelfSigned) {
        Write-Host '[SIGN] Retrying local self-signed signature without external timestamp...'
        $signArgs = @($baseArgs + @($TargetExe))
        & $signTool @signArgs
        if ($LASTEXITCODE -eq 0) {
            $signedOk = $true
        }
    }

    if (-not $signedOk) {
        throw 'signtool.exe failed to sign the executable.'
    }

    # Verify signature
    $sig = Get-AuthenticodeSignature -LiteralPath $TargetExe
    Write-Host ("[SIGN] Signature Status : " + $sig.Status)
    if ($sig.SignerCertificate) {
        Write-Host ("[SIGN] Signer Subject   : " + $sig.SignerCertificate.Subject)
        Write-Host ("[SIGN] Signer Thumbprint: " + $sig.SignerCertificate.Thumbprint)
    }
    if ($sig.Status -eq 'Valid') {
        & $signTool verify /pa $TargetExe
        if ($LASTEXITCODE -ne 0) {
            throw "signtool verify /pa failed with exit code $LASTEXITCODE"
        }
        Write-Host '[SIGN] Authenticode signature verified (Trusted CA chain).'
    } elseif ($allowSelfSigned -and $sig.SignerCertificate -and $sig.Status -eq 'UnknownError') {
        Write-Host '[SIGN] Self-signed test signature attached (hash valid; import cert to Trusted Root only for local testing). For public release, use an OV/EV CA certificate or Azure Trusted Signing.'
    } else {
        throw ("Authenticode signature verification failed: status=" + $sig.Status + " (" + $sig.StatusMessage + ")")
    }
} else {
    Write-Host '[SIGN] Code signing skipped (no certificate configured or --skip-sign passed).'
}
