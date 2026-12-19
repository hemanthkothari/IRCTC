// Test-only helpers that write data exactly as older versions did (v2 vault envelope), now that the
// extension itself only decrypts an UNPROTECTED envelope once (lossless conversion to plain data).
import { canonicalJson, concatBytes, toBase64, toBytes, utf8, type Bytes } from '../../src/crypto/encoding';
import { LOCAL_KEYS, type KVArea } from '../../src/storage/kv';
import type { VaultData } from '../../src/types/model';

const webcrypto = globalThis.crypto;
const subtle = webcrypto.subtle;

export function randomBytes(n: number): Bytes {
  const out = new Uint8Array(new ArrayBuffer(n));
  webcrypto.getRandomValues(out);
  return out;
}

export async function aesKey(raw: Uint8Array): Promise<CryptoKey> {
  return subtle.importKey('raw', toBytes(raw), { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]) as Promise<CryptoKey>;
}

export async function encrypt(key: CryptoKey, pt: Uint8Array, aad: Uint8Array, iv = randomBytes(12)) {
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: toBytes(aad) }, key, toBytes(pt));
  return { iv, ct: toBytes(ct) };
}

export async function encryptString(key: CryptoKey, text: string, aad: string, iv?: Bytes) {
  const r = await encrypt(key, utf8(text), utf8(aad), iv);
  return { iv: toBase64(r.iv), ct: toBase64(r.ct) };
}

/**
 * Write an older v2 vault envelope to `local`. protectedMode false ⇒ unprotected mode (raw key in
 * `vaultUnprotectedDek`); true ⇒ a passphrase-protected header (no key stored; it can't be opened).
 */
export async function writeLegacyVault(local: KVArea, data: VaultData, protectedMode = false) {
  const dekRaw = randomBytes(32);
  const dek = await aesKey(dekRaw);
  const kcvEnc = await encrypt(dek, utf8('irctc-copilot-kcv'), utf8('irctc-kcv-v1'));
  const kcv = toBase64(concatBytes(kcvEnc.iv, kcvEnc.ct));
  const hdr = protectedMode
    ? {
        kdf: 'PBKDF2-SHA256',
        iter: 600_000,
        salt: toBase64(randomBytes(16)),
        wrappedDek: toBase64(randomBytes(60)),
        kcv,
      }
    : { kdf: 'none', iter: 0, salt: '', wrappedDek: '', kcv };
  if (!protectedMode) await local.set({ [LOCAL_KEYS.legacyUnprotectedDek]: toBase64(dekRaw) });
  const { iv, ct } = await encryptString(dek, JSON.stringify(data), canonicalJson({ v: 2, hdr }));
  const env = { v: 2, hdr, iv, ct };
  await local.set({ [LOCAL_KEYS.legacyVault]: env });
  return env;
}
