// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import * as cryptoModule from '../../src/crypto/crypto';
import { aesGcmDecryptB64 } from '../../src/crypto/crypto';
import { canonicalJson, fromBase64, toBase64, utf8 } from '../../src/crypto/encoding';
import { encryptString, randomBytes, aesKey } from '../helpers/legacy-crypto';

const webcrypto = globalThis.crypto as unknown as cryptoModule.CryptoLike;

describe('encoding', () => {
  it('base64 round-trips arbitrary bytes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 200 }), (b) => {
        expect([...fromBase64(toBase64(b))]).toEqual([...b]);
      }),
    );
  });
  it('rejects malformed base64', () => {
    expect(() => fromBase64('abc')).toThrow();
    expect(() => fromBase64('ab$=')).toThrow();
  });
  it('allocates over a plain ArrayBuffer', () => {
    expect(fromBase64('AAAA').buffer).toBeInstanceOf(ArrayBuffer);
    expect(utf8('x').buffer).toBeInstanceOf(ArrayBuffer);
  });
  it('canonicalJson sorts keys recursively and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: undefined } })).toBe(
      '{"a":{"d":[2,{"y":2,"z":1}]},"b":1}',
    );
  });
});

describe('aesGcmDecrypt (older unprotected vault conversion only)', () => {
  it('decrypts with AAD; wrong AAD, wrong key or tampered ct fails', async () => {
    const raw = randomBytes(32);
    const { iv, ct } = await encryptString(await aesKey(raw), 'hello', 'aad-1');
    expect(await aesGcmDecryptB64(webcrypto, raw, iv, ct, 'aad-1')).toBe('hello');
    await expect(aesGcmDecryptB64(webcrypto, raw, iv, ct, 'aad-2')).rejects.toBeTruthy();
    await expect(aesGcmDecryptB64(webcrypto, randomBytes(32), iv, ct, 'aad-1')).rejects.toBeTruthy();
    await expect(aesGcmDecryptB64(webcrypto, randomBytes(16), iv, ct, 'aad-1')).rejects.toBeTruthy();
    const bad = fromBase64(ct);
    bad[0] ^= 0xff;
    await expect(aesGcmDecryptB64(webcrypto, raw, iv, toBase64(bad), 'aad-1')).rejects.toBeTruthy();
  });

  it('exports no encrypt, key-derivation or passphrase API', () => {
    expect(Object.keys(cryptoModule).sort()).toEqual([
      'IV_BYTES',
      'KEY_BYTES',
      'aesGcmDecrypt',
      'aesGcmDecryptB64',
    ]);
  });
});
