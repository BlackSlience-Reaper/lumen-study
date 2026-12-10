# release-win.ps1 — build the Lumen Study Windows release installer
# (npm run desktop:release:win; run with pwsh 7).
#
# Unlike desktop-local.ps1 this build keeps auto-update ON: the installed app
# reads its updates from the GitHub Releases of BlackSlience-Reaper/lumen-study
# (electron-builder.yml `publish`). It installs nothing and uploads nothing.
#
# Safety & update-feed guarantees (M12, M13):
#   - refuses a dirty working tree (unless -AllowDirty is passed) and checks
#     that HEAD carries tag v<version> (unless -SkipTagCheck is passed);
#   - runs the same pre- and post-package smoke checks as release.yml;
#   - renames the installer and blockmap in dist\ to the exact hyphenated
#     filename referenced by latest.yml so manual GitHub uploads never 404.
#
# Afterwards dist\ holds the exact three files to upload to GitHub release v<version>:
#   Lumen-Study-<version>-x64-setup.exe
#   Lumen-Study-<version>-x64-setup.exe.blockmap
#   latest.yml

param(
	[switch]$AllowDirty,
	[switch]$SkipTagCheck
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Step([string]$text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Invoke-Checked([string]$label, [scriptblock]$command) {
	& $command
	if ($LASTEXITCODE -ne 0) { throw "$label failed (exit $LASTEXITCODE)." }
}

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
if (-not $version) { throw 'Could not read version from package.json.' }
$expectedTag = "v$version"

Step 'Checking git cleanliness and release tag'
if (-not $AllowDirty) {
	$dirty = git status --porcelain
	if ($LASTEXITCODE -ne 0) { throw 'git status failed.' }
	if ($dirty) {
		throw "Refusing to package a dirty working tree into a public release. Commit or stash changes first (or pass -AllowDirty to override)."
	}
}
if (-not $SkipTagCheck) {
	$tags = @(git tag --points-at HEAD)
	if ($LASTEXITCODE -ne 0) { throw 'git tag check failed.' }
	if ($tags -notcontains $expectedTag) {
		throw "HEAD is not tagged $expectedTag (tags on HEAD: $($tags -join ', ')). Tag this commit first or pass -SkipTagCheck."
	}
}

Step 'Clearing old build output'
foreach ($path in @('dist', '.next\standalone')) {
	if (Test-Path $path) { Remove-Item -Recurse -Force $path }
}

Step 'Building the app'
Invoke-Checked 'next build' { npm run build }

Step 'Checking fresh provider trace'
Invoke-Checked 'smoke-provider-runtime' { node scripts/smoke-provider-runtime.mjs }

Step 'Curating the server payload'
Invoke-Checked 'build-server' { node scripts/build-server.mjs }

Step 'Booting standalone server under Electron Node'
Invoke-Checked 'smoke-server' { node scripts/smoke-server.mjs --electron }

Step 'Packaging the release installer (auto-update on)'
Invoke-Checked 'electron-builder' { npx electron-builder --win --x64 --publish never }

Step 'Verifying packaged win-unpacked runtime'
$payload = 'dist\win-unpacked\resources\server\standalone'
$runtime = 'dist\win-unpacked\Lumen Study.exe'
Invoke-Checked 'smoke-provider-runtime (standalone/host)' { node scripts/smoke-provider-runtime.mjs --standalone $payload }
Invoke-Checked 'smoke-provider-runtime (standalone/electron)' { node scripts/smoke-provider-runtime.mjs --standalone $payload --runtime $runtime }
Invoke-Checked 'smoke-demo-runtime (packaged)' { node scripts/smoke-demo-runtime.mjs --standalone $payload --runtime $runtime --browser }

Step 'Aligning installer filenames with latest.yml'
$latestPath = Join-Path 'dist' 'latest.yml'
if (-not (Test-Path $latestPath)) { throw 'dist\latest.yml was not generated.' }
$latestText = Get-Content $latestPath -Raw
$pathMatch = [regex]::Match($latestText, '(?m)^path:\s*(.+?)\s*$')
if (-not $pathMatch.Success) { throw 'Could not find path entry in dist\latest.yml.' }
$expectedExeName = $pathMatch.Groups[1].Value.Trim().Trim("'", '"')
$expectedBlockmapName = "$expectedExeName.blockmap"
$expectedExePath = Join-Path 'dist' $expectedExeName
$expectedBlockmapPath = Join-Path 'dist' $expectedBlockmapName

if (-not (Test-Path $expectedExePath)) {
	$builtExe = @(Get-ChildItem 'dist' -File -Filter '*-setup.exe')
	if ($builtExe.Count -ne 1) {
		throw "Expected exactly one *-setup.exe in dist\ to align with $expectedExeName, found $($builtExe.Count)."
	}
	$sourceExe = $builtExe[0].FullName
	$sourceBlockmap = "$sourceExe.blockmap"
	Move-Item -LiteralPath $sourceExe -Destination $expectedExePath -Force
	if (Test-Path -LiteralPath $sourceBlockmap) {
		Move-Item -LiteralPath $sourceBlockmap -Destination $expectedBlockmapPath -Force
	}
}

foreach ($required in @($expectedExePath, $expectedBlockmapPath, $latestPath)) {
	if (-not (Test-Path -LiteralPath $required)) {
		throw "Required release asset missing after alignment: $required"
	}
}

Step "Release files for $expectedTag (upload these exact filenames)"
foreach ($asset in @($expectedExePath, $expectedBlockmapPath, $latestPath)) {
	$item = Get-Item -LiteralPath $asset
	Write-Host ("{0,-48} {1,8:N1} MB" -f $item.Name, ($item.Length / 1MB))
}
Write-Host "`nDone." -ForegroundColor Green
