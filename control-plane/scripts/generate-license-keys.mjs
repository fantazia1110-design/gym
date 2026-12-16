import { generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const secretDir = path.join(root, 'control-plane/.secrets');
const publicDir = path.join(root, 'src/shared/licensing');
fs.mkdirSync(secretDir, { recursive: true, mode: 0o700 });
fs.mkdirSync(publicDir, { recursive: true });

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const privateJwk = privateKey.export({ format: 'jwk' });
const publicJwk = publicKey.export({ format: 'jwk' });
const privatePath = path.join(secretDir, 'license-private.jwk.json');
const publicPath = path.join(publicDir, 'license-public.jwk.json');
fs.writeFileSync(privatePath, `${JSON.stringify(privateJwk)}\n`, { mode: 0o600 });
fs.writeFileSync(publicPath, `${JSON.stringify(publicJwk, null, 2)}\n`, { mode: 0o644 });
console.log('Generated a P-256 signing key pair.');
console.log(`Private key (keep secret; upload to Cloudflare as LICENSE_PRIVATE_JWK): ${privatePath}`);
console.log(`Public verification key (safe to ship with the client): ${publicPath}`);
console.log('Never commit or share the private key. Generate the key once per production control plane.');
