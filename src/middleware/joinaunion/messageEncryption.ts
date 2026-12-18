/**
 * @myDocBlock v2.3
 * @file src/middleware/joinaunion/messageEncryption.ts
 * @internal
 * @module middleware/joinaunion/messageEncryption
 * @tag middleware, joinaunion, encryption
 * @version 1.1.0
 * @author william.r.oak@gmail.com
 * @path src/middleware/joinaunion/messageEncryption.ts
 * @summary Encrypts and decrypts JoinaUnion message payloads.
 * @description Uses AES-256-GCM and reads the key from the JoinaUnion client-scoped secret store.
 * @requestExample {}
 * @response {}
 * @requires {}
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { clientSecretGet } from '@helpers/config';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

function getKey(): Buffer {
    const encoded = clientSecretGet('joinaunion', 'MESSAGE_ENCRYPTION_KEY');
    const key = Buffer.from(encoded, 'base64');
    if (key.length !== 32) {
        throw new Error('JOINAUNION_MESSAGE_ENCRYPTION_KEY must be a base64 encoded 32-byte key');
    }
    return key;
}

export type EncryptedMessage = {
    encryptedText: string;
    encryptionIv: string;
    encryptionTag: string;
};

export function encryptMessage(text: string): EncryptedMessage {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, getKey(), iv);
    const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return {
        encryptedText: encrypted.toString('base64'),
        encryptionIv: iv.toString('base64'),
        encryptionTag: cipher.getAuthTag().toString('base64'),
    };
}

export function decryptMessage(payload: EncryptedMessage): string {
    const decipher = createDecipheriv(ALGORITHM, getKey(), Buffer.from(payload.encryptionIv, 'base64'));
    decipher.setAuthTag(Buffer.from(payload.encryptionTag, 'base64'));
    return Buffer.concat([
        decipher.update(Buffer.from(payload.encryptedText, 'base64')),
        decipher.final(),
    ]).toString('utf8');
}