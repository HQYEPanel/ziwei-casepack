import CryptoJS from 'crypto-js';
import LZMA from '../vendor/lzma-decompress.js';
import type { TyzwCryptoDeps, WenmoCryptoDeps } from '@ziwei-casepack/core';

/** Same key used by the Wenmo desktop/mobile clients for .mlk libraries. */
export const WENMO_DES_KEY = '56965747';

const utf8Encoder = new TextEncoder();

export const browserCryptoDeps: WenmoCryptoDeps = {
  lzmaDecompress(data) {
    // lzma-d returns a string when the output is valid UTF-8, otherwise bytes.
    const out = LZMA.decompress(data);
    if (typeof out === 'string') return utf8Encoder.encode(out);
    return new Uint8Array(out);
  },
  desDecryptUtf8(cipher) {
    const key = CryptoJS.enc.Utf8.parse(WENMO_DES_KEY);
    const ciphertext = CryptoJS.lib.WordArray.create(cipher as unknown as number[]);
    const params = CryptoJS.lib.CipherParams.create({ ciphertext });
    const plain = CryptoJS.DES.decrypt(params, key, {
      mode: CryptoJS.mode.ECB,
      padding: CryptoJS.pad.Pkcs7,
    });
    return CryptoJS.enc.Utf8.stringify(plain);
  },
};

function subtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('当前浏览器环境不支持 WebCrypto，无法解密太阳紫微备份。');
  }
  return subtle;
}

/** PBKDF2-HMAC-SHA256 + AES-256-GCM for Taiyang .tyzw backups (Worker context). */
export const browserTyzwCryptoDeps: TyzwCryptoDeps = {
  async pbkdf2Sha256(password, salt, iterations, keyLength) {
    const subtle = subtleCrypto();
    const material = await subtle.importKey(
      'raw',
      password as unknown as BufferSource,
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const bits = await subtle.deriveBits(
      { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
      material,
      keyLength * 8,
    );
    return new Uint8Array(bits);
  },
  async aesGcmDecrypt(key, iv, ciphertextAndTag, aad) {
    const subtle = subtleCrypto();
    const cryptoKey = await subtle.importKey(
      'raw',
      key as unknown as BufferSource,
      { name: 'AES-GCM' },
      false,
      ['decrypt'],
    );
    const plain = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as unknown as BufferSource,
        additionalData: aad as unknown as BufferSource,
        tagLength: 128,
      },
      cryptoKey,
      ciphertextAndTag as unknown as BufferSource,
    );
    return new Uint8Array(plain);
  },
};
