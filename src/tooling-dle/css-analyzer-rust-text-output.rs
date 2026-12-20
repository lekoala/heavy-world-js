use std::collections::BTreeSet;
use std::env;
use std::fs;
use std::process;

#[derive(Clone, Copy, PartialEq, Eq)]
enum CssKind {
    Root,
    Rule,
    AtRule,
    Declaration,
    Malformed,
}

impl CssKind {
    fn as_str(self) -> &'static str {
        match self {
            CssKind::Root => "root",
            CssKind::Rule => "rule",
            CssKind::AtRule => "at-rule",
            CssKind::Declaration => "declaration",
            CssKind::Malformed => "malformed",
        }
    }
}

struct CssNode {
    kind: CssKind,
    name: String,
    value: String,
    depth: i32,
    children: Vec<CssNode>,
}

struct Scanner<'a> {
    input: &'a [u8],
    position: usize,
    comments: usize,
    strings: usize,
    parse_errors: usize,
}

fn is_css_whitespace(byte: u8) -> bool {
    matches!(byte, 9 | 10 | 12 | 13 | 32)
}

fn trim_css_bytes(bytes: &[u8]) -> &[u8] {
    let mut start = 0;
    let mut end = bytes.len();
    while start < end && is_css_whitespace(bytes[start]) {
        start += 1;
    }
    while end > start && is_css_whitespace(bytes[end - 1]) {
        end -= 1;
    }
    &bytes[start..end]
}

fn ascii_lower(bytes: &[u8]) -> Vec<u8> {
    bytes
        .iter()
        .map(|byte| if byte.is_ascii_uppercase() { byte + 32 } else { *byte })
        .collect()
}

fn has_important(value: &[u8]) -> bool {
    let trimmed = trim_css_bytes(value);
    let suffix = b"!important";
    if trimmed.len() < suffix.len() {
        return false;
    }
    let start = trimmed.len() - suffix.len();
    ascii_lower(&trimmed[start..]) == suffix
}

fn split_declaration(bytes: &[u8]) -> Option<usize> {
    let mut quote = 0u8;
    let mut escaped = false;
    let mut parentheses = 0usize;
    let mut brackets = 0usize;
    for (index, byte) in bytes.iter().enumerate() {
        if quote != 0 {
            if escaped {
                escaped = false;
            } else if *byte == b'\\' {
                escaped = true;
            } else if *byte == quote {
                quote = 0;
            }
            continue;
        }
        match *byte {
            b'"' | b'\'' => quote = *byte,
            b'(' => parentheses += 1,
            b')' => parentheses = parentheses.saturating_sub(1),
            b'[' => brackets += 1,
            b']' => brackets = brackets.saturating_sub(1),
            b':' if parentheses == 0 && brackets == 0 => return Some(index),
            _ => {}
        }
    }
    None
}

fn skip_comment(scanner: &mut Scanner<'_>) -> bool {
    scanner.position += 2;
    scanner.comments += 1;
    while scanner.position < scanner.input.len() {
        if scanner.input[scanner.position] == b'*'
            && scanner.position + 1 < scanner.input.len()
            && scanner.input[scanner.position + 1] == b'/'
        {
            scanner.position += 2;
            return true;
        }
        scanner.position += 1;
    }
    scanner.parse_errors += 1;
    false
}

fn skip_trivia(scanner: &mut Scanner<'_>) {
    loop {
        while scanner.position < scanner.input.len() && is_css_whitespace(scanner.input[scanner.position]) {
            scanner.position += 1;
        }
        if scanner.position + 1 < scanner.input.len()
            && scanner.input[scanner.position] == b'/'
            && scanner.input[scanner.position + 1] == b'*'
        {
            skip_comment(scanner);
        } else {
            return;
        }
    }
}

fn scan_prelude(scanner: &mut Scanner<'_>) -> (Vec<u8>, u8) {
    let mut output = Vec::new();
    let mut parentheses = 0usize;
    let mut brackets = 0usize;
    while scanner.position < scanner.input.len() {
        let byte = scanner.input[scanner.position];
        if byte == b'"' || byte == b'\'' {
            scanner.strings += 1;
            let quote = byte;
            let start = scanner.position;
            scanner.position += 1;
            let mut escaped = false;
            let mut closed = false;
            while scanner.position < scanner.input.len() {
                let inner = scanner.input[scanner.position];
                scanner.position += 1;
                if escaped {
                    escaped = false;
                } else if inner == b'\\' {
                    escaped = true;
                } else if inner == quote {
                    closed = true;
                    break;
                }
            }
            if !closed {
                scanner.parse_errors += 1;
            }
            output.extend_from_slice(&scanner.input[start..scanner.position]);
            continue;
        }
        if byte == b'/'
            && scanner.position + 1 < scanner.input.len()
            && scanner.input[scanner.position + 1] == b'*'
        {
            skip_comment(scanner);
            continue;
        }
        if parentheses == 0 && brackets == 0 && matches!(byte, b'{' | b'}' | b';') {
            return (output, byte);
        }
        match byte {
            b'(' => parentheses += 1,
            b')' => parentheses = parentheses.saturating_sub(1),
            b'[' => brackets += 1,
            b']' => brackets = brackets.saturating_sub(1),
            _ => {}
        }
        output.push(byte);
        scanner.position += 1;
    }
    (output, 0)
}

fn bytes_to_string(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

fn parse_children(scanner: &mut Scanner<'_>, depth: i32) -> Vec<CssNode> {
    let mut children = Vec::new();
    loop {
        skip_trivia(scanner);
        let (prelude, delimiter) = scan_prelude(scanner);
        let name_bytes = trim_css_bytes(&prelude);
        let name = bytes_to_string(name_bytes);
        if delimiter == b'{' {
            scanner.position += 1;
            let kind = if name.starts_with('@') { CssKind::AtRule } else { CssKind::Rule };
            let nested = parse_children(scanner, depth + 1);
            children.push(CssNode { kind, name, value: String::new(), depth, children: nested });
            continue;
        }
        if !name_bytes.is_empty() {
            if name.starts_with('@') {
                children.push(CssNode { kind: CssKind::AtRule, name, value: String::new(), depth, children: Vec::new() });
            } else if let Some(colon) = split_declaration(name_bytes) {
                let property = trim_css_bytes(&name_bytes[..colon]);
                let value = trim_css_bytes(&name_bytes[colon + 1..]);
                if property.is_empty() {
                    children.push(CssNode { kind: CssKind::Malformed, name, value: String::new(), depth, children: Vec::new() });
                } else {
                    children.push(CssNode {
                        kind: CssKind::Declaration,
                        name: bytes_to_string(property),
                        value: bytes_to_string(value),
                        depth,
                        children: Vec::new(),
                    });
                }
            } else {
                children.push(CssNode { kind: CssKind::Malformed, name, value: String::new(), depth, children: Vec::new() });
            }
        }
        if delimiter == b'}' {
            scanner.position += 1;
            if depth == 0 {
                scanner.parse_errors += 1;
            }
            return children;
        }
        if delimiter == b';' {
            scanner.position += 1;
            continue;
        }
        if delimiter == 0 {
            if depth > 0 {
                scanner.parse_errors += 1;
            }
            return children;
        }
    }
}

fn mix_byte(mut hash: u32, byte: u8) -> u32 {
    hash ^= byte as u32;
    hash.wrapping_mul(16_777_619)
}

fn mix_bytes(mut hash: u32, bytes: &[u8]) -> u32 {
    for byte in bytes {
        hash = mix_byte(hash, *byte);
    }
    hash
}

fn mix_number(hash: u32, value: i32) -> u32 {
    mix_bytes(hash, value.to_string().as_bytes())
}

fn hash_node(node: &CssNode, mut hash: u32) -> u32 {
    hash = mix_bytes(hash, node.kind.as_str().as_bytes());
    hash = mix_byte(hash, 255);
    hash = mix_bytes(hash, node.name.as_bytes());
    hash = mix_byte(hash, 255);
    hash = mix_bytes(hash, node.value.as_bytes());
    hash = mix_byte(hash, 255);
    hash = mix_number(hash, node.depth);
    hash = mix_byte(hash, 255);
    hash = mix_number(hash, node.children.len() as i32);
    hash = mix_byte(hash, 254);
    for child in &node.children {
        hash = hash_node(child, hash);
    }
    hash
}

fn first_at_rule_word(name: &str) -> &str {
    let bytes = name.as_bytes();
    let mut end = 0;
    while end < bytes.len() && !is_css_whitespace(bytes[end]) {
        end += 1;
    }
    &name[..end]
}

#[derive(Default)]
struct AnalysisSummary {
    rules: usize,
    at_rules: usize,
    declarations: usize,
    malformed: usize,
    max_depth: i32,
    custom_properties: usize,
    important_declarations: usize,
    duplicate_declarations: usize,
}

fn visit(
    node: &CssNode,
    summary: &mut AnalysisSummary,
    duplicate_properties: &mut BTreeSet<String>,
    at_rule_names: &mut BTreeSet<String>,
) {
    match node.kind {
        CssKind::Rule => summary.rules += 1,
        CssKind::AtRule => {
            summary.at_rules += 1;
            at_rule_names.insert(first_at_rule_word(&node.name).to_string());
        }
        CssKind::Declaration => {
            summary.declarations += 1;
            if node.name.starts_with("--") {
                summary.custom_properties += 1;
            }
            if has_important(node.value.as_bytes()) {
                summary.important_declarations += 1;
            }
        }
        CssKind::Malformed => summary.malformed += 1,
        CssKind::Root => {}
    }
    if node.depth > summary.max_depth {
        summary.max_depth = node.depth;
    }

    let mut seen_properties = BTreeSet::new();
    for child in &node.children {
        if child.kind == CssKind::Declaration {
            let key = if child.name.starts_with("--") {
                child.name.clone()
            } else {
                bytes_to_string(&ascii_lower(child.name.as_bytes()))
            };
            if seen_properties.contains(&key) {
                summary.duplicate_declarations += 1;
                duplicate_properties.insert(key.clone());
            } else {
                seen_properties.insert(key);
            }
        }
    }
    for child in &node.children {
        visit(child, summary, duplicate_properties, at_rule_names);
    }
}

fn json_escape(text: &str) -> String {
    let mut output = String::new();
    for character in text.chars() {
        match character {
            '"' => output.push_str("\\\""),
            '\\' => output.push_str("\\\\"),
            '\u{08}' => output.push_str("\\b"),
            '\t' => output.push_str("\\t"),
            '\n' => output.push_str("\\n"),
            '\u{0c}' => output.push_str("\\f"),
            '\r' => output.push_str("\\r"),
            c if (c as u32) < 0x20 => output.push_str(&format!("\\u{:04x}", c as u32)),
            c => output.push(c),
        }
    }
    output
}

fn json_array(values: &BTreeSet<String>) -> String {
    let entries = values
        .iter()
        .map(|value| format!("\"{}\"", json_escape(value)))
        .collect::<Vec<_>>()
        .join(",");
    format!("[{}]", entries)
}

fn text_array(values: &BTreeSet<String>) -> String {
    values.iter().cloned().collect::<Vec<_>>().join(",")
}

fn analyze(input: &[u8], include_structural_hash: bool, text_output: bool) -> String {
    let mut scanner = Scanner { input, position: 0, comments: 0, strings: 0, parse_errors: 0 };
    let children = parse_children(&mut scanner, 0);
    let root = CssNode { kind: CssKind::Root, name: String::new(), value: String::new(), depth: -1, children };
    let mut summary = AnalysisSummary::default();
    let mut duplicate_properties = BTreeSet::new();
    let mut at_rule_names = BTreeSet::new();
    for child in &root.children {
        visit(child, &mut summary, &mut duplicate_properties, &mut at_rule_names);
    }
    let structural_hash = if include_structural_hash {
        format!("{:08x}", hash_node(&root, 2_166_136_261))
    } else {
        "disabled".to_string()
    };
    let nodes = summary.rules + summary.at_rules + summary.declarations + summary.malformed;
    if text_output {
        format!(
            "version=1\nbytes={}\nnodes={}\nrules={}\natRules={}\ndeclarations={}\nmalformed={}\nmaxDepth={}\ncustomProperties={}\nimportantDeclarations={}\nduplicateDeclarations={}\nduplicateProperties={}\natRuleNames={}\ncomments={}\nstrings={}\nparseErrors={}\nstructuralHash={}",
            input.len(),
            nodes,
            summary.rules,
            summary.at_rules,
            summary.declarations,
            summary.malformed,
            summary.max_depth,
            summary.custom_properties,
            summary.important_declarations,
            summary.duplicate_declarations,
            text_array(&duplicate_properties),
            text_array(&at_rule_names),
            scanner.comments,
            scanner.strings,
            scanner.parse_errors,
            structural_hash
        )
    } else {
        format!(
            "{{\"version\":1,\"bytes\":{},\"nodes\":{},\"rules\":{},\"atRules\":{},\"declarations\":{},\"malformed\":{},\"maxDepth\":{},\"customProperties\":{},\"importantDeclarations\":{},\"duplicateDeclarations\":{},\"duplicateProperties\":{},\"atRuleNames\":{},\"comments\":{},\"strings\":{},\"parseErrors\":{},\"structuralHash\":\"{}\"}}",
            input.len(),
            nodes,
            summary.rules,
            summary.at_rules,
            summary.declarations,
            summary.malformed,
            summary.max_depth,
            summary.custom_properties,
            summary.important_declarations,
            summary.duplicate_declarations,
            json_array(&duplicate_properties),
            json_array(&at_rule_names),
            scanner.comments,
            scanner.strings,
            scanner.parse_errors,
            structural_hash
        )
    }
}

fn main() {
    let args = env::args().skip(1).collect::<Vec<_>>();
    if args.first().map(String::as_str) == Some("--version") {
        println!("0.1.0");
        return;
    }
    let mut no_hash = false;
    let mut format = "json".to_string();
    let mut positional_args = Vec::new();
    let mut index = 0;
    while index < args.len() {
        let arg = &args[index];
        if arg == "--no-hash" {
            no_hash = true;
        } else if arg == "--format" {
            index += 1;
            format = args.get(index).cloned().unwrap_or_default();
        } else if let Some(value) = arg.strip_prefix("--format=") {
            format = value.to_string();
        } else {
            positional_args.push(arg);
        }
        index += 1;
    }
    if (format != "json" && format != "text") || positional_args.len() != 1 {
        eprintln!("usage: css-analyzer [--no-hash] [--format json|text] <file.css>");
        process::exit(2);
    }
    let input = match fs::read(positional_args[0]) {
        Ok(input) => input,
        Err(error) => {
            eprintln!("{}: {}", positional_args[0], error);
            process::exit(1);
        }
    };
    println!("{}", analyze(&input, !no_hash, format == "text"));
}
