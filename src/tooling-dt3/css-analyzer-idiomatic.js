#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const encoder = new TextEncoder();

function isCssWhitespaceCode(code) {
  return code === 9 || code === 10 || code === 12 || code === 13 || code === 32;
}

function trimCssWhitespace(text) {
  let start = 0;
  let end = text.length;
  while (start < end && isCssWhitespaceCode(text.charCodeAt(start))) start += 1;
  while (end > start && isCssWhitespaceCode(text.charCodeAt(end - 1))) end -= 1;
  return text.slice(start, end);
}

function asciiLower(text) {
  let result = '';
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    result += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : text[index];
  }
  return result;
}

function hasImportant(value) {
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

function splitDeclaration(text) {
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

function makeScanner(text) {
  return {
    text,
    position: 0,
    comments: 0,
    strings: 0,
    parseErrors: 0,
  };
}

function skipComment(scanner) {
  const text = scanner.text;
  scanner.position += 2;
  scanner.comments += 1;
  while (scanner.position < text.length) {
    if (text.charCodeAt(scanner.position) === 42 && scanner.position + 1 < text.length && text.charCodeAt(scanner.position + 1) === 47) {
      scanner.position += 2;
      return true;
    }
    scanner.position += 1;
  }
  scanner.parseErrors += 1;
  return false;
}

function skipTrivia(scanner) {
  const text = scanner.text;
  for (;;) {
    while (scanner.position < text.length && isCssWhitespaceCode(text.charCodeAt(scanner.position))) {
      scanner.position += 1;
    }
    if (
      scanner.position + 1 < text.length
      && text.charCodeAt(scanner.position) === 47
      && text.charCodeAt(scanner.position + 1) === 42
    ) {
      skipComment(scanner);
    } else {
      return;
    }
  }
}

function scanPrelude(scanner) {
  const text = scanner.text;
  const parts = [];
  let segmentStart = scanner.position;
  let parentheses = 0;
  let brackets = 0;
  function flush(end) {
    if (end > segmentStart) parts.push(text.slice(segmentStart, end));
  }
  while (scanner.position < text.length) {
    const code = text.charCodeAt(scanner.position);
    if (code === 34 || code === 39) {
      scanner.strings += 1;
      const quote = code;
      scanner.position += 1;
      let escaped = false;
      let closed = false;
      while (scanner.position < text.length) {
        const inner = text.charCodeAt(scanner.position);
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
    if (code === 47 && scanner.position + 1 < text.length && text.charCodeAt(scanner.position + 1) === 42) {
      flush(scanner.position);
      skipComment(scanner);
      segmentStart = scanner.position;
      continue;
    }
    if (parentheses === 0 && brackets === 0 && (code === 123 || code === 125 || code === 59)) {
      flush(scanner.position);
      return { text: parts.join(''), delimiter: code };
    }
    if (code === 40) parentheses += 1;
    if (code === 41 && parentheses > 0) parentheses -= 1;
    if (code === 91) brackets += 1;
    if (code === 93 && brackets > 0) brackets -= 1;
    scanner.position += 1;
  }
  flush(scanner.position);
  return { text: parts.join(''), delimiter: 0 };
}

function parseChildren(scanner, depth) {
  const children = [];
  for (;;) {
    skipTrivia(scanner);
    const scanned = scanPrelude(scanner);
    const name = trimCssWhitespace(scanned.text);
    const delimiter = scanned.delimiter;
    if (delimiter === 123) {
      scanner.position += 1;
      children.push({
        kind: name.startsWith('@') ? 'at-rule' : 'rule',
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

function mixByte(hash, byte) {
  return Math.imul(hash ^ byte, 16777619) >>> 0;
}

function mixBytes(hash, bytes) {
  for (const byte of bytes) hash = mixByte(hash, byte);
  return hash;
}

function mixText(hash, text) {
  return mixBytes(hash, encoder.encode(text));
}

function mixNumberText(hash, value) {
  return mixText(hash, String(value));
}

function hashNode(node, hash) {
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

function firstAtRuleWord(name) {
  let end = 0;
  while (end < name.length && !isCssWhitespaceCode(name.charCodeAt(end))) end += 1;
  return name.slice(0, end);
}

function analyzeTree(root) {
  const summary = {
    rules: 0,
    atRules: 0,
    declarations: 0,
    malformed: 0,
    maxDepth: 0,
    customProperties: 0,
    importantDeclarations: 0,
    duplicateDeclarations: 0,
  };
  const duplicateProperties = new Set();
  const atRuleNames = new Set();

  function visit(node) {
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

    const seenProperties = new Set();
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

export function analyzeCssText(text, byteLength) {
  const scanner = makeScanner(text);
  const root = { kind: 'root', name: '', value: '', depth: -1, children: parseChildren(scanner, 0) };
  const analysis = analyzeTree(root);
  const structuralHash = hashNode(root, 2166136261) >>> 0;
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
    structuralHash: structuralHash.toString(16).padStart(8, '0'),
  };
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--version') {
    console.log('0.1.0');
    return;
  }
  if (args.length !== 1) {
    console.error('usage: css-analyzer <file.css>');
    process.exitCode = 2;
    return;
  }
  const input = readFileSync(args[0]);
  const result = analyzeCssText(input.toString('utf8'), input.length);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
