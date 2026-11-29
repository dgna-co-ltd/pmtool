import { randomBytes } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { decryptWith, encryptWith, PiiCrypto } from './pii-crypto';

const keyHex = randomBytes(32).toString('hex');
const configWith = (value: string | undefined) =>
  ({ get: () => value }) as unknown as ConfigService<never, true>;

describe('PII encryption', () => {
  it('round-trips and never stores the plaintext', () => {
    const key = Buffer.from(keyHex, 'hex');
    const stored = encryptWith(key, '079123456789');
    expect(stored.startsWith('v1:')).toBe(true);
    expect(stored).not.toContain('079123456789');
    expect(decryptWith(key, stored)).toBe('079123456789');
  });

  it('uses a fresh IV each time, so equal numbers do not look equal at rest', () => {
    const key = Buffer.from(keyHex, 'hex');
    expect(encryptWith(key, 'same')).not.toBe(encryptWith(key, 'same'));
  });

  it('rejects a value encrypted with another key or tampered with', () => {
    const key = Buffer.from(keyHex, 'hex');
    const other = randomBytes(32);
    const stored = encryptWith(key, 'secret');
    expect(() => decryptWith(other, stored)).toThrow();
    const raw = Buffer.from(stored.slice(3), 'base64');
    raw[raw.length - 1] ^= 1;
    expect(() => decryptWith(key, `v1:${raw.toString('base64')}`)).toThrow();
  });

  it('without a key: unavailable, refuses to encrypt, reads as null', () => {
    const crypto = new PiiCrypto(configWith(undefined));
    expect(crypto.available).toBe(false);
    expect(() => crypto.encrypt('x')).toThrow();
    expect(crypto.decrypt('v1:anything')).toBeNull();
  });

  it('with a key: a value it cannot decrypt reads as null instead of failing the request', () => {
    const crypto = new PiiCrypto(configWith(keyHex));
    expect(crypto.available).toBe(true);
    expect(crypto.decrypt(crypto.encrypt('abc'))).toBe('abc');
    expect(crypto.decrypt('v1:Zm9v')).toBeNull();
    expect(crypto.decrypt(null)).toBeNull();
  });
});
