#requires -Version 5.1
<##
Creates a local self-signed Authenticode certificate (.pfx) ONLY for testing the
signing pipeline on the developer machine.
WARNING: Self-signed certificates are NOT trusted on other users' PCs and will NOT
remove Windows SmartScreen warnings. For public distribution, obtain an OV/EV Code
Signing Certificate from a trusted CA or Microsoft Azure Trusted Signing.
##>
[CmdletBinding()]
param(
    [string]$OutPfx = '',
    [string]$Password = 'AMDPlusDevSign2026!',
    [string]$Subject = 'CN=AMD Plus Local Dev Signing'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($OutPfx)) {
    $scriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
    $OutPfx = Join-Path $scriptDir 'amd-plus-dev.pfx'
}

# X.500 treats unescaped '+' as a multi-valued RDN delimiter
$safeSubject = $Subject -replace '(?<!\\)\+', '\+'

$cert = New-SelfSignedCertificate `
    -Type CodeSigningCert `
    -Subject $safeSubject `
    -KeyAlgorithm RSA `
    -KeyLength 3072 `
    -HashAlgorithm SHA256 `
    -NotAfter (Get-Date).AddYears(2) `
    -CertStoreLocation 'Cert:\CurrentUser\My'

$secPass = ConvertTo-SecureString -String $Password -Force -AsPlainText
Export-PfxCertificate -Cert $cert -FilePath $OutPfx -Password $secPass | Out-Null

Write-Host "[OK] Created local dev code-signing certificate:"
Write-Host "  Subject    : $($cert.Subject)"
Write-Host "  Thumbprint : $($cert.Thumbprint)"
Write-Host "  PFX Path   : $OutPfx"
Write-Host "  Note       : Self-signed certificate is for local pipeline verification ONLY."
