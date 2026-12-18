import { beforeEach, describe, expect, test, vi } from 'vitest';

const key = Buffer.alloc(32, 7).toString('base64');

vi.mock('@helpers/config', () => ({
  clientSecretGet: vi.fn(() => key),
}));

import {
  decryptMessage,
  encryptMessage,
} from '@middleware/joinaunion/messageEncryption';

describe('JoinaUnion message encryption', () => {
  beforeEach(() => vi.clearAllMocks());

  test('round trips unicode plaintext with AES-256-GCM', () => {
    const encrypted = encryptMessage('Hello, 世界 🌎');

    expect(encrypted.encryptedText).not.toBe('Hello, 世界 🌎');
    expect(encrypted.encryptionIv).toBeTruthy();
    expect(encrypted.encryptionTag).toBeTruthy();
    expect(decryptMessage(encrypted)).toBe('Hello, 世界 🌎');
  });

  test('uses a fresh IV for each encryption', () => {
    const first = encryptMessage('same text');
    const second = encryptMessage('same text');

    expect(second.encryptionIv).not.toBe(first.encryptionIv);
    expect(second.encryptedText).not.toBe(first.encryptedText);
  });

  test('rejects tampered ciphertext', () => {
    const encrypted = encryptMessage('must remain authentic');
    encrypted.encryptedText = Buffer.from('tampered').toString('base64');

    expect(() => decryptMessage(encrypted)).toThrow();
  });

  test('rejects a key that is not exactly 32 bytes', async () => {
    const config = await import('@helpers/config');
    vi.mocked(config.clientSecretGet).mockReturnValueOnce(
      Buffer.alloc(16).toString('base64'),
    );

    expect(() => encryptMessage('invalid key')).toThrow(/32-byte key/);
  });
});
