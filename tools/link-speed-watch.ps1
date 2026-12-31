# リンク速度が 1000Mbps -> 100Mbps に落ちる瞬間を記録する
# 使い方: PowerShell で
#   powershell -ExecutionPolicy Bypass -File .\link-speed-watch.ps1
# 止めるときは Ctrl+C。記録は同じフォルダの link-speed-log.csv に残る。
#
# -FailoverToWifi を付けると、100Mbpsに落ちた状態が続いたときに
# 有線アダプターを無効化してWi-Fiへ切り替える（管理者権限のPowerShellが必要）。
# Wi-Fiが接続されていないときは、通信が完全に切れないよう無効化しない。
# スクリプトを Ctrl+C で止めると、無効化した有線は自動で有効に戻る。
# 手動で戻すときは管理者PowerShellで:
#   Enable-NetAdapter -Name "<アダプター名>"
param(
    [switch]$FailoverToWifi,
    [int]$FailoverAfterSeconds = 5
)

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

function ConvertTo-Mbps($linkSpeed) {
    # "100 Mbps" / "1 Gbps" のような表示をMbpsの数値にする
    if ($linkSpeed -match '([\d\.]+)\s*Gbps') { return [double]$Matches[1] * 1000 }
    if ($linkSpeed -match '([\d\.]+)\s*Mbps') { return [double]$Matches[1] }
    return $null
}

function Test-WifiUp {
    # Wi-FiアダプターがUpで、IPv4アドレスも取れていること
    $wifi = Get-NetAdapter -Physical -ErrorAction SilentlyContinue |
        Where-Object { $_.MediaType -match '802\.11|Wireless|Wi-Fi' -and $_.Status -eq 'Up' }
    if (-not $wifi) { return $false }
    foreach ($w in $wifi) {
        $ip = Get-NetIPAddress -InterfaceIndex $w.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object { $_.IPAddress -notlike '169.254.*' }
        if ($ip) { return $true }
    }
    return $false
}

if ($FailoverToWifi) {
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
        ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if (-not $isAdmin) {
        Write-Host "-FailoverToWifi には管理者権限のPowerShellが必要。監視だけ続ける。"
        $FailoverToWifi = $false
    }
}

$prev = $null
$slowSince = $null
$failedOver = $false
$disabledAdapter = $null
Write-Host "監視開始。速度が変わったら音と表示で知らせる。Ctrl+C で終了。"
if ($FailoverToWifi) {
    Write-Host "100Mbpsが $FailoverAfterSeconds 秒続いたら有線を無効化してWi-Fiへ切り替える。"
}

try {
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

        if ($FailoverToWifi -and -not $failedOver -and $a.Status -eq 'Up') {
            $mbps = ConvertTo-Mbps $a.LinkSpeed
            if ($null -ne $mbps -and $mbps -lt 1000) {
                if (-not $slowSince) { $slowSince = Get-Date }
                elseif (((Get-Date) - $slowSince).TotalSeconds -ge $FailoverAfterSeconds) {
                    if (Test-WifiUp) {
                        $now = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
                        Write-Host "[$now] $($a.Name) を無効化してWi-Fiへ切り替える。"
                        "$now,$($a.Name),DisabledForWifiFailover,$($a.LinkSpeed)" |
                            Out-File -FilePath $log -Append -Encoding utf8
                        Disable-NetAdapter -Name $a.Name -Confirm:$false
                        $failedOver = $true
                        $disabledAdapter = $a.Name
                    } else {
                        Write-Host "Wi-Fiが接続されていないので有線は無効化しない。"
                        $slowSince = Get-Date
                    }
                }
            } else {
                $slowSince = $null
            }
        }
    }
    Start-Sleep -Seconds 1
}
} finally {
    if ($disabledAdapter) {
        Write-Host "$disabledAdapter を有効に戻す。"
        Enable-NetAdapter -Name $disabledAdapter -Confirm:$false -ErrorAction SilentlyContinue
    }
}
