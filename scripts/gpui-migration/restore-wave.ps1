<#
.SYNOPSIS
  Khôi phục từ bản backup của một đợt GPUI.

.DESCRIPTION
  Mặc định KHÔNG ghi đè repo đang làm: giải nén repo.zip ra ..\amd+_restore\<tên backup>\ để kiểm tra.
  -GitReset  : đưa repo hiện tại về tag gpui-wave-<N>-start (git reset --hard; hỏi xác nhận).
  -RestoreData: giải nén data.zip đè lên ~/.amdpit (hỏi xác nhận; tự sao lưu dữ liệu hiện tại trước).

.EXAMPLE
  .\scripts\gpui-migration\restore-wave.ps1 -Wave 1
  .\scripts\gpui-migration\restore-wave.ps1 -Wave 1 -GitReset
#>
param(
    [Parameter(Mandatory = $true)][string]$Wave,
    [string]$Label = '',
    [switch]$GitReset,
    [switch]$RestoreData
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Parent = Split-Path -Parent $RepoRoot
$prefix = if ($Label) { "wave-$Wave-$Label-" } else { "wave-$Wave-" }
$backup = Get-ChildItem (Join-Path $Parent 'amd+_backups') -Directory |
    Where-Object { $_.Name.StartsWith($prefix) -and ($Label -or $_.Name -match "^wave-$Wave-\d{8}-\d{4}$") } |
    Sort-Object Name -Descending | Select-Object -First 1
if (-not $backup) { throw "Không tìm thấy backup cho đợt $Wave $Label" }
Write-Host "[restore] Dùng backup: $($backup.FullName)"

# Kiểm tra hash
Get-Content (Join-Path $backup.FullName 'SHA256SUMS.txt') | ForEach-Object {
    $hash, $rel = $_ -split '  ', 2
    $actual = (Get-FileHash (Join-Path $backup.FullName $rel) -Algorithm SHA256).Hash.ToLower()
    if ($actual -ne $hash) { throw "Sai hash: $rel" }
}
Write-Host '[restore] Hash khớp.'

$out = Join-Path $Parent "amd+_restore\$($backup.Name)"
if (-not (Test-Path $out)) {
    New-Item -ItemType Directory -Force -Path $out | Out-Null
    & tar -x -f (Join-Path $backup.FullName 'repo.zip') -C $out
    if ($LASTEXITCODE -ne 0) { throw 'Giải nén repo.zip lỗi' }
}
Write-Host "[restore] Mã nguồn đã giải nén tại: $out"

if ($GitReset) {
    $tag = if ($Label) { "gpui-wave-$Label-start" } else { "gpui-wave-$Wave-start" }
    $ans = Read-Host "Đưa repo về $tag bằng git reset --hard (mất thay đổi chưa commit)? Gõ YES để đồng ý"
    if ($ans -eq 'YES') {
        Push-Location $RepoRoot
        try { git stash push -u -m "truoc-restore-$tag" | Out-Null; git reset --hard $tag } finally { Pop-Location }
        Write-Host "[restore] Repo đã về $tag (thay đổi cũ nằm trong git stash)."
    }
}

if ($RestoreData) {
    $data = Join-Path $env:USERPROFILE '.amdpit'
    $ans = Read-Host "Ghi đè dữ liệu $data bằng data.zip của backup? Gõ YES để đồng ý"
    if ($ans -eq 'YES') {
        $safety = Join-Path $Parent "amd+_backups\truoc-restore-data-$(Get-Date -Format 'yyyyMMdd-HHmm').zip"
        & tar -a -c -f $safety -C $data .
        & tar -x -f (Join-Path $backup.FullName 'data.zip') -C $data
        if ($LASTEXITCODE -ne 0) { throw 'Giải nén data.zip lỗi' }
        Write-Host "[restore] Đã khôi phục dữ liệu (bản dữ liệu trước đó: $safety)."
    }
}
