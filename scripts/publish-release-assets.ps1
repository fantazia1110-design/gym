$ErrorActionPreference = 'Stop'

$version = (node -p "require('./package.json').version").Trim()
if ($version -notmatch '^\d+\.\d+\.\d+$') {
  throw "Invalid package version: $version"
}
$tag = "v$version"
$installerPath = Join-Path 'release' "GYMORA-Setup-$version.exe"
if (-not (Test-Path -LiteralPath $installerPath -PathType Leaf)) {
  throw "Windows installer was not produced: $installerPath"
}
$installer = Get-Item -LiteralPath $installerPath
$sha512 = [Convert]::ToBase64String([System.Security.Cryptography.SHA512]::HashData([System.IO.File]::ReadAllBytes($installer.FullName)))
$releaseDate = [DateTime]::UtcNow.ToString('o')
$metadata = @"
version: $version
files:
  - url: $($installer.Name)
    sha512: $sha512
    size: $($installer.Length)
path: $($installer.Name)
sha512: $sha512
releaseDate: '$releaseDate'
"@
$metadataPath = Join-Path 'release' 'latest.yml'
[System.IO.File]::WriteAllText((Join-Path (Get-Location) $metadataPath), $metadata, [System.Text.UTF8Encoding]::new($false))

# Create the public release if the builder did not already create it, then explicitly upload every
# required update asset. This avoids leaving a successful-but-partial release after API upload errors.
& gh release view $tag *> $null
if ($LASTEXITCODE -ne 0) {
  & gh release create $tag --verify-tag --title "GYMORA $version" --notes "GYMORA Windows desktop release $version."
  if ($LASTEXITCODE -ne 0) { throw "Could not create GitHub release $tag." }
}

$assets = @($installer.FullName, $metadataPath)
$blockmapPath = "$installerPath.blockmap"
if (Test-Path -LiteralPath $blockmapPath -PathType Leaf) {
  $assets += (Get-Item -LiteralPath $blockmapPath).FullName
}
& gh release upload $tag @assets --clobber
if ($LASTEXITCODE -ne 0) { throw "Could not upload the complete installer/update assets for $tag." }

$publishedAssets = @(& gh api "repos/$env:GITHUB_REPOSITORY/releases/tags/$tag" --jq '.assets[].name')
if ($LASTEXITCODE -ne 0) { throw "Could not verify published assets for $tag." }
if ($publishedAssets -notcontains $installer.Name -or $publishedAssets -notcontains 'latest.yml') {
  throw "Release $tag is missing its installer or latest.yml update metadata."
}
Write-Host "Published and verified $tag: installer and latest.yml are available."
