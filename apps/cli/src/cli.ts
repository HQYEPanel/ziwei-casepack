#!/usr/bin/env node
/**
 * ziwei-casepack CLI
 *
 *   ziwei-casepack <file.mlk ...> --format casepack -o <dir|file>
 *   ziwei-casepack <file.mlk> --format csv|json|markdown --stdout
 *
 * Decryption is performed locally (lzma-purejs + crypto-js DES-ECB);
 * nothing is uploaded anywhere.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { createRequire } from 'node:module';
import {
  buildCasepack,
  casepackToJson,
  parseWenmoMlkWithDeps,
  subjectsToCsv,
  subjectsToMarkdown,
  type Subject,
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

type Format = 'casepack' | 'json' | 'csv' | 'markdown';

interface Args {
  files: string[];
  format: Format;
  out?: string;
  stdout: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { files: [], format: 'casepack', stdout: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      args.help = true;
    } else if (a === '--stdout') {
      args.stdout = true;
    } else if (a === '-o' || a === '--out') {
      args.out = argv[++i];
    } else if (a === '-f' || a === '--format') {
      const f = (argv[++i] ?? '').toLowerCase();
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
      'ziwei-casepack — 在本地把文墨天机 .mlk 命例库解析为命例包 / CSV / JSON / Markdown',
      '',
      '用法：',
      '  ziwei-casepack <文件.mlk ...> [选项]',
      '',
      '选项：',
      '  -f, --format <casepack|json|csv|markdown>  输出格式（默认 casepack）',
      '  -o, --out <路径>                           输出文件或目录（多文件时按源文件名分别输出）',
      '      --stdout                               直接打印到标准输出（适合单文件）',
      '  -h, --help                                 显示帮助',
      '',
      '示例：',
      '  ziwei-casepack 命例库.mlk -f casepack -o 随缘测命例包.json',
      '  ziwei-casepack 命例库.mlk -f csv --stdout > 命例.csv',
      '  ziwei-casepack *.mlk -f markdown -o exports/',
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

function formatOutput(format: Format, subjects: Subject[], sourceName: string): string {
  if (format === 'casepack') {
    return casepackToJson(
      buildCasepack(subjects, {
        sourceFileName: sourceName,
        parser: 'wenmo-mlk',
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
    let result: WenmoParseResult;
    try {
      const bytes = new Uint8Array(readFileSync(file));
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

    const output = formatOutput(args.format, result.subjects, name);

    if (args.stdout || (!args.out && !multi)) {
      process.stdout.write(output);
      continue;
    }

    if (!args.out) continue;

    const target = outIsDir
      ? join(args.out, `${basename(file, extname(file))}${extFor(args.format)}`)
      : args.out;
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, output, 'utf8');
    console.error(`[write] ${target}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
