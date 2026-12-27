#!/usr/bin/env node
/**
 * ziwei-casepack CLI
 *
 *   ziwei-casepack <file.mlk ...> --format casepack -o <dir|file>
 *   ziwei-casepack <file.mlk> --format csv|json|markdown --stdout
 *   ziwei-casepack <file.tyzw> --password <口令> -f casepack -o 命例包.json
 *
 * Decryption is performed locally (lzma-purejs + crypto-js DES-ECB for .mlk,
 * node:crypto PBKDF2 + AES-256-GCM for Taiyang .tyzw backups);
 * nothing is uploaded anywhere.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import {
  buildCasepack,
  casepackToJson,
  isTyzwBytes,
  parseTyzwWithDeps,
  parseWenmoMlkWithDeps,
  subjectsToCsv,
  subjectsToMarkdown,
  type Subject,
  type TyzwCryptoDeps,
  type TyzwParseResult,
  type WenmoCryptoDeps,
  type WenmoParseResult,
} from '@ziwei-casepack/core';

const require = createRequire(import.meta.url);
const lzmaPkg = require('lzma-purejs') as { decompressFile(input: Buffer): Buffer };
const CryptoJS = require('crypto-js');

const WENMO_DES_KEY = '56965747';

const cryptoDeps: WenmoCryptoDeps = {
  lzmaDecompress: (data) => new Uint8Array(lzmaPkg.decompressFile(Buffer.from(data))),
  desDecryptUtf8: (cipher) => {
    const keyWord = CryptoJS.enc.Utf8.parse(WENMO_DES_KEY);
    const cipherWA = CryptoJS.lib.WordArray.create(cipher as unknown as number[]);
    const params = CryptoJS.lib.CipherParams.create({ ciphertext: cipherWA });
    const plain = CryptoJS.DES.decrypt(params, keyWord, {
      mode: CryptoJS.mode.ECB,
      padding: CryptoJS.pad.Pkcs7,
    });
    return CryptoJS.enc.Utf8.stringify(plain);
  },
};

const tyzwCryptoDeps: TyzwCryptoDeps = {
  pbkdf2Sha256: (password, salt, iterations, keyLength) =>
    new Uint8Array(
      crypto.pbkdf2Sync(Buffer.from(password), Buffer.from(salt), iterations, keyLength, 'sha256'),
    ),
  aesGcmDecrypt: (key, iv, ciphertextAndTag, aad) => {
    const data = Buffer.from(ciphertextAndTag);
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(iv));
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(data.subarray(data.length - 16));
    return new Uint8Array(
      Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]),
    );
  },
};

type Format = 'casepack' | 'json' | 'csv' | 'markdown';

interface Args {
  files: string[];
  format: Format;
  out?: string;
  stdout: boolean;
  help: boolean;
  password?: string;
  passwordFile?: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { files: [], format: 'casepack', stdout: false, help: false };
  // Returns the value token for a flag, failing loudly when the flag is last
  // (previously `--password` at the end silently became "no password given").
  const valueOf = (flag: string, index: number): string => {
    if (index + 1 >= argv.length) throw new Error(`参数 ${flag} 缺少值`);
    return argv[index + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      args.help = true;
    } else if (a === '--stdout') {
      args.stdout = true;
    } else if (a === '-o' || a === '--out') {
      args.out = valueOf(a, i);
      i++;
    } else if (a === '--password') {
      args.password = valueOf(a, i);
      i++;
    } else if (a === '--password-file') {
      args.passwordFile = valueOf(a, i);
      i++;
    } else if (a === '-f' || a === '--format') {
      const f = valueOf(a, i).toLowerCase();
      i++;
      if (f === 'casepack' || f === 'json' || f === 'csv' || f === 'markdown' || f === 'md') {
        args.format = f === 'md' ? 'markdown' : (f as Format);
      } else {
        throw new Error(`未知输出格式：${f}（可选：casepack / json / csv / markdown）`);
      }
    } else if (a.startsWith('-')) {
      throw new Error(`未知参数：${a}`);
    } else {
      args.files.push(a);
    }
  }
  return args;
}

function printHelp(): void {
  console.log(
    [
      'ziwei-casepack — 在本地把文墨天机 .mlk / 太阳紫微 .tyzw 命例解析为命例包 / CSV / JSON / Markdown',
      '',
      '用法：',
      '  ziwei-casepack <文件.mlk ...> [选项]',
      '  ziwei-casepack <文件.tyzw> --password <备份口令> [选项]',
      '',
      '选项：',
      '  -f, --format <casepack|json|csv|markdown>  输出格式（默认 casepack）',
      '  -o, --out <路径>                           输出文件或目录（多文件时按源文件名分别输出）',
      '      --stdout                               直接打印到标准输出（适合单文件）',
      '      --password <口令>                      太阳紫微 .tyzw 的备份口令（也可用环境变量 ZIWEI_TYZW_PASSWORD）',
      '      --password-file <文件>                 从文件首行读取 .tyzw 备份口令',
      '  -h, --help                                 显示帮助',
      '',
      '示例：',
      '  ziwei-casepack 命例库.mlk -f casepack -o 随缘测命例包.json',
      '  ziwei-casepack 命例库.mlk -f csv --stdout > 命例.csv',
      '  ziwei-casepack *.mlk -f markdown -o exports/',
      '  ziwei-casepack 太阳紫微命例.tyzw --password 备份口令 -f casepack -o 随缘测命例包.json',
    ].join('\n'),
  );
}

function extFor(format: Format): string {
  if (format === 'casepack' || format === 'json') return '.json';
  if (format === 'csv') return '.csv';
  return '.md';
}

function isDirTarget(p: string): boolean {
  return existsSync(p) && statSync(p).isDirectory();
}

function formatOutput(
  format: Format,
  subjects: Subject[],
  sourceName: string,
  parser: 'wenmo-mlk' | 'taiyang-tyzw',
): string {
  if (format === 'casepack') {
    return casepackToJson(
      buildCasepack(subjects, {
        sourceFileName: sourceName,
        parser,
      }),
    );
  }
  if (format === 'json') {
    return `${JSON.stringify(subjects, null, 2)}\n`;
  }
  if (format === 'csv') {
    return subjectsToCsv(subjects);
  }
  return subjectsToMarkdown(subjects, new Date().toISOString());
}

function summarize(name: string, result: WenmoParseResult): void {
  const s = result.structure;
  const tag = s.encrypted ? '[fail]' : s.subjectCount === 0 ? '[warn]' : '[ok]';
  console.error(
    `${tag} ${name}: ${s.subjectCount} 条命主（共 ${s.rowCount} 行，跳过 ${s.skippedRows} 行，mlkIndex=${s.mlkIndex ?? 'n/a'}${
      s.encrypted ? '，解密失败' : ''
    }）`,
  );
  for (const w of result.warnings.slice(0, 6)) console.error(`     ! ${w}`);
  if (result.warnings.length > 6) {
    console.error(`     ! …另有 ${result.warnings.length - 6} 条提示`);
  }
}

function summarizeTyzw(name: string, result: TyzwParseResult): void {
  const s = result.structure;
  const tag = s.subjectCount === 0 ? '[warn]' : '[ok]';
  console.error(
    `${tag} ${name}: ${s.subjectCount} 条命主（太阳紫微备份 ${s.formatVersion}，共 ${s.caseCount} 条命例，跳过 ${s.skippedCases} 条，附件 ${s.attachmentCount} 个${
      s.recoveredFromArchive ? `，依文墨原字段恢复 ${s.recoveredFromArchive} 条` : ''
    }${s.unresolvedBirthCount ? `，${s.unresolvedBirthCount} 条生辰待核验` : ''}）`,
  );
  for (const w of result.warnings.slice(0, 6)) console.error(`     ! ${w}`);
  if (result.warnings.length > 6) {
    console.error(`     ! …另有 ${result.warnings.length - 6} 条提示`);
  }
}

function resolveTyzwPassword(args: Args): string | null {
  if (args.password !== undefined) return args.password;
  if (args.passwordFile) {
    try {
      // README contract: the password is the first line of the file. Strip a
      // UTF-8 BOM and CR so files saved by Notepad work as-is.
      const firstLine = readFileSync(args.passwordFile, 'utf8')
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/, 1)[0];
      return firstLine ?? '';
    } catch (err) {
      throw new Error(
        `无法读取口令文件 ${args.passwordFile}：${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  const env = process.env.ZIWEI_TYZW_PASSWORD;
  return env && env.length ? env : null;
}

function emitOutput(
  args: Args,
  file: string,
  name: string,
  format: Format,
  subjects: Subject[],
  parser: 'wenmo-mlk' | 'taiyang-tyzw',
  outIsDir: boolean,
  multi: boolean,
): void {
  const output = formatOutput(format, subjects, name, parser);
  if (args.stdout || (!args.out && !multi)) {
    process.stdout.write(output);
    return;
  }
  if (!args.out) return;
  const target = outIsDir
    ? join(args.out, `${basename(file, extname(file))}${extFor(format)}`)
    : args.out;
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, output, 'utf8');
  console.error(`[write] ${target}`);
}

async function main(): Promise<void> {
  let args: Args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
    return;
  }
  if (args.help || args.files.length === 0) {
    printHelp();
    if (!args.help && args.files.length === 0) process.exitCode = 1;
    return;
  }

  const multi = args.files.length > 1;
  const outIsDir = args.out
    ? multi || isDirTarget(args.out) || /[\\/]$/.test(args.out)
    : false;
  if (outIsDir && args.out && !existsSync(args.out)) {
    mkdirSync(args.out, { recursive: true });
  }
  if (multi && args.out && !outIsDir) {
    console.error('多个输入文件时 --out 必须是目录。');
    process.exitCode = 1;
    return;
  }

  for (const file of args.files) {
    const name = basename(file);
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(readFileSync(file));
    } catch (err) {
      console.error(`[error] ${name}: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 1;
      continue;
    }

    // Taiyang Ziwei encrypted backup: detected by extension or the magic header.
    if (extname(file).toLowerCase() === '.tyzw' || isTyzwBytes(bytes)) {
      if (!isTyzwBytes(bytes)) {
        console.error(
          `[error] ${name}: 不是有效的太阳紫微加密命例备份（文件缺少 TYZW-CASEBOOK/1 标识）。`,
        );
        process.exitCode = 1;
        continue;
      }
      let password: string | null;
      try {
        password = resolveTyzwPassword(args);
      } catch (err) {
        console.error(`[error] ${name}: ${err instanceof Error ? err.message : String(err)}`);
        process.exitCode = 1;
        continue;
      }
      if (!password) {
        console.error(
          `[error] ${name}: 这是太阳紫微加密命例备份，需要备份口令。请用 --password <口令>、--password-file <文件> 或环境变量 ZIWEI_TYZW_PASSWORD 提供。`,
        );
        process.exitCode = 1;
        continue;
      }
      try {
        const result = await parseTyzwWithDeps(bytes, password, tyzwCryptoDeps, {
          fileName: name,
        });
        summarizeTyzw(name, result);
        if (result.subjects.length === 0) {
          process.exitCode = 1;
          console.error(`[warn] ${name}: 备份里没有可转换的命例，未输出文件。`);
          continue;
        }
        emitOutput(args, file, name, args.format, result.subjects, 'taiyang-tyzw', outIsDir, multi);
      } catch (err) {
        console.error(`[error] ${name}: ${err instanceof Error ? err.message : String(err)}`);
        process.exitCode = 1;
      }
      continue;
    }

    let result: WenmoParseResult;
    try {
      result = await parseWenmoMlkWithDeps(bytes, cryptoDeps, { fileName: name });
    } catch (err) {
      console.error(`[error] ${name}: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 1;
      continue;
    }
    summarize(name, result);

    if (result.subjects.length === 0) {
      process.exitCode = 1;
      if (result.encryptedOnly) {
        console.error(`[warn] ${name}: 未解析出命主，未输出文件。`);
      } else {
        console.error(`[warn] ${name}: 命例库为空或没有可转换的命例，未输出文件。`);
      }
      continue;
    }

    emitOutput(args, file, name, args.format, result.subjects, 'wenmo-mlk', outIsDir, multi);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
