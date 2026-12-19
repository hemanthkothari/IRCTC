import { describe, it, expect } from 'vitest';
import { cryptoModule } from '../../src/crypto/crypto';
import type { BookingProfile, EncryptedPayload } from '../../src/types/index';

function makeProfile(overrides: Partial<BookingProfile> = {}): BookingProfile {
  return {
    id: 'test-id',
    name: 'Test Profile',
    isDefault: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    passengers: [
      {
        name: 'John Doe',
        age: 30,
        gender: 'Male',
        berthPreference: 'Lower',
        foodChoice: 'Veg',
      },
    ],
    journey: {
      sourceStation: { name: 'NEW DELHI', code: 'NDLS' },
      destinationStation: { name: 'MUMBAI CENTRAL', code: 'MMCT' },
      preferredClass: '3A',
      preferredQuota: 'General',
    },
    preferredTrains: ['12301'],
    contact: { mobile: '9876543210', email: 'test@example.com' },
    payment: { method: 'UPI' },
    irctcUsername: 'testuser',
    ...overrides,
  };
}

describe('CryptoModule', () => {
  describe('deriveKey', () => {
    it('should derive a CryptoKey from passphrase and salt', async () => {
      const salt = cryptoModule.generateSalt();
      const key = await cryptoModule.deriveKey('my-passphrase', salt);
      expect(key).toBeDefined();
      expect(key.type).toBe('secret');
      expect(key.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });
    });

    it('should produce consistent key from same passphrase and salt', async () => {
      const salt = cryptoModule.generateSalt();
      const key1 = await cryptoModule.deriveKey('same-pass', salt);
      const key2 = await cryptoModule.deriveKey('same-pass', salt);

      const raw1 = await cryptoModule.exportKeyMaterial(key1);
      const raw2 = await cryptoModule.exportKeyMaterial(key2);

      expect(new Uint8Array(raw1)).toEqual(new Uint8Array(raw2));
    });

    it('should produce different keys for different passphrases', async () => {
      const salt = cryptoModule.generateSalt();
      const key1 = await cryptoModule.deriveKey('pass-a', salt);
      const key2 = await cryptoModule.deriveKey('pass-b', salt);

      const raw1 = await cryptoModule.exportKeyMaterial(key1);
      const raw2 = await cryptoModule.exportKeyMaterial(key2);

      expect(new Uint8Array(raw1)).not.toEqual(new Uint8Array(raw2));
    });
  });

  describe('generateSalt', () => {
    it('should return a 16-byte Uint8Array', () => {
      const salt = cryptoModule.generateSalt();
      expect(salt).toBeInstanceOf(Uint8Array);
      expect(salt.byteLength).toBe(16);
    });

    it('should produce different salts on each call', () => {
      const s1 = cryptoModule.generateSalt();
      const s2 = cryptoModule.generateSalt();
      expect(s1).not.toEqual(s2);
    });
  });

  describe('encrypt / decrypt', () => {
    it('should round-trip plaintext through encrypt then decrypt', async () => {
      const salt = cryptoModule.generateSalt();
      const key = await cryptoModule.deriveKey('test-pass', salt);
      const plaintext = 'Hello, IRCTC!';

      const encrypted = await cryptoModule.encrypt(key, plaintext);
      const decrypted = await cryptoModule.decrypt(key, encrypted);

      expect(decrypted).toBe(plaintext);
    });

    it('should produce different ciphertexts for same plaintext (random IV)', async () => {
      const salt = cryptoModule.generateSalt();
      const key = await cryptoModule.deriveKey('test-pass', salt);
      const plaintext = 'same text';

      const e1 = await cryptoModule.encrypt(key, plaintext);
      const e2 = await cryptoModule.encrypt(key, plaintext);

      expect(e1.iv).not.toBe(e2.iv);
      expect(e1.ciphertext).not.toBe(e2.ciphertext);
    });

    it('should fail to decrypt with wrong key', async () => {
      const salt = cryptoModule.generateSalt();
      const correctKey = await cryptoModule.deriveKey('correct-pass', salt);
      const wrongKey = await cryptoModule.deriveKey('wrong-pass', salt);

      const encrypted = await cryptoModule.encrypt(correctKey, 'secret data');

      await expect(cryptoModule.decrypt(wrongKey, encrypted)).rejects.toThrow();
    });

    it('should handle empty string', async () => {
      const salt = cryptoModule.generateSalt();
      const key = await cryptoModule.deriveKey('test-pass', salt);

      const encrypted = await cryptoModule.encrypt(key, '');
      const decrypted = await cryptoModule.decrypt(key, encrypted);

      expect(decrypted).toBe('');
    });

    it('should handle unicode text', async () => {
      const salt = cryptoModule.generateSalt();
      const key = await cryptoModule.deriveKey('test-pass', salt);
      const plaintext = '🚂 नई दिल्ली → मुंबई 🎫';

      const encrypted = await cryptoModule.encrypt(key, plaintext);
      const decrypted = await cryptoModule.decrypt(key, encrypted);

      expect(decrypted).toBe(plaintext);
    });
  });

  describe('exportKeyMaterial / importKeyMaterial', () => {
    it('should round-trip key material export and import', async () => {
      const salt = cryptoModule.generateSalt();
      const originalKey = await cryptoModule.deriveKey('test-pass', salt);

      const rawKey = await cryptoModule.exportKeyMaterial(originalKey);
      expect(rawKey.byteLength).toBe(32); // 256 bits

      const importedKey = await cryptoModule.importKeyMaterial(rawKey);

      // Verify the imported key can decrypt data encrypted with the original
      const encrypted = await cryptoModule.encrypt(originalKey, 'test data');
      const decrypted = await cryptoModule.decrypt(importedKey, encrypted);
      expect(decrypted).toBe('test data');
    });
  });

  describe('encryptExport / decryptExport', () => {
    it('should round-trip data with export password', async () => {
      const data = JSON.stringify({ profiles: ['test'] });
      const password = 'export-password-123';

      const encrypted = await cryptoModule.encryptExport(data, password);
      expect(encrypted.version).toBe(1);
      expect(encrypted.iterations).toBe(100_000);
      expect(encrypted.salt).toBeTruthy();
      expect(encrypted.iv).toBeTruthy();
      expect(encrypted.ciphertext).toBeTruthy();

      const decrypted = await cryptoModule.decryptExport(encrypted, password);
      expect(decrypted).toBe(data);
    });

    it('should fail to decrypt with wrong export password', async () => {
      const data = 'sensitive export data';
      const encrypted = await cryptoModule.encryptExport(data, 'correct-pw');

      await expect(
        cryptoModule.decryptExport(encrypted, 'wrong-pw')
      ).rejects.toThrow();
    });
  });

  describe('encryptAllProfiles / decryptAllProfiles', () => {
    it('should encrypt and decrypt all profiles', async () => {
      const salt = cryptoModule.generateSalt();
      const key = await cryptoModule.deriveKey('test-pass', salt);

      const profiles: Record<string, BookingProfile> = {
        'p1': makeProfile({ id: 'p1', name: 'Profile 1' }),
        'p2': makeProfile({ id: 'p2', name: 'Profile 2' }),
      };

      const encrypted = await cryptoModule.encryptAllProfiles(key, profiles);
      expect(Object.keys(encrypted)).toEqual(['p1', 'p2']);
      expect(encrypted['p1'].iv).toBeTruthy();
      expect(encrypted['p1'].ciphertext).toBeTruthy();
      expect(encrypted['p1'].tag).toBeTruthy();

      const decrypted = await cryptoModule.decryptAllProfiles(key, encrypted);
      expect(decrypted['p1'].name).toBe('Profile 1');
      expect(decrypted['p2'].name).toBe('Profile 2');
      expect(decrypted['p1'].passengers).toEqual(profiles['p1'].passengers);
      expect(decrypted['p1'].irctcUsername).toBe('testuser');
    });

    it('should handle empty profiles record', async () => {
      const salt = cryptoModule.generateSalt();
      const key = await cryptoModule.deriveKey('test-pass', salt);

      const encrypted = await cryptoModule.encryptAllProfiles(key, {});
      expect(encrypted).toEqual({});

      const decrypted = await cryptoModule.decryptAllProfiles(key, {});
      expect(decrypted).toEqual({});
    });
  });
});
