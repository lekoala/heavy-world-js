import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

type CssKind = 'root' | 'rule' | 'at-rule' | 'declaration' | 'malformed';

interface CssNode {
  kind: CssKind;
  name: string;
  value: string;
  depth: number;
  children: CssNode[];
}

interface Scanner {
  input: Uint8Array;
  position: number;
  comments: number;
  strings: number;
  parseErrors: number;
}

interface ScannedPrelude {
  text: string;
  delimiter: number;
}

interface AnalysisSummary {
  rules: number;
  atRules: number;
  declarations: number;
  malformed: number;
  maxDepth: number;
  customProperties: number;
  importantDeclarations: number;
  duplicateDeclarations: number;
}

interface TreeAnalysis {
  summary: AnalysisSummary;
  duplicateProperties: string[];
  atRuleNames: string[];
}

interface AnalyzerResult {
  version: number;
  bytes: number;
  nodes: number;
  rules: number;
  atRules: number;
  declarations: number;
  malformed: number;
  maxDepth: number;
  customProperties: number;
  importantDeclarations: number;
  duplicateDeclarations: number;
  duplicateProperties: string[];
  atRuleNames: string[];
  comments: number;
  strings: number;
  parseErrors: number;
  structuralHash: string;
}


function isCssWhitespaceCode(code: number): boolean {
  return code === 9 || code === 10 || code === 12 || code === 13 || code === 32;
}

function trimCssWhitespace(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isCssWhitespaceCode(text.charCodeAt(start))) start += 1;
  while (end > start && isCssWhitespaceCode(text.charCodeAt(end - 1))) end -= 1;
  return text.slice(start, end);
}

function asciiLower(text: string): string {
  let result = '';
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    result += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : text[index];
  }
  return result;
}

function hasImportant(value: string): boolean {
  let end = value.length;
  while (end > 0 && isCssWhitespaceCode(value.charCodeAt(end - 1))) end -= 1;
  const suffix = '!important';
  if (end < suffix.length) return false;
  for (let index = 0; index < suffix.length; index += 1) {
    const code = value.charCodeAt(end - suffix.length + index);
    const lower = code >= 65 && code <= 90 ? code + 32 : code;
    if (lower !== suffix.charCodeAt(index)) return false;
  }
  return true;
}

function splitDeclaration(text: string): [string, string] | null {
  let quote = 0;
  let escaped = false;
  let parentheses = 0;
  let brackets = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (quote !== 0) {
      if (escaped) {
        escaped = false;
      } else if (code === 92) {
        escaped = true;
      } else if (code === quote) {
        quote = 0;
      }
      continue;
    }
    if (code === 34 || code === 39) {
      quote = code;
    } else if (code === 40) {
      parentheses += 1;
    } else if (code === 41 && parentheses > 0) {
      parentheses -= 1;
    } else if (code === 91) {
      brackets += 1;
    } else if (code === 93 && brackets > 0) {
      brackets -= 1;
    } else if (code === 58 && parentheses === 0 && brackets === 0) {
      return [text.slice(0, index), text.slice(index + 1)];
    }
  }
  return null;
}

function makeScanner(input: Uint8Array): Scanner {
  return {
    input,
    position: 0,
    comments: 0,
    strings: 0,
    parseErrors: 0,
  };
}

function skipComment(scanner: Scanner): boolean {
  const input = scanner.input;
  scanner.position += 2;
  scanner.comments += 1;
  while (scanner.position < input.length) {
    if (input[scanner.position] === 42 && scanner.position + 1 < input.length && input[scanner.position + 1] === 47) {
      scanner.position += 2;
      return true;
    }
    scanner.position += 1;
  }
  scanner.parseErrors += 1;
  return false;
}

function skipTrivia(scanner: Scanner): void {
  const input = scanner.input;
  for (;;) {
    while (scanner.position < input.length && isCssWhitespaceCode(input[scanner.position]!)) {
      scanner.position += 1;
    }
    if (
      scanner.position + 1 < input.length
      && input[scanner.position] === 47
      && input[scanner.position + 1] === 42
    ) {
      skipComment(scanner);
    } else {
      return;
    }
  }
}

function decodeParts(parts: Uint8Array[]): string {
  let length = 0;
  for (const part of parts) length += part.length;
  const joined = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return decoder.decode(joined);
}

function scanPrelude(scanner: Scanner): ScannedPrelude {
  const input = scanner.input;
  const parts: Uint8Array[] = [];
  let segmentStart = scanner.position;
  let commentSeen = false;
  let parentheses = 0;
  let brackets = 0;
  function flush(end: number): void {
    if (end > segmentStart) parts.push(input.subarray(segmentStart, end));
  }
  while (scanner.position < input.length) {
    const code = input[scanner.position]!;
    if (code === 34 || code === 39) {
      scanner.strings += 1;
      const quote = code;
      scanner.position += 1;
      let escaped = false;
      let closed = false;
      while (scanner.position < input.length) {
        const inner = input[scanner.position]!;
        scanner.position += 1;
        if (escaped) {
          escaped = false;
        } else if (inner === 92) {
          escaped = true;
        } else if (inner === quote) {
          closed = true;
          break;
        }
      }
      if (!closed) scanner.parseErrors += 1;
      continue;
    }
    if (code === 47 && scanner.position + 1 < input.length && input[scanner.position + 1] === 42) {
      commentSeen = true;
      flush(scanner.position);
      skipComment(scanner);
      segmentStart = scanner.position;
      continue;
    }
    if (parentheses === 0 && brackets === 0 && (code === 123 || code === 125 || code === 59)) {
      if (!commentSeen) return { text: decoder.decode(input.subarray(segmentStart, scanner.position)), delimiter: code };
      flush(scanner.position);
      return { text: decodeParts(parts), delimiter: code };
    }
    if (code === 40) parentheses += 1;
    if (code === 41 && parentheses > 0) parentheses -= 1;
    if (code === 91) brackets += 1;
    if (code === 93 && brackets > 0) brackets -= 1;
    scanner.position += 1;
  }
  if (!commentSeen) return { text: decoder.decode(input.subarray(segmentStart, scanner.position)), delimiter: 0 };
  flush(scanner.position);
  return { text: decodeParts(parts), delimiter: 0 };
}

function parseChildren(scanner: Scanner, depth: number): CssNode[] {
  const children: CssNode[] = [];
  for (;;) {
    skipTrivia(scanner);
    const scanned = scanPrelude(scanner);
    const name = trimCssWhitespace(scanned.text);
    const delimiter = scanned.delimiter;
    if (delimiter === 123) {
      scanner.position += 1;
      children.push({
        kind: (name.startsWith('@') ? 'at-rule' : 'rule') as CssKind,
        name,
        value: '',
        depth,
        children: parseChildren(scanner, depth + 1),
      });
      continue;
    }
    if (name.length > 0) {
      if (name.startsWith('@')) {
        children.push({ kind: 'at-rule', name, value: '', depth, children: [] });
      } else {
        const split = splitDeclaration(name);
        if (split !== null) {
          const property = trimCssWhitespace(split[0]);
          const value = trimCssWhitespace(split[1]);
          if (property.length > 0) {
            children.push({ kind: 'declaration', name: property, value, depth, children: [] });
          } else {
            children.push({ kind: 'malformed', name, value: '', depth, children: [] });
          }
        } else {
          children.push({ kind: 'malformed', name, value: '', depth, children: [] });
        }
      }
    }
    if (delimiter === 125) {
      scanner.position += 1;
      if (depth === 0) scanner.parseErrors += 1;
      return children;
    }
    if (delimiter === 59) {
      scanner.position += 1;
      continue;
    }
    if (delimiter === 0) {
      if (depth > 0) scanner.parseErrors += 1;
      return children;
    }
  }
}

function mixByte(hash: number, byte: number): number {
  return Math.imul(hash ^ byte, 16777619) >>> 0;
}

function mixBytes(hash: number, bytes: Uint8Array): number {
  let current = Number(hash);
  for (let index = 0; index < bytes.length; index += 1) {
    current = mixByte(current, Number(bytes[index]));
  }
  return current;
}

function mixText(hash: number, text: string): number {
  const encoded: Uint8Array = encoder.encode(text);
  return mixBytes(hash, encoded);
}

function mixNumberText(hash: number, value: number): number {
  return mixText(hash, String(value));
}

function hashNode(node: CssNode, hash: number): number {
  hash = mixText(hash, node.kind);
  hash = mixByte(hash, 255);
  hash = mixText(hash, node.name);
  hash = mixByte(hash, 255);
  hash = mixText(hash, node.value);
  hash = mixByte(hash, 255);
  hash = mixNumberText(hash, node.depth);
  hash = mixByte(hash, 255);
  hash = mixNumberText(hash, node.children.length);
  hash = mixByte(hash, 254);
  for (const child of node.children) hash = hashNode(child, hash);
  return hash;
}

function firstAtRuleWord(name: string): string {
  let end = 0;
  while (end < name.length && !isCssWhitespaceCode(name.charCodeAt(end))) end += 1;
  return name.slice(0, end);
}

function analyzeTree(root: CssNode): TreeAnalysis {
  const summary: AnalysisSummary = {
    rules: 0,
    atRules: 0,
    declarations: 0,
    malformed: 0,
    maxDepth: 0,
    customProperties: 0,
    importantDeclarations: 0,
    duplicateDeclarations: 0,
  };
  const duplicateProperties = new Set<string>();
  const atRuleNames = new Set<string>();

  function visit(node: CssNode): void {
    if (node.kind === 'rule') summary.rules += 1;
    if (node.kind === 'at-rule') {
      summary.atRules += 1;
      atRuleNames.add(firstAtRuleWord(node.name));
    }
    if (node.kind === 'declaration') {
      summary.declarations += 1;
      if (node.name.startsWith('--')) summary.customProperties += 1;
      if (hasImportant(node.value)) summary.importantDeclarations += 1;
    }
    if (node.kind === 'malformed') summary.malformed += 1;
    if (node.depth > summary.maxDepth) summary.maxDepth = node.depth;

    const seenProperties = new Set<string>();
    for (const child of node.children) {
      if (child.kind === 'declaration') {
        const key = child.name.startsWith('--') ? child.name : asciiLower(child.name);
        if (seenProperties.has(key)) {
          summary.duplicateDeclarations += 1;
          duplicateProperties.add(key);
        } else {
          seenProperties.add(key);
        }
      }
    }
    for (const child of node.children) visit(child);
  }

  for (const child of root.children) visit(child);
  return { summary, duplicateProperties: [...duplicateProperties].sort(), atRuleNames: [...atRuleNames].sort() };
}

export function analyzeCssBytes(input: Uint8Array, byteLength: number, includeStructuralHash = true): AnalyzerResult {
  const scanner = makeScanner(input);
  const root: CssNode = { kind: 'root', name: '', value: '', depth: -1, children: parseChildren(scanner, 0) };
  const analysis = analyzeTree(root);
  const structuralHash = includeStructuralHash ? (hashNode(root, 2166136261) >>> 0).toString(16).padStart(8, '0') : 'disabled';
  return {
    version: 1,
    bytes: byteLength,
    nodes: analysis.summary.rules + analysis.summary.atRules + analysis.summary.declarations + analysis.summary.malformed,
    rules: analysis.summary.rules,
    atRules: analysis.summary.atRules,
    declarations: analysis.summary.declarations,
    malformed: analysis.summary.malformed,
    maxDepth: analysis.summary.maxDepth,
    customProperties: analysis.summary.customProperties,
    importantDeclarations: analysis.summary.importantDeclarations,
    duplicateDeclarations: analysis.summary.duplicateDeclarations,
    duplicateProperties: analysis.duplicateProperties,
    atRuleNames: analysis.atRuleNames,
    comments: scanner.comments,
    strings: scanner.strings,
    parseErrors: scanner.parseErrors,
    structuralHash,
  };
}

function formatText(result: AnalyzerResult): string {
  const entries: Array<[string, number | string]> = [
    ['version', result.version],
    ['bytes', result.bytes],
    ['nodes', result.nodes],
    ['rules', result.rules],
    ['atRules', result.atRules],
    ['declarations', result.declarations],
    ['malformed', result.malformed],
    ['maxDepth', result.maxDepth],
    ['customProperties', result.customProperties],
    ['importantDeclarations', result.importantDeclarations],
    ['duplicateDeclarations', result.duplicateDeclarations],
    ['duplicateProperties', result.duplicateProperties.join(',')],
    ['atRuleNames', result.atRuleNames.join(',')],
    ['comments', result.comments],
    ['strings', result.strings],
    ['parseErrors', result.parseErrors],
    ['structuralHash', result.structuralHash],
  ];
  return entries.map(([name, value]) => `${name}=${value}`).join('\n');
}

function main(): void {
  const args = process.argv.slice(2);
  if (args[0] === '--version') {
    console.log('0.1.0');
    return;
  }
  let includeHash = true;
  let format = 'json';
  const positionalArgs: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === '--no-hash') {
      includeHash = false;
    } else if (arg === '--format') {
      index += 1;
      format = args[index] ?? '';
    } else if (arg.startsWith('--format=')) {
      format = arg.slice('--format='.length);
    } else {
      positionalArgs.push(arg);
    }
  }
  if ((format !== 'json' && format !== 'text') || positionalArgs.length !== 1) {
    console.error('usage: css-analyzer [--no-hash] [--format json|text] <file.css>');
    process.exitCode = 2;
    return;
  }
  const fileBytes = readFileSync(positionalArgs[0]!);
  const input = new Uint8Array(fileBytes.buffer, fileBytes.byteOffset, fileBytes.byteLength);
  const result = analyzeCssBytes(input, input.length, includeHash);
  const output = format === 'text' ? formatText(result) : JSON.stringify(result);
  process.stdout.write(`${output}\n`);
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
