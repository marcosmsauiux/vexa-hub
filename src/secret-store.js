import crypto from 'node:crypto';

function decodeKey(value) {
  const raw = String(value || '').trim();
  if (!raw) throw new Error('VEXA_MASTER_KEY ausente.');
  const candidates = [];
  try { candidates.push(Buffer.from(raw, 'base64url')); } catch {}
  try { candidates.push(Buffer.from(raw, 'base64')); } catch {}
  if (/^[0-9a-f]{64}$/i.test(raw)) candidates.push(Buffer.from(raw, 'hex'));
  const key = candidates.find(b => b.length === 32);
  if (!key) throw new Error('VEXA_MASTER_KEY deve representar exatamente 32 bytes.');
  return key;
}

let masterKey;
function key() {
  if (!masterKey) masterKey = decodeKey(process.env.VEXA_MASTER_KEY);
  return masterKey;
}

export function assertSecretStoreReady() { key(); return true; }

export function encryptSecret(value, aad = '') {
  const text = String(value ?? '');
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  if (aad) cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

export function decryptSecret(value, aad = '') {
  const raw = String(value || '');
  if (!raw) return '';
  const [version, iv64, tag64, data64] = raw.split('.');
  if (version !== 'v1' || !iv64 || !tag64 || data64 === undefined) throw new Error('Segredo criptografado inválido.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv64, 'base64url'));
  if (aad) decipher.setAAD(Buffer.from(String(aad), 'utf8'));
  decipher.setAuthTag(Buffer.from(tag64, 'base64url'));
  const plain = Buffer.concat([decipher.update(Buffer.from(data64, 'base64url')), decipher.final()]);
  return plain.toString('utf8');
}

export function encryptJson(value, aad = '') { return encryptSecret(JSON.stringify(value), aad); }
export function decryptJson(value, aad = '') {
  const text = decryptSecret(value, aad);
  return text ? JSON.parse(text) : null;
}
