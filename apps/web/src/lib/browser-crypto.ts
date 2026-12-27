import CryptoJS from 'crypto-js';
import LZMA from '../vendor/lzma-decompress.js';
import type { WenmoCryptoDeps } from '@ziwei-casepack/core';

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
