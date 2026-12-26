<#
  Installs the package of the Microsoft Store and looks at what Windows does with it.
  Only for a computer that is thrown away after it, such as one of GitHub Actions: it trusts a certificate of its own,
  sets variables for every program and writes to the registry.
#>
param([Parameter(Mandatory)] [string] $Package, [string] $Out = "store-test")
$ErrorActionPreference = "Stop"
if ($env:GITHUB_ACTIONS -ne "true") { throw "This script only runs on GitHub Actions" }
New-Item -ItemType Directory -Force $Out | Out-Null
$failed = @()
function Check([string] $name, [bool] $ok, $seen = "") {
  Write-Host ("{0}  {1}  {2}" -f $(if ($ok) { "PASS" } else { "FAIL" }), $name, $seen)
  if (-not $ok) { $script:failed += $name }
}

# A signature that only this computer trusts. The Store puts its own on the package.
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path $Package))
$reader = [IO.StreamReader]::new($zip.GetEntry("AppxManifest.xml").Open())
$identity = ([xml] $reader.ReadToEnd()).Package.Identity
$reader.Dispose(); $zip.Dispose()
$cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $identity.Publisher -CertStoreLocation Cert:\LocalMachine\My
Export-Certificate -Cert $cert -FilePath "$env:RUNNER_TEMP\test.cer" | Out-Null
Import-Certificate "$env:RUNNER_TEMP\test.cer" -CertStoreLocation Cert:\LocalMachine\TrustedPeople | Out-Null
$signtool = (Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\signtool.exe" | Sort-Object FullName)[-1].FullName
& $signtool sign /fd SHA256 /sm /sha1 $cert.Thumbprint $Package
if ($LASTEXITCODE) { throw "signtool failed" }

# What the package reads and starts: a Steam that only tells who it is.
$steam = "${env:ProgramFiles(x86)}\Steam"
New-Item -ItemType Directory -Force $steam | Out-Null
$source = @'
using System; using System.IO; using System.Runtime.InteropServices; using System.Text;
static class Steam {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetCurrentPackageFullName(ref int n, StringBuilder s);
  static void Main(string[] args) {
    int n = 512; var s = new StringBuilder(n);
    string who = GetCurrentPackageFullName(ref n, s) == 0 ? s.ToString() : "none";
    Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"Software\HexedTest").SetValue(args.Length > 0 ? args[0] : "desktop", who);
    File.AppendAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ran.txt"), (args.Length > 0 ? args[0] : "desktop") + " package=" + who + Environment.NewLine);
  }
}
'@
Set-Content "$steam\steam.cs" $source
& "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /out:"$steam\steam.exe" "$steam\steam.cs"
if ($LASTEXITCODE) { throw "csc failed" }

Add-AppxPackage $Package
$app = Get-AppxPackage $identity.Name
Check "the package installs" ($null -ne $app) $app.PackageFullName
$family = $app.PackageFamilyName
$program = Join-Path $app.InstallLocation "app\Hexed.exe"
$data = "$env:LOCALAPPDATA\Packages\$family\LocalCache\Roaming\Hexed"
Check "Explorer runs, as on every desktop" ($null -ne (Get-Process explorer -ErrorAction SilentlyContinue))

# 1. As a player opens it, without any variable of the tests.
Start-Process "shell:AppsFolder\$family!Hexed"
$until = (Get-Date).AddSeconds(45)
while ((Get-Date) -lt $until -and -not (Test-Path "$data\settings.json")) { Start-Sleep 1 }
Start-Sleep 12
Check "the app runs from the package" (@(Get-Process Hexed -ErrorAction SilentlyContinue | Where-Object Path -eq $program).Count -gt 0)
Check "the data is in the folder of the package" (Test-Path "$data\settings.json") $data
Check "and not in the common folder" (-not (Test-Path "$env:APPDATA\Hexed"))
Get-ChildItem "$data\logs" -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "--- $($_.Name)"; Get-Content $_.FullName }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$screen = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$picture = [Drawing.Bitmap]::new($screen.Width, $screen.Height)
try { [Drawing.Graphics]::FromImage($picture).CopyFromScreen(0, 0, 0, 0, $picture.Size); $picture.Save("$pwd\$Out\desktop.png") } catch { Write-Host "no picture: $_" }
Get-Process Hexed -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 2

# The address that Play opens, and the shortcut that the app writes to close Steam.
$command = New-Item -Force "HKLM:\Software\Classes\steam\shell\open\command"
Set-Item "HKLM:\Software\Classes\steam" "URL:steam protocol"
Set-ItemProperty "HKLM:\Software\Classes\steam" "URL Protocol" ""
Set-Item $command.PSPath "`"$steam\steam.exe`" `"%1`""
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut("$steam\close-steam.lnk")
$shortcut.TargetPath = "$steam\steam.exe"; $shortcut.Arguments = "-shutdown"; $shortcut.Save()

# 2. Steam started by the package, as a plain child and the way of the app. By default the children of this command leave
# the package, and the test would show nothing.
$node = (Get-Command node).Source
$probe = (Resolve-Path "scripts\store-probe.mts").Path
Invoke-CommandInDesktopPackage -PackageFamilyName $family -AppId Hexed -Command $node -Args "`"$probe`" `"$steam\steam.exe`"" -PreventBreakaway
Start-Sleep 15
$ran = Get-Content "$steam\ran.txt" -ErrorAction SilentlyContinue
$ran | ForEach-Object { Write-Host "    $_" }
Check "the probe runs inside the package" ([bool] ($ran -match "^child package=.*$($identity.Name)"))
Check "a file that the package writes for Steam is there for everybody" ((Get-Content "$steam\written.txt" -ErrorAction SilentlyContinue) -eq "from the package")
Check "Steam starts outside the package" ([bool] ($ran -match "^desktop package=none"))
$real = Get-ItemProperty HKCU:\Software\HexedTest -ErrorAction SilentlyContinue
Check "Play opens Steam outside the package" ([bool] ($ran -match "^steam://rungameid/1422450/? package=none"))
Check "Steam closes from outside the package" ([bool] ($ran -match "^-shutdown package=none"))
Check "what a child writes to the registry stays private" ($null -eq $real.child)
Check "what Steam writes to the registry is there for everybody" ($null -ne $real.desktop)

# 3. The screens, on temporary folders.
foreach ($name in "DATA", "STEAM", "GAME") {
  New-Item -ItemType Directory -Force "$env:TEMP\hexed-store\$name" | Out-Null
  [Environment]::SetEnvironmentVariable("HEXED_$name", (Resolve-Path "$env:TEMP\hexed-store\$name").Path, "User")
  Set-Item "env:HEXED_$name" (Resolve-Path "$env:TEMP\hexed-store\$name").Path
}
# The entry and the program that the installer of GitHub leaves.
New-Item -ItemType Directory -Force "$env:TEMP\hexed-other" | Out-Null
Set-Content "$env:TEMP\hexed-other\Hexed.exe" ""
New-Item -Force "HKCU:\Software\d4544c53-779e-560d-8890-5f4db09a0ecf" | Set-ItemProperty -Name InstallLocation -Value "$env:TEMP\hexed-other"
Invoke-CommandInDesktopPackage -PackageFamilyName $family -AppId Hexed -Command $program -Args "--remote-debugging-port=9333"
& $node scripts\store-screens.mts $Out
Check "the screens" ($LASTEXITCODE -eq 0)
Get-Process Hexed -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 2

# 4. Start with Windows: off, and known to Windows.
$state = Get-ItemProperty "HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData\$family\Hexed" -ErrorAction SilentlyContinue
Check "Windows knows the startup task, and it is off" ($null -ne $state -and $state.State -eq 0) "state $($state.State)"

# 5. Out again.
Remove-AppxPackage $app.PackageFullName
Start-Sleep 5
Check "Windows deletes the data with the app" (-not (Test-Path $data))
if ($failed) { throw "Failed: $($failed -join '; ')" }
