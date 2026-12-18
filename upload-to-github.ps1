param([string]$RepositoryUrl)

$ErrorActionPreference = 'Stop'

$source = (Resolve-Path -LiteralPath $PSScriptRoot).Path
$git = Get-Command git -ErrorAction SilentlyContinue
if (-not $git) {
  $candidate = 'C:\Program Files\Git\cmd\git.exe'
  if (Test-Path -LiteralPath $candidate) { $git = [PSCustomObject]@{ Source = $candidate } }
}
if (-not $git) {
  Write-Host 'Git is not installed. Install Git for Windows, then run this script again.' -ForegroundColor Yellow
  Write-Host 'Download: https://git-scm.com/download/win'
  exit 1
}

if ([string]::IsNullOrWhiteSpace($RepositoryUrl)) { $remote = (Read-Host 'Paste your GitHub repository URL').Trim() } else { $remote = $RepositoryUrl.Trim() }
if ($remote -notmatch '^https://github\.com/[^/]+/[^/]+(?:\.git)?/?$|^git@github\.com:[^/]+/[^/]+(?:\.git)?$') {
  throw 'Enter a GitHub repository URL such as https://github.com/username/repository.git'
}

$worktree = Join-Path (Split-Path -Parent $source) 'ai-video-studio-github-ready'
if (Test-Path -LiteralPath $worktree) {
  throw "Upload working folder already exists: $worktree`nRename or remove it before running this script again."
}

Write-Host 'Cloning the GitHub repository...'
& $git.Source clone -- $remote $worktree
if ($LASTEXITCODE -ne 0) { throw 'Git clone failed. Check the URL, network connection, and GitHub access.' }

& $git.Source -C $worktree config user.name 'ngochaonguyen03mkt'
& $git.Source -C $worktree config user.email '345098114+ngochaonguyen03mkt@users.noreply.github.com'

Get-ChildItem -LiteralPath $source -Force | Where-Object Name -ne '.git' | ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination $worktree -Recurse -Force
}

& $git.Source -C $worktree add --all
if ($LASTEXITCODE -ne 0) { throw 'Could not stage the project files.' }
& $git.Source -C $worktree diff --cached --quiet
if ($LASTEXITCODE -eq 1) {
  & $git.Source -C $worktree commit -m 'Upload lightweight AI Video Studio source'
  if ($LASTEXITCODE -ne 0) { throw 'Commit failed. Configure your Git name and email, then run again.' }
} elseif ($LASTEXITCODE -ne 0) {
  throw 'Could not inspect staged changes.'
} else {
  Write-Host 'The repository already has the same files.'
}

$branch = (& $git.Source -C $worktree branch --show-current).Trim()
if (-not $branch) { throw 'Could not determine the local branch name.' }
& $git.Source -C $worktree push -u origin $branch
if ($LASTEXITCODE -ne 0) { throw 'Push failed. GitHub may need you to sign in or the repository may reject this branch.' }
Write-Host "Upload complete. Local Git copy: $worktree" -ForegroundColor Green
