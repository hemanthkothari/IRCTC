import type { EncryptedPayload, EncryptedExport, BookingProfile } from '../types/index';

const PBKDF2_ITERATIONS = 100_000;
const SALT_LENGTH = 16;
const IV_LENGTH = 12; // 96-bit IV for AES-GCM
const KEY_LENGTH = 256;
const EXPORT_FORMAT_VERSION = 1;

function toBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: KEY_LENGTH },
    true, // extractable for exportKeyMaterial
    ['encrypt', 'decrypt']
  );
}

function generateSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
}

async function encrypt(key: CryptoKey, plaintext: string): Promise<EncryptedPayload> {
  const encoder = new TextEncoder();
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));

  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(plaintext)
  );

  // AES-GCM appends the 16-byte auth tag to the ciphertext
  const fullArray = new Uint8Array(ciphertextBuffer);
  const tagStart = fullArray.byteLength - 16;
  const ciphertextOnly = fullArray.slice(0, tagStart);
  const tag = fullArray.slice(tagStart);

  return {
    iv: toBase64(iv),
    ciphertext: toBase64(ciphertextOnly),
    tag: toBase64(tag),
  };
}

async function decrypt(key: CryptoKey, payload: EncryptedPayload): Promise<string> {
  const iv = fromBase64(payload.iv);
  const ciphertextBytes = fromBase64(payload.ciphertext);
  const tagBytes = fromBase64(payload.tag);

  // Reassemble ciphertext + tag for Web Crypto API
  const combined = new Uint8Array(ciphertextBytes.byteLength + tagBytes.byteLength);
  combined.set(ciphertextBytes, 0);
  combined.set(tagBytes, ciphertextBytes.byteLength);

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    combined
  );

  return new TextDecoder().decode(decryptedBuffer);
}

async function exportKeyMaterial(key: CryptoKey): Promise<ArrayBuffer> {
  return crypto.subtle.exportKey('raw', key);
}

async function importKeyMaterial(rawKey: ArrayBuffer): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'AES-GCM', length: KEY_LENGTH },
    true,
    ['encrypt', 'decrypt']
  );
}

async function encryptExport(data: string, exportPassword: string): Promise<EncryptedExport> {
  const salt = generateSalt();
  const key = await deriveKey(exportPassword, salt);
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const encoder = new TextEncoder();

  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(data)
  );

  return {
    salt: toBase64(salt),
    iterations: PBKDF2_ITERATIONS,
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertextBuffer)),
    version: EXPORT_FORMAT_VERSION,
  };
}

async function decryptExport(encrypted: EncryptedExport, exportPassword: string): Promise<string> {
  const salt = fromBase64(encrypted.salt);
  const key = await deriveKey(exportPassword, salt);
  const iv = fromBase64(encrypted.iv);
  const ciphertextBytes = fromBase64(encrypted.ciphertext);

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertextBytes
  );

  return new TextDecoder().decode(decryptedBuffer);
}

async function encryptAllProfiles(
  key: CryptoKey,
  profiles: Record<string, BookingProfile>
): Promise<Record<string, EncryptedPayload>> {
  const result: Record<string, EncryptedPayload> = {};
  for (const [id, profile] of Object.entries(profiles)) {
    result[id] = await encrypt(key, JSON.stringify(profile));
  }
  return result;
}

async function decryptAllProfiles(
  key: CryptoKey,
  profiles: Record<string, EncryptedPayload>
): Promise<Record<string, BookingProfile>> {
  const result: Record<string, BookingProfile> = {};
  for (const [id, payload] of Object.entries(profiles)) {
    const json = await decrypt(key, payload);
    result[id] = JSON.parse(json) as BookingProfile;
  }
  return result;
}

export const cryptoModule = {
  deriveKey,
  generateSalt,
  encrypt,
  decrypt,
  exportKeyMaterial,
  importKeyMaterial,
  encryptExport,
  decryptExport,
  encryptAllProfiles,
  decryptAllProfiles,
};
