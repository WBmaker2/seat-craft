import type { SeatCraftBackupPayload } from '../../types/seating';
import { parseBackupJson } from './seatStorage';

export interface EncryptedBackupEnvelope {
  format: 'seatcraft-encrypted-backup';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  createdAt: string;
}

const PBKDF2_ITERATIONS = 150_000;

function getSubtleCrypto(): SubtleCrypto {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.subtle) {
    throw new Error('이 브라우저 환경에서는 Web Crypto API 암호화를 지원하지 않습니다.');
  }
  return cryptoObj.subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Checks whether raw JSON text is a SeatCraft password-encrypted backup envelope.
 */
export function isEncryptedBackupText(rawText: string): boolean {
  try {
    const parsed = JSON.parse(rawText) as Partial<EncryptedBackupEnvelope>;
    return parsed?.format === 'seatcraft-encrypted-backup' && typeof parsed.ciphertextB64 === 'string';
  } catch {
    return false;
  }
}

/**
 * Encrypts a SeatCraft backup payload in-browser using PBKDF2-SHA256 + AES-256-GCM.
 */
export async function encryptBackupPayload(
  payload: SeatCraftBackupPayload,
  password: string,
): Promise<EncryptedBackupEnvelope> {
  const trimmed = password.trim();
  if (trimmed.length < 4) {
    throw new Error('암호화 비밀번호는 최소 4자 이상 입력해 주세요.');
  }

  const subtle = getSubtleCrypto();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(trimmed, salt, PBKDF2_ITERATIONS);

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext,
  );

  return {
    format: 'seatcraft-encrypted-backup',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    cipher: 'AES-256-GCM',
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(encryptedBuf)),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Decrypts a `.seatcraft.enc` envelope and validates the inner SeatCraftBackupPayload.
 */
export async function decryptBackupPayload(
  rawText: string,
  password: string,
): Promise<SeatCraftBackupPayload> {
  const envelope = JSON.parse(rawText) as EncryptedBackupEnvelope;
  if (envelope?.format !== 'seatcraft-encrypted-backup') {
    throw new Error('올바른 SeatCraft 암호화 백업(.seatcraft.enc) 파일이 아닙니다.');
  }

  const trimmed = password.trim();
  if (!trimmed) {
    throw new Error('복호화 비밀번호를 입력해 주세요.');
  }

  const subtle = getSubtleCrypto();
  const salt = base64ToBytes(envelope.saltB64);
  const iv = base64ToBytes(envelope.ivB64);
  const ciphertext = base64ToBytes(envelope.ciphertextB64);
  const key = await deriveAesKey(trimmed, salt, envelope.iterations || PBKDF2_ITERATIONS);

  try {
    const decryptedBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource,
    );
    const jsonText = new TextDecoder().decode(decryptedBuf);
    return parseBackupJson(jsonText);
  } catch {
    throw new Error('비밀번호가 일치하지 않거나 암호화 파일이 손상되었습니다.');
  }
}

export async function downloadEncryptedBackup(
  payload: SeatCraftBackupPayload,
  password: string,
): Promise<void> {
  const envelope = await encryptBackupPayload(payload, password);
  const json = JSON.stringify(envelope, null, 2);
  const blob = new Blob([json], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeClass = (payload.layout.className || '학급').replace(/[^\w가-힣-]/g, '_');
  const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  a.href = url;
  a.download = `SeatCraft_암호화백업_${safeClass}_${dateTag}.seatcraft.enc`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
