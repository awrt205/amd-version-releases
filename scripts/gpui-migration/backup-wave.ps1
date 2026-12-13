<#
.SYNOPSIS
  Sao lưu trước mỗi đợt chuyển đổi GPUI (mã nguồn + git + bản chạy được + dữ liệu người dùng).

.DESCRIPTION
  Tạo ..\amd+_backups\wave-<N>-<yyyyMMdd-HHmm>\ gồm:
    repo.zip        : mã nguồn (kèm .git), loại target*/node_modules/dist/app_v2.0.0/*.exe/*.pdb
    bin\            : AMD+.exe và AMD+ Native.exe hiện có (bản lùi chạy ngay)
    data.zip        : ~/.amdpit (loại logs, proxy-engine — có liệt kê trong manifest)
    SHA256SUMS.txt  : hash các tệp trên
    manifest.md     : thời điểm, commit, tag, kích thước
  Đồng thời tạo bản sao dữ liệu làm việc ..\amd+_testdata\wave-<N> (dùng cho test, KHÔNG test trên dữ liệu thật)
  và tag git gpui-wave-<N>-start nếu chưa có.

.EXAMPLE
  .\scripts\gpui-migration\backup-wave.ps1 -Wave 1
  .\scripts\gpui-migration\backup-wave.ps1 -Wave 6 -Label 6a -SkipData
#>
param(
    [Parameter(Mandatory = $true)][string]$Wave,
    [string]$Label = '',
    [switch]$SkipData,
    [switch]$SkipTestData
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Parent = Split-Path -Parent $RepoRoot
$Stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$Name = if ($Label) { "wave-$Wave-$Label-$Stamp" } else { "wave-$Wave-$Stamp" }
$Dest = Join-Path $Parent "amd+_backups\$Name"
$Staging = Join-Path $env:TEMP "amd-gpui-backup-$Stamp"
$DataDir = if ($env:AMDPIT_TOOLS_DATA_DIR) { $env:AMDPIT_TOOLS_DATA_DIR } else { Join-Path $env:USERPROFILE '.amdpit' }

New-Item -ItemType Directory -Force -Path $Dest, (Join-Path $Dest 'bin') | Out-Null
Write-Host "[backup] Đích: $Dest"

# 1. Git: tag mốc đầu đợt (không commit tự động: Claude commit sau khi rà diff).
Push-Location $RepoRoot
try {
    $Tag = if ($Label) { "gpui-wave-$Label-start" } else { "gpui-wave-$Wave-start" }
    $dirty = (git status --porcelain | Measure-Object).Count
    if ($dirty -gt 0) { Write-Warning "[backup] Cây làm việc còn $dirty thay đổi chưa commit — vẫn sao lưu nguyên trạng." }
    if (-not (git tag --list $Tag)) { git tag $Tag | Out-Null; Write-Host "[backup] Đã tạo tag $Tag" }
    $Commit = (git rev-parse --short HEAD).Trim()
} finally { Pop-Location }

# 2. Mã nguồn -> staging -> repo.zip
$RepoStage = Join-Path $Staging 'repo'
$xd = @('target', 'target-amd-build', 'target-agent-codex', 'target-agent-antigravity', 'node_modules', 'dist', 'app_v2.0.0', '.build')
& robocopy $RepoRoot $RepoStage /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 /XD @xd /XF *.exe *.pdb *.exe.gz | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy mã nguồn lỗi (mã $LASTEXITCODE)" }
$RepoZip = Join-Path $Dest 'repo.zip'
& tar -a -c -f $RepoZip -C $RepoStage .
if ($LASTEXITCODE -ne 0) { throw 'Nén repo.zip lỗi' }

# 3. Bản chạy được
foreach ($exe in @('AMD+.exe', 'AMD+ Native.exe')) {
    $p = Join-Path $RepoRoot $exe
    if (Test-Path $p) { Copy-Item $p (Join-Path $Dest "bin\$exe") }
}

# 4. Dữ liệu người dùng (chứa thông tin đăng nhập: chỉ lưu cục bộ, không chia sẻ)
$DataNote = 'bỏ qua (-SkipData)'
if (-not $SkipData -and (Test-Path $DataDir)) {
    $DataStage = Join-Path $Staging 'data'
    & robocopy $DataDir $DataStage /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 /XD logs proxy-engine | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy dữ liệu lỗi (mã $LASTEXITCODE)" }
    & tar -a -c -f (Join-Path $Dest 'data.zip') -C $DataStage .
    if ($LASTEXITCODE -ne 0) { throw 'Nén data.zip lỗi' }
    $DataNote = "$DataDir (loại: logs, proxy-engine)"
    if (-not $SkipTestData) {
        $TestData = Join-Path $Parent "amd+_testdata\wave-$Wave"
        if (Test-Path $TestData) { Write-Host "[backup] Bản sao test đã có: $TestData (giữ nguyên)" }
        else {
            & robocopy $DataStage $TestData /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
            if ($LASTEXITCODE -ge 8) { throw "Tạo bản sao test lỗi (mã $LASTEXITCODE)" }
            Write-Host "[backup] Bản sao dữ liệu test: $TestData"
        }
    }
}

# 5. Hash + manifest
$files = Get-ChildItem $Dest -Recurse -File | Where-Object { $_.Name -notin @('SHA256SUMS.txt', 'manifest.md') }
$sums = foreach ($f in $files) { '{0}  {1}' -f (Get-FileHash $f.FullName -Algorithm SHA256).Hash.ToLower(), $f.FullName.Substring($Dest.Length + 1) }
$sums | Set-Content -Encoding utf8 (Join-Path $Dest 'SHA256SUMS.txt')
$sizeRows = ($files | ForEach-Object { '| {0} | {1:N1} MB |' -f $_.FullName.Substring($Dest.Length + 1), ($_.Length / 1MB) }) -join "`n"
@"
# Backup $Name
- Thời điểm: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
- Commit: $Commit — Tag: $Tag — Thay đổi chưa commit: $dirty
- Dữ liệu: $DataNote

| Tệp | Kích thước |
|---|---|
$sizeRows
"@ | Set-Content -Encoding utf8 (Join-Path $Dest 'manifest.md')

Remove-Item -Recurse -Force $Staging
Write-Host "[backup] Xong: $Dest"
