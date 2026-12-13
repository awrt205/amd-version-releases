# So sánh hai bản sao tĩnh. Chỉ in đường dẫn tương đối, không in giá trị JSON.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Left,
    [Parameter(Mandatory)][string]$Right,
    [string[]]$IgnoreKeys = @()
)

$ErrorActionPreference = 'Stop'
$IgnoreKeys = @($IgnoreKeys -split ',' | ForEach-Object { $_.Trim() })
$sqlite = Get-Command -Name sqlite3 -CommandType Application -ErrorAction SilentlyContinue |
    Select-Object -First 1

function Get-DataIndex([string]$Directory) {
    $root = Get-Item -LiteralPath $Directory -Force
    if (-not $root.PSIsContainer) { throw 'Cần đường dẫn thư mục.' }
    $prefix = $root.FullName.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    $index = @{}
    foreach ($file in Get-ChildItem -LiteralPath $root.FullName -File -Recurse -Force) {
        $index.Add($file.FullName.Substring($prefix.Length), $file)
    }
    return $index
}

function Read-JsonValue([string]$Text) {
    # Preserve null, top-level arrays and case-sensitive object keys on Windows PowerShell.
    if ($PSVersionTable.PSVersion.Major -lt 6) {
        Add-Type -AssemblyName System.Web.Extensions
        $parser = [System.Web.Script.Serialization.JavaScriptSerializer]::new()
        $parser.MaxJsonLength = [int]::MaxValue
        $parser.RecursionLimit = 512
        return ,$parser.DeserializeObject($Text)
    }
    $options = @{ AsHashtable = $true; NoEnumerate = $true }
    if ((Get-Command ConvertFrom-Json).Parameters.ContainsKey('DateKind')) { $options.DateKind = 'String' }
    return ,(ConvertFrom-Json -InputObject $Text @options)
}

function Test-IgnoredKey([string]$Key) {
    # At phân biệt hoa thường để giữ các khóa như state, data và path.
    return ($Key -match 'time' -or $Key.Contains('At') -or $IgnoreKeys -contains $Key)
}

function Test-JsonEqual($A, $B) {
    if ($null -eq $A -or $null -eq $B) { return ($null -eq $A -and $null -eq $B) }
    if ($A -is [Collections.IDictionary]) {
        if ($B -isnot [Collections.IDictionary]) { return $false }
        foreach ($key in $A.psbase.Keys) {
            if (Test-IgnoredKey $key) { continue }
            if (-not $B.ContainsKey($key) -or -not (Test-JsonEqual $A[$key] $B[$key])) { return $false }
        }
        foreach ($key in $B.psbase.Keys) {
            if (-not $A.ContainsKey($key) -and -not (Test-IgnoredKey $key)) { return $false }
        }
        return $true
    }
    if ($A -is [array]) {
        if ($B -isnot [array] -or $A.Length -ne $B.Length) { return $false }
        for ($i = 0; $i -lt $A.Length; $i++) {
            if (-not (Test-JsonEqual $A[$i] $B[$i])) { return $false }
        }
        return $true
    }
    if ($A -is [string] -or $B -is [string] -or $A -is [bool] -or $B -is [bool]) {
        return [object]::Equals($A, $B)
    }
    return ($B -is [ValueType] -and $A -eq $B)
}

function Invoke-SqliteRead([string]$Uri, [string]$Query) {
    $emptyInit = if ([IO.Path]::DirectorySeparatorChar -eq '\') { 'NUL' } else { '/dev/null' }
    $result = & $sqlite.Source -batch -bail -readonly -init $emptyInit $Uri $Query
    if ($LASTEXITCODE -ne 0) { throw 'Không truy vấn được SQLite.' }
    return $result
}

function Get-TableCounts([string]$FilePath) {
    # immutable keeps SQLite from creating -wal/-shm files in the snapshots.
    $uri = ([uri]$FilePath).AbsoluteUri + '?mode=ro&immutable=1'
    $tables = Invoke-SqliteRead $uri "SELECT hex(name) FROM sqlite_master WHERE type='table' ORDER BY name;"
    foreach ($hex in $tables) {
        $bytes = for ($i = 0; $i -lt $hex.Length; $i += 2) {
            [Convert]::ToByte($hex.Substring($i, 2), 16)
        }
        $name = [Text.Encoding]::UTF8.GetString([byte[]]$bytes).Replace("'", "''")
        $count = Invoke-SqliteRead $uri "SELECT count(*) FROM '$name';"
        if ($count -notmatch '^\d+$') { throw 'Số dòng SQLite không hợp lệ.' }
        "$hex=$count"
    }
}

try {
    $aFiles = Get-DataIndex $Left
    $bFiles = Get-DataIndex $Right
    $names = @(@($aFiles.Keys) + @($bFiles.Keys) | Sort-Object -Unique)
    $diffs = 0
    $jsonCount = 0
    $dbCount = 0
    foreach ($name in $names) {
        $a = $aFiles[$name]
        $b = $bFiles[$name]
        $reason = $null
        if ($null -eq $a) { $reason = 'Chỉ có bên phải' }
        elseif ($null -eq $b) { $reason = 'Chỉ có bên trái' }
        elseif ($a.Extension -eq '.json') {
            $jsonCount++
            $first = [IO.File]::ReadAllText($a.FullName)
            $second = [IO.File]::ReadAllText($b.FullName)
            if (-not $first.Equals($second) -and
                -not (Test-JsonEqual (Read-JsonValue $first) (Read-JsonValue $second))) {
                $reason = 'Khác nội dung JSON'
            }
        }
        elseif ($a.Extension -eq '.sqlite') {
            $dbCount++
            if ($null -eq $sqlite) {
                if ($dbCount -eq 1) { Write-Warning 'Không có sqlite3 trong PATH, chỉ so kích thước tệp SQLite.' }
                if ($a.Length -ne $b.Length) { $reason = 'Khác kích thước SQLite' }
            }
            else {
                if ($aFiles["$name-wal"].Length -gt 0 -or $bFiles["$name-wal"].Length -gt 0) {
                    Write-Warning "Có WAL chưa gộp, chỉ so bản SQLite chính ở chế độ bất biến — $name"
                }
                $first = (Get-TableCounts $a.FullName) -join ','
                $second = (Get-TableCounts $b.FullName) -join ','
                if ($first -cne $second) { $reason = 'Khác danh sách bảng hoặc số dòng SQLite' }
            }
        }
        if ($reason) {
            Write-Output "$reason — $name"
            $diffs++
        }
    }
    Write-Output "Đã đối chiếu $($names.Count) đường dẫn, $jsonCount tệp JSON, $dbCount tệp SQLite. Khác biệt: $diffs."
    if ($diffs -gt 0) { exit 1 }
    exit 0
}
catch {
    Write-Warning "Không thể hoàn tất so sánh. Kiểm tra đường dẫn, quyền đọc và định dạng tệp ($name)."
    exit 1
}
