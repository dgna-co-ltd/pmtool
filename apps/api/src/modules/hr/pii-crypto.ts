import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { EnvConfig } from '../../config/env.schema';

const VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** AES-256-GCM, stored as `v1:<base64(iv | tag | ciphertext)>`. Pure — the service below only supplies the key. */
export function encryptWith(key: Buffer, plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')}`;
}

/** Throws if the value was not produced with this key (or was tampered with). */
export function decryptWith(key: Buffer, stored: string): string {
  const [version, payload] = stored.split(':', 2);
  if (version !== VERSION || !payload)
    throw new Error('Unknown encrypted value format');
  const raw = Buffer.from(payload, 'base64');
  const iv = raw.subarray(0, IV_BYTES);
  const tag = raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const body = raw.subarray(IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString(
    'utf8',
  );
}

/**
 * Encrypts employees' identity numbers at rest with PII_ENCRYPTION_KEY, so a database dump or an off-site
 * backup alone does not reveal them. Without a key the service reports itself unavailable instead of storing
 * plaintext.
 */
@Injectable()
export class PiiCrypto {
  private readonly logger = new Logger(PiiCrypto.name);
  private readonly key: Buffer | null;

  constructor(config: ConfigService<EnvConfig, true>) {
    const hex = config.get('PII_ENCRYPTION_KEY', { infer: true });
    this.key = hex ? Buffer.from(hex, 'hex') : null;
  }

  get available(): boolean {
    return this.key !== null;
  }

  encrypt(plaintext: string): string {
    if (!this.key) throw new Error('PII_ENCRYPTION_KEY is not configured');
    return encryptWith(this.key, plaintext);
  }

  /** null when there is nothing stored, no key, or the value cannot be decrypted with this key (logged). */
  decrypt(stored: string | null): string | null {
    if (stored === null || !this.key) return null;
    try {
      return decryptWith(this.key, stored);
    } catch (err) {
      this.logger.error(
        `could not decrypt an identity field: ${(err as Error).message}`,
      );
      return null;
    }
  }
}
