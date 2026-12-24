// API keys, passwords and tokens. The rules follow Hush Mono by Alex Lewin
// (https://github.com/alexlwn123/hush-mono), a font that draws dots over them.
// A font masks glyphs, while these spans remove text that a model has to work
// with, so more code, labels and prose are left readable here.

// Names whose value is a secret. Matched as suffixes in any case.
const NAMES = "(?:[_-]key|apikey|secretkey|accesskey|privatekey|secret|token|password|passwd)";
const FIELD = new RegExp(NAMES + "$", "i");
const ASSIGNMENT = new RegExp(NAMES + "(?:\\\\*[\"'])?[ \\t\\u00a0]{0,8}(=>(?=[ \\t\"'])|:=|=(?![=~>]{1,2}\\s)|:(?!:))", "gi");
const NAME_CHARACTERS = /[\w$-]{0,64}$/;

// Names with the same endings whose value is structure: primary_key,
// next_page_token, pad_token, cost_per_token.
const ORDINARY = new RegExp("(?:^|[_-])(?:"
  + "(?:pub|public|primary|foreign|partition|sort|range|hash|group|order|index|cache|unique|composite|natural"
  + "|surrogate|idempotency|dedupe|dedup|lookup|object|row|dict|map|translation|i18n|locale|metric|routing)[_-]key"
  + "|(?:id|page|next|prev|previous|first|last|current|continuation|pagination|sync|cursor|resume|per|pad|eos|bos|unk"
  + "|sep|cls|mask|special|image|start|stop|end|design|color)[_-]token)$|(?:page|next|continuation|sync|cursor)token$", "i");
const PRIVATE_NAME = /secret|private|password|passwd|token/i;
// A key that authenticates. Other names, as in cache_key or env_key, often hold
// the name of something, such as "orders.v1".
const ACCESS_NAME = /secret|private|password|passwd|token|api|access|auth|encrypt|sign|master|service|client|account|license|admin|deploy|webhook/i;
const IDENTIFIER = /^[A-Za-z]{1,16}(?:[._:/ -](?:[A-Za-z]{1,16}|v?\d{1,3}))*$/;

// Tokens with a known prefix. "loose" prefixes also start ordinary words, as in
// "sk-loading-indicator-wrapper", so the rest needs a digit or a capital.
const START = "(?:(?<![A-Za-z0-9_-])|(?<=\\\\[nrt]))";
const BODY = "[A-Za-z0-9_-]*(?:[.+/]+[A-Za-z0-9_-]+)*={0,2}";
const STRICT_TOKEN = new RegExp(START + "(?:"
  + "(?:sk-(?:ant|proj|svcacct|or-v1)-|xox[abp]-|glpat-|AIza|eyJ)[A-Za-z0-9_-]{16}"
  + "|(?:[sr]k_live_|sk_test_|gh[opsu]_|github_pat_)[A-Za-z0-9]{16}"
  + "|A[KS]IA[A-Z0-9]{16})" + BODY, "g");
const LOOSE_TOKEN = new RegExp(START
  + "(Bearer[ ]|sk-(?=[A-Za-z0-9_-]{16})|(?:npm|hf)_(?=[A-Za-z0-9]{16}))([A-Za-z0-9_-]{16}" + BODY + ")", "g");

// A password in a URL: postgres://admin:hunter2@db.example.com
const URL_PASSWORD = /:\/\/[^\s/@:"'`]{0,128}:([^\s/@"'`]{1,512})@/g;

const MARKER = /CPRV_[a-f0-9]{32}_END/;
const LITERAL = /^[\w.~!@#%&=+:/-]+$/;
const PUBLIC_KEY = /^(?:0x)?(?:0[23][a-f0-9]{64}|04[a-f0-9]{128})$/i;
const LOOKAHEAD = 256;
const MAX_VALUE = 16384;
const END = "(?=$|[\\s\"'`,;)\\]}])";
const PATH = "[\\w$.?]{0,64}";

// Values that point at a secret instead of holding one, quoted or not.
const REFERENCE = new RegExp("^(?:\\$\\{|\\$\\(|\\{\\{|#\\{|%\\(|<%"
  + "|\\{[A-Za-z_]" + PATH + "\\}(?![A-Za-z0-9])"
  + "|\\$[A-Z_][A-Z0-9_]+(?=$|[\\s\"'`,;)\\]}/.:-]))");
const BLANKED = /^(?:<[^<>]*>|\[[A-Z_ ]+\]|your[-_ ][\w -]*|[\w-]{0,14}(?:[*•]+|\.{3}|…|x{4,}))$/i;
// Interface text such as "password": "Forgot your password?"
const LABEL = /^(?=.*\s)(?=.*\b(?:passwords?|tokens?|secrets?|keys?)\b)[^\d]*$/i;

// Unquoted values that are code. Quoted values and known prefixes still count.
const CODE = [
  new RegExp("^(?:\\{\\}|\\[\\]|\\(\\)|%[drsv])" + END),
  // getToken(, os.getenv(, data["token"]
  new RegExp("^[({!]?[A-Za-z_][a-z_.]{3}" + PATH + "(?:\\(|\\[[\"'`\\d])"),
  new RegExp("^[({!]?(?:get|use|jwt|api|int|str|len|max|min|db\\.)" + PATH + "\\("),
  /^[({!]?(?:await|async|new|typeof|yield|function|func|lambda|not|if|match|try|throw|delete|void|mut)[ \t]/,
  new RegExp("^[({!]?(?:self|this|cls|process|os|env|req|request|res|response|props|config|settings|ctx|context|args"
    + "|opts|options|params|data|user|session|state|event|body|result|import\\.meta|input|secrets|vars)(?:\\.[A-Za-z_]|\\?\\.)"),
  new RegExp("^(?:null|undefined|[Tt]rue|[Ff]alse|None|nil|NULL|nullptr|[Ss]tring|str|number|boolean|bool|int|any|unknown"
    + "|never|void|bytes|Bytes|Uint8Array|ArrayBuffer|[iu](?:8|16|32|64|128|size)|Optional|Option|Promise|Record|Array|Vec|Partial|Buffer|Secret(?:Str|Bytes))"
    + "(?=$|[\\s\"'`,;)\\]}|\\[<(?&>])"),
  // login(password=password, token=user_token), connect(key=dbPass)
  new RegExp("^" + PATH + "(?:_key|apikey|secret|token|password)(?=[,)](?:$|[\\s,;)\\]}]))", "i"),
  /^(?=[A-Za-z$.]{0,64}(?:[a-z][A-Z]|_))[A-Za-z_$][A-Za-z_$.]{0,64}(?=[,)](?:$|[\s,;)\]}]))/,
  // "secret: {", "token: |", "**token:** text"
  /^[^\w\s"'`]{1,2}(?=$|[\s"'`])/,
  // API_KEY=<your key>
  /^<[\w -]{1,64}>/,
];

// Values that are only code when a space follows the separator.
const SPACED_CODE = [
  /^\d{1,2}[,;)\]}]{0,3}(?=$|[\s"'`])/,
  /^\$[a-z_]{2,64}(?=$|[\s"'`,;)\]}/.:-])/,
  /^\$\w{1,64}->/,
  /^[A-Za-z_][\w$.?]{0,64}[ \t](?:\+|\?|\|\|?|&&|\?\?)[ \t]/,
  /^[A-Za-z_$.?]{1,64}[ \t](?:or|and|if|is)[ \t]/,
  // (a, b), [0; 32], [...bytes], (value: string) =>
  /^[([](?:\.{3})?[\w$.]{1,64}\]?(?:[,;:)][ \t]|[ \t.])/,
  // key(11), header[start], vi.fn<Port>(), &str
  /^[A-Za-z_$.]{3,64}[([<]/,
  /^&(?:\[\w|(?:mut |'\w+ )?[A-Za-z_]+(?=$|[\s,;)<>]))/,
  /^[A-Za-z_$.]{1,64},[ \t]*(?:$|[\r\n])/,
  /^[A-Za-z_$.?]{1,64};[ \t]*(?:$|[\r\n])/,
  /^[{[]\s*["'\w]+\s*[:,\]](?=$|[\s"'`{[])/,
  /^(?=[A-Za-z$.]{0,64}(?:[a-z][A-Z]|_))[A-Za-z_$][A-Za-z_$.]{0,64}(?:[ \t]+=|=[ \t])/,
];
// token = user_token
const COPIED = /^[A-Za-z_$.]{0,64}(?:_key|apikey|secret|token|password)[ \t]*(?:$|[\r\n#])/i;
// "token: The user's API token". An ordinary word with more words after it.
const PROSE = /^(?:\p{Lu}{2,5}|\p{L}\p{Ll}*(?:-\p{Ll}+)*)[,.]?[ \t]+[\p{L}(`]/u;
const DECLARED = /(?:^|[^\w])(?:(?:const|let|var|val) |self\.|this\.)[\w$]{3,64}$/;

// The quote after the separator closes a string: log("token: " + value)
const CLOSING_QUOTE = /^(?:[ ][+%]|,[ ]|\)[,;)\]}]{0,8}(?=$|[\s"'`]))/;

// Known as a secret by its name alone, so it might be a common word such as
// "postgres". Match it again elsewhere only if it is distinctive.
const distinctive = (value, name) => value.length >= 20
  || (value.length >= (ACCESS_NAME.test(name) ? 8 : 12) && /\p{L}/u.test(value) && /[^\p{L}\s]/u.test(value));

const readable = value => !/[\p{L}\p{N}]/u.test(value) && value.length < 4
  || REFERENCE.test(value) || BLANKED.test(value) || LABEL.test(value) || MARKER.test(value);

function lineEnd(text, from) {
  let end = from;
  while (end < text.length && end < from + MAX_VALUE && text[end] !== "\n" && text[end] !== "\r") end++;
  return end;
}

// Closing punctuation at the end of a value stays readable.
function withoutClosers(text, start, end) {
  while (end > start && ",;)]}".includes(text[end - 1])) end--;
  return end;
}

function quotedEnd(text, start, escapes, quote) {
  if (!escapes && text.startsWith(quote.repeat(2), start)) {
    const close = text.indexOf(quote.repeat(3), start + 2);
    return { start: start + 2, end: close === -1 ? lineEnd(text, start + 2) : close };
  }
  const limit = lineEnd(text, start);
  let slashes = 0;
  for (let at = start; at < limit; at++) {
    if (text[at] === quote && (escapes ? slashes <= escapes : slashes % 2 === 0)) return { start, end: at - (escapes ? slashes : 0) };
    slashes = text[at] === "\\" ? slashes + 1 : 0;
  }
  return { start, end: withoutClosers(text, start, limit) };
}

function assignedValue(text, match) {
  const [found, separator] = match;
  const before = text.slice(Math.max(0, match.index - 80), match.index + found.search(/["'\\\s:=]|$/));
  const name = NAME_CHARACTERS.exec(before)[0];
  if (ORDINARY.test(name)) return;
  let start = match.index + found.length;
  const from = start;
  while (/[ \t\u00a0]/.test(text[start] ?? "")) start++;
  const spaced = start > from;
  const opening = /^(\\*)(["'`])/.exec(text.slice(start, start + 9));
  const rest = text.slice(start, start + LOOKAHEAD);
  if (opening) {
    const [whole, { length: escapes }, quote] = opening;
    if (CLOSING_QUOTE.test(rest.slice(whole.length))) return;
    return { name, quoted: true, ...quotedEnd(text, start + whole.length, escapes, quote) };
  }
  if (separator === "=>" || REFERENCE.test(rest) || CODE.some(pattern => pattern.test(rest))) return;
  if (DECLARED.test(before)) return;
  if (spaced && (SPACED_CODE.some(pattern => pattern.test(rest))
    || (separator === ":" ? PROSE : COPIED).test(rest))) return;
  const query = /[?&]/.test(before[before.length - name.length - 1] ?? "");
  let end = start;
  while (end < text.length && end < start + MAX_VALUE && !/\s/.test(text[end])) {
    if (/["'`]/.test(text[end]) && !/[A-Za-z0-9]/.test(text[end + 1] ?? "")) break;
    if (query && /[&#]/.test(text[end])) break;
    end++;
  }
  return { name, start, end: withoutClosers(text, start, end) };
}

// "spans" holds what other detectors found. A verified public value, such as an
// xpub in "account_key: xpub…", stays public. With "literal", as in tool schemas,
// a name counts only next to a distinctive value and not in a pattern, since a
// match there rejects the request.
export function findCredentials(text, field, spans, add, literal = false) {
  const named = (name, start, end, quoted = false) => {
    const value = text.slice(start, end);
    if (!value || readable(value)) return;
    if (literal && (!distinctive(value, name) || !LITERAL.test(value))) return;
    if (quoted && (/^\$[a-z_]\w*$/.test(value) || (!ACCESS_NAME.test(name) && IDENTIFIER.test(value)))) return;
    if (!PRIVATE_NAME.test(name) && (PUBLIC_KEY.test(value)
      || spans.some(span => span.start === start && span.end === end && span.policy === "public"))) return;
    add(start, end, "hidden", !distinctive(value, name));
  };
  if (FIELD.test(field) && !ORDINARY.test(field)) named(field, 0, text.length, true);
  for (const match of text.matchAll(ASSIGNMENT)) {
    const value = assignedValue(text, match);
    if (value) named(value.name, value.start, value.end, value.quoted);
  }
  for (const match of text.matchAll(STRICT_TOKEN)) add(match.index, match.index + match[0].length);
  for (const match of text.matchAll(LOOSE_TOKEN)) {
    const [whole, prefix, body] = match;
    if (!/[0-9A-Z]/.test(body)) continue;
    add(match.index + (prefix === "Bearer " ? prefix.length : 0), match.index + whole.length);
  }
  for (const match of text.matchAll(URL_PASSWORD)) {
    const end = match.index + match[0].length - 1;
    // "hunter2@db.example.com" is not a payment address here. Keep the host.
    for (let at = spans.length - 1; at >= 0; at--) {
      const span = spans[at];
      if (span.policy === "public" && span.start >= end - match[1].length && span.start < end && span.end > end) spans.splice(at, 1);
    }
    named("password", end - match[1].length, end);
  }
}
