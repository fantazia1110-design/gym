import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

async function main() {
const packageJson = JSON.parse(await fs.readFile('package.json', 'utf8'));
const version = packageJson.version;
const productName = packageJson.productName;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid package version: ${version}`);
if (typeof productName !== 'string' || !productName.trim()) throw new Error('Invalid product name.');
const tag = `v${version}`;
const repository = process.env.GITHUB_REPOSITORY;
const token = process.env.GITHUB_TOKEN;
if (!repository || !token) throw new Error('GITHUB_REPOSITORY and GITHUB_TOKEN are required.');
const [owner, repo] = repository.split('/');
if (!owner || !repo || repository.split('/').length !== 2) throw new Error('Invalid GITHUB_REPOSITORY value.');
const apiBase = process.env.GITHUB_API_URL || 'https://api.github.com';
const headers = {
  accept: 'application/vnd.github+json',
  authorization: `Bearer ${token}`,
  'x-github-api-version': '2022-11-28',
};

async function request(url, init = {}) {
  const response = await fetch(url, { ...init, headers: { ...headers, ...init.headers } });
  const text = await response.text();
  if (!response.ok) throw new Error(`GitHub API ${init.method ?? 'GET'} ${url} failed (${response.status}): ${text}`);
  return text ? JSON.parse(text) : null;
}

const outputFiles = await fs.readdir('release');
const installerCandidates = outputFiles.filter((name) => name.toLowerCase().endsWith('.exe') && name.includes(version));
if (installerCandidates.length !== 1) {
  throw new Error(`Expected exactly one versioned Windows installer in release/. Found: ${installerCandidates.join(', ') || '(none)'}`);
}
const installerName = installerCandidates[0];
const expectedInstallerName = `${productName}-Setup-${version}.exe`;
if (installerName !== expectedInstallerName) {
  throw new Error(`Installer filename mismatch. Expected ${expectedInstallerName}; found ${installerName}.`);
}
const installerPath = path.join('release', installerName);
const installer = await fs.readFile(installerPath);
const digest = createHash('sha512').update(installer).digest('base64');
const latest = [
  `version: ${version}`,
  'files:',
  `  - url: ${installerName}`,
  `    sha512: ${digest}`,
  `    size: ${installer.byteLength}`,
  `path: ${installerName}`,
  `sha512: ${digest}`,
  `releaseDate: '${new Date().toISOString()}'`,
  '',
].join('\n');
const latestPath = path.join('release', 'latest.yml');
await fs.writeFile(latestPath, latest, 'utf8');

const releaseUrl = `${apiBase}/repos/${owner}/${repo}/releases/tags/${tag}`;
let release;
try {
  release = await request(releaseUrl);
} catch (error) {
  if (!(error instanceof Error) || !error.message.includes('(404)')) throw error;
  // GitHub's release-by-tag endpoint omits drafts; list releases to resume a draft left by a prior partial publish.
  const releases = await request(`${apiBase}/repos/${owner}/${repo}/releases?per_page=100`);
  release = releases.find((candidate) => candidate.tag_name === tag);
  if (!release) {
    release = await request(`${apiBase}/repos/${owner}/${repo}/releases`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tag_name: tag, name: `GYMORA ${version}`, body: `GYMORA Windows desktop release ${version}.`, draft: true, prerelease: false }),
    });
  }
}

// Remove a stale differently named installer from any earlier partial publish of this tag.
for (const asset of release.assets) {
  const staleInstaller = asset.name !== installerName && asset.name.toLowerCase().endsWith('.exe') && asset.name.includes(version);
  const expectedBlockmap = `${installerName}.blockmap`;
  const staleBlockmap = asset.name !== expectedBlockmap && asset.name.toLowerCase().endsWith('.exe.blockmap') && asset.name.includes(version);
  if (staleInstaller || staleBlockmap) {
    await request(`${apiBase}/repos/${owner}/${repo}/releases/assets/${asset.id}`, { method: 'DELETE' });
  }
}

const files = [
  { name: installerName, filePath: installerPath, data: installer },
  { name: 'latest.yml', filePath: latestPath, data: Buffer.from(latest, 'utf8') },
];
const blockmapPath = `${installerPath}.blockmap`;
try {
  const blockmap = await fs.readFile(blockmapPath);
  files.push({ name: path.basename(blockmapPath), filePath: blockmapPath, data: blockmap });
} catch (error) {
  if (!(error instanceof Error) || error.code !== 'ENOENT') throw error;
  console.warn('NSIS blockmap was not generated; publishing the full-installer update metadata.');
}

const uploadBase = release.upload_url.replace(/\{.*$/, '');
for (const file of files) {
  const oldAsset = release.assets.find((asset) => asset.name === file.name);
  if (oldAsset) await request(`${apiBase}/repos/${owner}/${repo}/releases/assets/${oldAsset.id}`, { method: 'DELETE' });
  const target = new URL(uploadBase);
  target.searchParams.set('name', file.name);
  const uploaded = await request(target.toString(), {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: file.data,
  });
  console.log(`Uploaded ${uploaded.name} (${uploaded.size} bytes).`);
}

await request(`${apiBase}/repos/${owner}/${repo}/releases/${release.id}`, {
  method: 'PATCH',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ draft: false, prerelease: false, make_latest: 'true' }),
});
const verified = await request(releaseUrl);
const assetNames = new Set(verified.assets.map((asset) => asset.name));
const installerAttached = [...assetNames].some((name) => name.toLowerCase().endsWith('.exe') && name.includes(version));
if (verified.draft || !installerAttached || !assetNames.has('latest.yml')) {
  throw new Error(`Release ${tag} is incomplete. Draft=${verified.draft}; selected=${installerName}; installer=${installerAttached}; latest=${assetNames.has('latest.yml')}; assets: ${[...assetNames].join(', ') || '(none)'}`);
}
console.log(`Verified ${tag}: installer and latest.yml are publicly attached to the GitHub Release.`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  const annotation = message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  console.log(`::error title=Release publisher::${annotation}`);
  process.exitCode = 1;
});
