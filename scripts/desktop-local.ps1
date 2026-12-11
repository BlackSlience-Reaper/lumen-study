# desktop-local.ps1 — build this fork's Windows desktop app and update the
# installed copy in one go (npm run desktop:local; run with pwsh 7).
#
# It builds the checkout's current COMMIT (HEAD), never its working tree
# (owner, 2026-12-05): several agent sessions share this folder, and an
# install must not ship another session's unfinished edits. The build runs
# in one reused folder beside the repo, <repo>-desktop-build: a git worktree
# of this repository kept for this script only (anything edited there is
# discarded on the next run). Runs are serialized by <repo>-desktop-build.lock
# (owner, 2026-12-11): a run that finds another in progress waits its turn,
# then reads HEAD as it stands at that moment; when the installed copy is
# already that commit (the run before it built the same HEAD) it builds
# nothing. -Force builds and installs again anyway
# (npm run desktop:local -- -Force).
#
#   1. check that worktree out at HEAD and clean it (its node_modules, the
#      plugins' generated .sdk and the .next cache are kept)
#   2. install dependencies there (npm ci, then plugins:setup) on the first
#      run and whenever a package.json / package-lock.json changed
#   3. clear the old dist\ and .next\standalone so nothing stale is packaged
#   4. next build → curate the server payload → electron-builder --dir (the
#      unpacked app only, no installer), stamped lhLocalBuild=true so the
#      local build runs no auto-updater
#   5. close every running Lumen Study (forced: unsaved work in a session in
#      progress is lost) — only now, so a failed build leaves the app running
#   6. mirror the unpacked app into %LOCALAPPDATA%\Programs\lumen-study (the
#      user's real profile, even when the calling shell's environment points
#      elsewhere) with robocopy, then compare again and copy back anything
#      that went missing. No installer runs (owner, 2026-12-05): Kaspersky's
#      System Watcher flags the unsigned NSIS installer as
#      PDM:Trojan.Win32.Generic, the install fails with exit 5, and its
#      cleanup rolls back the files the installer wrote. Windows' installed-
#      apps entry therefore keeps the version of the last real install.
#   7. confirm the installed copy carries the local-build stamp and HEAD's
#      commit (lhLocalCommit, which the next run compares against)
#   8. delete dist\ (kept when any step fails, for inspection)
#   9. open the installed app, through Explorer (the user's normal environment)
#
# The app's data (%APPDATA%\Lumen Study) is never touched here. On its first
# launch the app copies an existing LearnHarness's data into it once
# (electron/inherit-data.cjs); %APPDATA%\LearnHarness itself is only read.

param(
	# Build and install even when the installed copy is already HEAD (say,
	# after antivirus removed files from it).
	[switch]$Force
)

$ErrorActionPreference = 'Stop'
# git and npm print UTF-8; read them as such (a commit subject in Chinese
# otherwise comes out garbled in the console's legacy code page).
[Console]::OutputEncoding = [Text.UTF8Encoding]::new()
$repo = Split-Path -Parent $PSScriptRoot
$buildDir = "$repo-desktop-build"

# The user's real profile folder, asked of Windows itself rather than read
# from the environment: a caller whose LOCALAPPDATA points somewhere else (an
# agent session that isolates it) must still install into the user's own
# profile.
$localAppData = [Environment]::GetFolderPath('LocalApplicationData')

$appName = 'Lumen Study'
$installDir = Join-Path $localAppData 'Programs\lumen-study'
$installedExe = Join-Path $installDir "$appName.exe"
$kept = "$buildDir\dist is kept for inspection."

function Step([string]$text) { Write-Host "`n==> $text" -ForegroundColor Cyan }

function Invoke-Checked([string]$label, [scriptblock]$command) {
	& $command
	if ($LASTEXITCODE -ne 0) { throw "$label failed (exit $LASTEXITCODE); $kept" }
}

# A repository's shared .git folder, as an absolute path (null: not a git folder).
function Get-GitCommonDir([string]$path) {
	$dir = git -C $path rev-parse --path-format=absolute --git-common-dir 2>$null
	if ($LASTEXITCODE -ne 0 -or -not $dir) { return $null }
	return [IO.Path]::GetFullPath($dir.Trim()).TrimEnd('\', '/')
}

# The installed app's stamp, read from its app.asar: version, whether it is a
# local build, and the commit it was built from ('' when it carries none).
# Null when there is no installed copy or it cannot be read.
function Get-InstalledStamp {
	$asar = Join-Path $installDir 'resources\app.asar'
	if (-not (Test-Path $asar)) { return $null }
	# @electron/asar resolves from the repo's own node_modules.
	Push-Location $repo
	try {
		$json = node -e "const a=require('@electron/asar');const p=JSON.parse(a.extractFile(process.argv[1],'package.json').toString());console.log(JSON.stringify({version:p.version,local:p.lhLocalBuild===true||p.lhLocalBuild==='true',commit:String(p.lhLocalCommit??'')}))" $asar
		if ($LASTEXITCODE -ne 0) { return $null }
		return $json | ConvertFrom-Json
	} finally { Pop-Location }
}

# Through Explorer, so the app starts with the user's normal environment and
# not this shell's: a redirected APPDATA would give it an empty data
# directory, and an agent session's own variables would leak into it.
function Open-App { Start-Process -FilePath explorer.exe -ArgumentList "`"$installedExe`"" }

# One run at a time: two runs would reset the same build folder under each
# other and race to install. A run that finds the lock held waits its turn
# (owner, 2026-12-11), up to an hour; the handle is held until this process
# exits.
$lockPath = "$buildDir.lock"
$lock = $null
$waitStart = Get-Date
$lastNote = $null
while (-not $lock) {
	try { $lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None') }
	catch [IO.IOException] {
		$waited = (Get-Date) - $waitStart
		if ($waited.TotalMinutes -ge 60) { throw "Another desktop:local run has held $lockPath for an hour; giving up." }
		if (-not $lastNote) {
			Write-Host "Another desktop:local run is in progress; waiting for it to finish ($lockPath)" -ForegroundColor Yellow
			$lastNote = Get-Date
		} elseif (((Get-Date) - $lastNote).TotalMinutes -ge 1) {
			Write-Host "still waiting ($([int]$waited.TotalMinutes) min)"
			$lastNote = Get-Date
		}
		Start-Sleep -Seconds 5
	}
}
if ($lastNote) { Write-Host 'the other run finished; this run goes on' }

# HEAD as it stands now that this run has its turn: a run that waited builds
# every commit made while it waited.
$commit = (git -C $repo rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0) { throw "Could not read HEAD in $repo." }
$short = $commit.Substring(0, 8)
$subject = (git -C $repo log -1 --format=%s $commit).Trim()

# The run before this one may already have installed this very commit.
$installed = Get-InstalledStamp
if (-not $Force -and $installed -and $installed.local -and $installed.commit -eq $commit) {
	Write-Host "already installed: $($installed.version) (local build of $short $subject) at $installDir; nothing to build (-Force builds it again)"
	if (-not (Get-Process -Name $appName -ErrorAction SilentlyContinue)) {
		Step "Opening $appName"
		Open-App
	}
	Write-Host "`nDone." -ForegroundColor Green
	exit 0
}

if (git -C $repo status --porcelain --untracked-files=no) {
	Write-Host "note: uncommitted changes in $repo are not part of this build" -ForegroundColor Yellow
}

Step "Preparing $buildDir at $short $subject"
if (-not (Test-Path $buildDir)) {
	Invoke-Checked 'git worktree add' { git -C $repo worktree add --detach $buildDir $commit }
} else {
	# Only ever reset a folder that is this repository's own worktree.
	if ((Get-GitCommonDir $buildDir) -ne (Get-GitCommonDir $repo)) {
		throw "$buildDir exists but is not a worktree of $repo; move it away and run again."
	}
	Invoke-Checked 'git checkout' { git -C $buildDir checkout --detach --force $commit }
	Invoke-Checked 'git clean' { git -C $buildDir clean -ffdx -e node_modules -e .sdk -e .next -e .desktop-deps }
}
Set-Location $buildDir

# Dependencies follow the package manifests and lockfiles: installed again
# only when one of them changed since the last install here (.desktop-deps
# holds their hashes).
$manifests = @('package.json', 'package-lock.json') + @(Get-ChildItem plugins -Directory | ForEach-Object {
	"plugins/$($_.Name)/package.json"
	"plugins/$($_.Name)/package-lock.json"
} | Where-Object { Test-Path $_ })
$depsKey = ($manifests | ForEach-Object { "$_ $((Get-FileHash $_ -Algorithm SHA256).Hash)" }) -join "`n"
$depsStamp = '.desktop-deps'
$depsCurrent = (Test-Path node_modules) -and (Test-Path $depsStamp) -and ((Get-Content $depsStamp -Raw) -eq $depsKey)
if ($depsCurrent) {
	Write-Host 'dependencies up to date'
} else {
	Step 'Installing dependencies (first run, or a package manifest changed)'
	if (Test-Path $depsStamp) { Remove-Item $depsStamp }
	Invoke-Checked 'npm ci' { npm ci }
	Invoke-Checked 'plugins:setup' { npm run plugins:setup }
	Set-Content $depsStamp $depsKey -NoNewline
}

# The plugin API types (plugins/*/.sdk, linked into each plugin's
# node_modules) are generated from the app's own source, which changes with
# every commit, not only with a manifest. next build type-checks the plugin
# sources against them, so regenerate them on every run (a few seconds).
Step 'Refreshing plugin API types'
foreach ($plugin in Get-ChildItem plugins -Directory) {
	$manifest = Join-Path $plugin.FullName 'package.json'
	if (-not (Test-Path $manifest)) { continue }
	if (-not ((Get-Content $manifest -Raw | ConvertFrom-Json).scripts.sdk)) { continue }
	Push-Location $plugin.FullName
	try { Invoke-Checked "$($plugin.Name) sdk" { npm run sdk } } finally { Pop-Location }
}

Step 'Clearing old build output'
foreach ($path in @('dist', '.next\standalone')) {
	if (Test-Path $path) { Remove-Item -Recurse -Force $path }
}

Step 'Building the app'
Invoke-Checked 'next build' { npm run build }

Step 'Curating the server payload'
Invoke-Checked 'build-server' { node scripts/build-server.mjs }

Step 'Packaging (local build: auto-update off)'
Invoke-Checked 'electron-builder' { npx electron-builder --win --x64 --dir --publish never '-c.extraMetadata.lhLocalBuild=true' "-c.extraMetadata.lhLocalCommit=$commit" }

$unpacked = Join-Path $buildDir 'dist\win-unpacked'
if (-not (Test-Path (Join-Path $unpacked "$appName.exe"))) { throw "No unpacked app found in $unpacked; $kept" }

# Closed only now: everything that can fail in a build has passed.
Step "Closing running $appName"
$running = Get-Process -Name $appName -ErrorAction SilentlyContinue
if ($running) {
	$running | Stop-Process -Force
	$deadline = (Get-Date).AddSeconds(30)
	while ((Get-Process -Name $appName -ErrorAction SilentlyContinue) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
	if (Get-Process -Name $appName -ErrorAction SilentlyContinue) { throw "$appName did not exit within 30s." }
	Write-Host "closed $($running.Count) process(es)"
} else {
	Write-Host 'not running'
}

Step "Copying the app into $installDir"
# /MIR makes the install folder match the build (stale files of the previous
# version go); an uninstaller left by an earlier real install is kept.
# robocopy exit codes 0-7 are success, 8 and up mean files failed.
$robocopyArgs = @('/MIR', '/R:2', '/W:2', '/NP', '/NFL', '/NDL', '/NJH', '/NJS', '/XF', "Uninstall $appName.exe")
robocopy $unpacked $installDir @robocopyArgs | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying into $installDir failed (robocopy exit $LASTEXITCODE); $kept" }
# Antivirus can remove files right after they are written. Compare again
# after a pause and copy back what went missing, a few times.
for ($round = 1; $round -le 3; $round++) {
	Start-Sleep -Seconds 10
	$missing = @(robocopy $unpacked $installDir /MIR /L /NJH /NJS /NDL /NP /XF "Uninstall $appName.exe" | Where-Object { $_.Trim() -and $_ -notmatch '\*EXTRA' })
	if ($missing.Count -eq 0) { break }
	Write-Host "$($missing.Count) file(s) changed or went missing after the copy (antivirus?); copying again ($round/3)" -ForegroundColor Yellow
	robocopy $unpacked $installDir @robocopyArgs | Out-Null
	if ($LASTEXITCODE -ge 8) { throw "Copying into $installDir failed (robocopy exit $LASTEXITCODE); $kept" }
}
if ($missing.Count -gt 0) { throw "$($missing.Count) file(s) keep disappearing from $installDir (antivirus?); $kept" }
if (-not (Test-Path $installedExe)) { throw "Installed app not found at $installedExe; $kept" }

Step 'Checking the installed copy'
$installed = Get-InstalledStamp
if (-not $installed) { throw "Could not read the installed app.asar; $kept" }
if (-not $installed.local) { throw "Installed $($installed.version) is missing the local-build stamp; $kept" }
if ($installed.commit -ne $commit) { throw "Installed $($installed.version) carries commit '$($installed.commit)', not $commit; $kept" }
Write-Host "installed $($installed.version) (local build of $short $subject) at $installDir"

Step 'Deleting dist\'
Remove-Item -Recurse -Force dist

Step "Opening $appName"
Open-App
Write-Host "`nDone." -ForegroundColor Green
