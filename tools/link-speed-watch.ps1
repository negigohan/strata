# リンク速度が 1000Mbps -> 100Mbps に落ちる瞬間を記録する
# 使い方: PowerShell で
#   powershell -ExecutionPolicy Bypass -File .\link-speed-watch.ps1
# 止めるときは Ctrl+C。記録は同じフォルダの link-speed-log.csv に残る。

$log = Join-Path $PSScriptRoot "link-speed-log.csv"
if (-not (Test-Path $log)) {
    "time,adapter,status,linkSpeed" | Out-File -FilePath $log -Encoding utf8
}

function Get-WiredState {
    # 有線（802.3）の物理アダプターだけを見る。複数あれば接続中のものを優先
    $adapters = Get-NetAdapter -Physical -ErrorAction SilentlyContinue |
        Where-Object { $_.MediaType -eq "802.3" }
    if (-not $adapters) { return $null }
    $up = $adapters | Where-Object { $_.Status -eq "Up" } | Select-Object -First 1
    if ($up) { return $up }
    return $adapters | Select-Object -First 1
}

$prev = $null
Write-Host "監視開始。速度が変わったら音と表示で知らせる。Ctrl+C で終了。"

while ($true) {
    $a = Get-WiredState
    if ($a) {
        $state = "$($a.Name)|$($a.Status)|$($a.LinkSpeed)"
        if ($state -ne $prev) {
            $now = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
            "$now,$($a.Name),$($a.Status),$($a.LinkSpeed)" |
                Out-File -FilePath $log -Append -Encoding utf8
            Write-Host "[$now] $($a.Name): $($a.Status) / $($a.LinkSpeed)"
            if ($null -ne $prev) {
                # 変化した瞬間だけ鳴らす（VD中でも気づけるように3回）
                1..3 | ForEach-Object { [Console]::Beep(880, 200); Start-Sleep -Milliseconds 150 }
            }
            $prev = $state
        }
    }
    Start-Sleep -Seconds 1
}
