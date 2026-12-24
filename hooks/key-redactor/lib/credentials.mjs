import { NAMED, WEAK } from "./strength.mjs";

// API keys, passwords and tokens. The rules follow Hush Mono by Alex Lewin
// (https://github.com/alexlwn123/hush-mono), a font that draws dots over them.
// A font masks glyphs, while these spans remove text that a model has to work
// with, so more code, labels and prose are left readable here.

// Names whose value is a secret. Matched as suffixes in any case.
const NAMES = "(?:[_-]key|apikey|secretkey|accesskey|privatekey|secret|token|password|passwd)";
const FIELD = new RegExp(NAMES + "$", "i");
const ASSIGNMENT = new RegExp(NAMES + "(?:\\\\*[\"'])?[ \\t\\u00a0]{0,8}(=>(?=[ \\t\"'])|[:?]=|=(?![=~>]{1,2}\\s)|:(?!:))", "gi");
// Shapes where a quoted value does not follow its name directly:
// password: str = "…", var token string = "…", config["password"] = "…",
// process.env.API_KEY || "…", os.getenv("API_KEY", "…"), password = SecretStr("…").
const INDIRECT = new RegExp("(?:"
  + "(?<=\\b(?:getenv|environ\\.get|env)\\([\"'][\\w-]{0,64})" + NAMES + "[\"'],[ \\t]{0,4}"
  + "|" + NAMES + "(?:[\"']\\])?(?:[ \\t]{0,4}(?::[ \\t]{0,4}[\\w&<>\\[\\]|.' ]{1,48}?|[ \\t](?:string|String)))?"
  + "[ \\t]{0,4}(?:=|\\|\\||\\?\\?)[ \\t]{0,4}(?:Secret(?:Str|Bytes)\\([ \\t]{0,4})?)"
  + "(?=[\"'`])", "gi");
// Shapes that prose shares, so the value needs a letter and a digit:
// --password …, **Password:** …
const LOOSE_ASSIGNMENT = new RegExp("(?:(?<=--[\\w-]{0,64})" + NAMES + "[ \\t]{1,4}|" + NAMES + ":\\*\\*[ \\t]{1,4})"
  + "(?![\"'`$<{(])(?=\\S{0,256}\\d)(?=\\S{0,256}[A-Za-z])", "gi");
// name: DB_PASSWORD, then value: … on the next line, as in container settings.
const NAMED_VALUE = /\bname:[ \t]*["']?([\w.-]{1,64})["']?[ \t]*\r?\n[ \t]*value:/g;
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
// They can also follow an escaped line break, a color code or a percent escape.
const START = "(?:(?<![A-Za-z0-9_-])|(?<=\\\\[nrt]|\\x1b\\[[\\d;]{0,12}m|%[0-9A-F]{2}))";
const BODY = "[A-Za-z0-9_-]*(?:[.+/]+[A-Za-z0-9_-]+)*(?:={1,2}(?![A-Za-z0-9_]))?";
const STRICT_TOKEN = new RegExp(START + "(?:"
  + "(?:sk-(?:ant|proj|svcacct|or-v1)-|xox[abp]-|glpat-|AIza|eyJ)[A-Za-z0-9_-]{16}"
  + "|(?:[sr]k_live_|sk_test_|gh[oprsu]_|github_pat_)[A-Za-z0-9]{16}"
  + "|A[KS]IA[A-Z0-9]{16})" + BODY, "g");
const LOOSE_TOKEN = new RegExp(START
  + "([Bb]earer[ ]|sk-(?=[A-Za-z0-9_-]{16})|(?:npm|hf)_(?=[A-Za-z0-9]{16}))([A-Za-z0-9_-]{16}" + BODY + ")", "g");

// Documentation uses these in place of a real token.
const PREFIXED = new RegExp("^(?:" + STRICT_TOKEN.source + "|" + LOOSE_TOKEN.source + ")$");
const SAMPLE = /example|your[-_]|([A-Za-z0-9*])\1{7}/i;

// A password in a URL: postgres://admin:hunter2@db.example.com
const URL_PASSWORD = /:\/\/([^\s/:"'`[][^\s/:"'`]{0,127}|):((?:[^\s"'`@]|(?<=\w)'(?=\w)){1,512})@(?!sha256:)/g;
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\]|host)(?![\w.-])/;

const MARKER = /CPRV_[a-f0-9]{32}_END/;
const LITERAL = /^[\w.~!@#%&=+:/-]+$/;
const PUBLIC_KEY = /^(?:0x)?(?:0[23][a-f0-9]{64}|04[a-f0-9]{128})$/i;
const LOOKAHEAD = 256;
const END = "(?=$|[\\s\"'`,;)\\]}])";
const PATH = "[\\w$.?]{0,64}";

// Values that point at a secret instead of holding one, quoted or not.
const REFERENCE = new RegExp("^(?:\\$\\{|\\$\\(|\\{\\{|#\\{|%\\(|<%"
  + "|\\{[A-Za-z_]" + PATH + "\\}(?![A-Za-z0-9])"
  + "|\\$[A-Z_][A-Z0-9_]+(?=$|[\\s\"'`,;)\\]}/.:-])"
  + "|\\$(?:\\d{1,2}|[a-z_]{0,32}(?:key|secret|token|pass|pwd|password|auth|cred)[a-z_]{0,32})(?=$|[\\s\"'`,;)\\]}])"
  + "|~/[\\w./-]+(?=$|[\\s\"'`,;)\\]}]))");
// Already masked, with at most a prefix and four characters left: sk-ant-abcd…
const BLANKED = /^(?:<[^<>]*>|\[[A-Z_ ]+\]|your[-_ ][a-z_ -]*|[*•]+|(?:[a-z\d]{2,8}[-_]){0,3}\w{0,4}(?:[*•]{3,}|\.{3}|…|x{4,}))$/i;
// Interface text such as "password": "Forgot your password?"
const LABEL = /^(?=[^\d]*$)(?=.*\s)(?:\p{Lu}.*(?:[?:…]|\.{3})$|(?=.*\b(?:[Pp]asswords?|[Tt]okens?|[Ss]ecrets?|[Kk]eys?)\b)(?:\p{Lu}|.*[?.:!…]$))/u;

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
  new RegExp("^" + PATH + "(?:key|secret|token|password)(?=[,)](?:$|[\\s,;)\\]}]))", "i"),
  /^(?=[A-Za-z$.]{0,64}(?:[a-z][A-Z]|_))[A-Za-z_$][A-Za-z_$.]{0,64}(?=[,)](?:$|[\s,;)\]}]))/,
  // "secret: {", "token: |", "**token:** text"
  /^[^\w\s"'`]{1,2}(?=$|[\s"'`])/,
  // API_KEY=<your key>
  /^<[\w -]{1,64}>/,
];

// In PASSWORD=… at the start of a line, as in an .env file, a value is text
// unless all of it is a constant, a placeholder or a call.
const ENV_LINE = /(?:^|[\r\n])[ \t]*(?:export[ \t]+)?[A-Z][A-Z0-9_]*$/;
const ENV_CODE = [
  new RegExp("^(?:null|undefined|[Tt]rue|[Ff]alse|None|nil|NULL|\\{\\}|\\[\\]|\\(\\)|%[drsv])" + END),
  /^[A-Za-z_][\w.]{0,64}(?:\([^\r\n]*\)|\[[^\r\n]*\]);?(?=\s|$)/,
  /^[^\w\s"'`]{1,2}(?=$|[\s"'`])/,
  /^<[\w -]{1,64}>/,
];

// Values that are only code when a space follows the separator.
const SPACED_CODE = [
  /^\d{1,2}[,;)\]}]{0,3}(?=$|[\s"'`])/,
  /^\$[a-z_]{2,64}(?=$|[\s"'`,;)\]}/.:-])/,
  /^\$\w{1,64}->/,
  // :token in SQL, *default in YAML, module.password.result
  /^[:*][a-z_]{2,64}(?=$|[\s"'`,;)\]}])/,
  /^[a-z_]{1,64}(?:\.[a-z_]{1,64}){2,}[ \t]*(?=$|[\r\n])/i,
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
// "read-only" and "tool_use" are not: they need a digit, a symbol or more words.
const distinctive = (value, name) => value.length >= (ACCESS_NAME.test(name) ? 8 : 12) && /\p{L}/u.test(value)
  && (/[^\p{L}\s_./:-]/u.test(value) || (value.length >= 20 && !/^\p{L}+(?:[_./:-]\p{L}+){0,2}$/u.test(value))
    || /^(?=.*\p{Ll}\p{Lu}+\p{Ll}+\p{Lu})\p{L}{20,}$/u.test(value));

const readable = value => !/[\p{L}\p{N}]/u.test(value) && value.length < 4
  || (value.length <= LOOKAHEAD && (REFERENCE.test(value) || BLANKED.test(value) || LABEL.test(value)
    || (SAMPLE.test(value) && PREFIXED.test(value)))) || MARKER.test(value);

// True for the name of a setting whose value is a secret.
export const credentialName = name => FIELD.test(name) && !ORDINARY.test(name);

// Each value ends at the next match of a pattern. Many names can share one long
// line, so remember the last end instead of scanning it again.
function finder(text, pattern) {
  let from = 0;
  let to = -1;
  return start => {
    if (start < from || start > to) {
      pattern.lastIndex = start;
      from = start;
      to = pattern.exec(text)?.index ?? text.length;
    }
    return to;
  };
}

const boundaries = text => {
  // A quote ends a value unless text follows it. A separator does when another
  // name comes next, as in "Password=…;Database=…".
  const quote = "[\"'`](?=$|[\\s,;:)\\]}\"'`+.\\\\<>|&])";
  const next = "|[;,&](?=[A-Za-z_][\\w.-]{0,40}=(?!=))";
  return {
    line: finder(text, /[\r\n]/g),
    value: finder(text, new RegExp("\\s|" + quote + next, "g")),
    query: finder(text, new RegExp("[\\s&#]|" + quote, "g")),
  };
};

// Closing punctuation at the end of a value stays readable.
function withoutClosers(text, start, end) {
  while (end > start && ",;)]}".includes(text[end - 1])) end--;
  return end;
}

function quotedEnd(text, start, escapes, quote, lineEnd) {
  if (!escapes && text.startsWith(quote.repeat(2), start)) {
    const close = text.indexOf(quote.repeat(3), start + 2);
    return { start: start + 2, end: close === -1 ? lineEnd(start + 2) : close };
  }
  const limit = lineEnd(start);
  let slashes = 0;
  for (let at = start; at < limit; at++) {
    if (text[at] === quote && (escapes ? slashes <= escapes : slashes % 2 === 0)) return { start, end: at - (escapes ? slashes : 0) };
    slashes = text[at] === "\\" ? slashes + 1 : 0;
  }
  return { start, end: withoutClosers(text, start, limit) };
}

// "name" is given when it does not come right before the value.
function assignedValue(text, match, ends, label) {
  const [found, separator] = match;
  const before = text.slice(Math.max(0, match.index - 80), match.index + found.search(/["'\\\s:=]|$/));
  const name = label ?? NAME_CHARACTERS.exec(before)[0];
  if (ORDINARY.test(name)) return;
  // https://x-access-token:… is a user name. URL passwords have their own rule.
  if (separator === ":" && /:\/\/[^\s/@:]*$/.test(before)) return;
  let start = match.index + found.length;
  const from = start;
  while (/[ \t\u00a0]/.test(text[start] ?? "")) start++;
  const spaced = start > from;
  const opening = /^(\\*)(["'`])/.exec(text.slice(start, start + 9));
  const rest = text.slice(start, start + LOOKAHEAD);
  if (opening) {
    const [whole, { length: escapes }, quote] = opening;
    if (CLOSING_QUOTE.test(rest.slice(whole.length))) return;
    return { name, quoted: true, ...quotedEnd(text, start + whole.length, escapes, quote, ends.line) };
  }
  const env = separator === "=" && !spaced && ENV_LINE.test(before);
  if (separator === "=>" || REFERENCE.test(rest) || (env ? ENV_CODE : CODE).some(pattern => pattern.test(rest))) return;
  if (DECLARED.test(before)) return;
  if (spaced && (SPACED_CODE.some(pattern => pattern.test(rest))
    || (separator === ":" ? PROSE : COPIED).test(rest))) return;
  const query = /[?&]/.test(before[before.length - name.length - 1] ?? "");
  const end = (query ? ends.query : ends.value)(start);
  return { name, start, end: withoutClosers(text, start, end) };
}

// Public spans by position. They never contain each other, except by accident.
function publicIndex(spans) {
  const sorted = spans.filter(span => span.policy === "public").sort((first, second) => first.start - second.start);
  return (start, end) => {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sorted[middle].start < start) low = middle + 1; else high = middle;
    }
    const found = [];
    for (; low < sorted.length && sorted[low].start < end; low++) if (sorted[low].end <= end) found.push(sorted[low]);
    return found;
  };
}

// "account_key: [d34db33f/84h]xpub…/0/*" holds a verified public value and
// notation. A payment name such as bob@example.com is not proof of that.
function publicWallet(text, start, end, values) {
  const verified = values.filter(span => !text.slice(span.start, span.end).includes("@"));
  if (!verified.length) return false;
  let rest = "";
  let cursor = start;
  for (const span of verified) {
    rest += text.slice(cursor, span.start) + " ";
    cursor = Math.max(cursor, span.end);
  }
  return !/[A-Za-z0-9+_-]{10}/.test(rest + text.slice(cursor, end));
}

// The password can hold "@" and "/", so look for the last "@" before the host ends.
function* urlPasswords(text) {
  for (const match of text.matchAll(URL_PASSWORD)) {
    const [whole, user, first] = match;
    // A port or a path: http://localhost:3000/@scope, git@example.com:org/repo@v1
    if (/^(?:\d{1,5}(?:[/?#,&]|$(?=\D))|\/)/.test(first) || (user.includes("@") && first.includes("/"))) continue;
    const start = match.index + whole.length - 1 - first.length;
    let end = start + first.length;
    for (;;) {
      const more = /^@[^\s/?#,"'`<>@]{0,256}(?=@)/.exec(text.slice(end, end + 260));
      if (!more) break;
      end += more[0].length;
    }
    yield { start, end, local: LOCAL_HOST.test(text.slice(end + 1, end + 16)) };
  }
}

// "spans" holds what other detectors found. A verified public value, such as an
// xpub in "account_key: xpub…", stays public. With "literal", as in tool schemas,
// a name counts only next to a distinctive value and not in a pattern, since a
// match there rejects the request.
export function findCredentials(text, field, spans, add, { literal = false } = {}) {
  const publicWithin = publicIndex(spans);
  const ends = boundaries(text);
  const named = (name, start, end, { quoted = false, whole = false } = {}) => {
    const value = text.slice(start, end);
    if (!value || readable(value)) return false;
    if (literal && (!distinctive(value, name) || !LITERAL.test(value))) return false;
    if (quoted && ((!whole && /^\$[a-z_]+$/.test(value)) || (!ACCESS_NAME.test(name) && IDENTIFIER.test(value)))) return false;
    if (!PRIVATE_NAME.test(name) && (PUBLIC_KEY.test(value) || publicWallet(text, start, end, publicWithin(start, end)))) return false;
    add(start, end, "hidden", distinctive(value, name) ? NAMED : WEAK);
    return true;
  };
  if (credentialName(field)) named(field, 0, text.length, { quoted: true, whole: true });
  // Names inside an accepted value belong to it.
  const scan = (pattern, read) => {
    let until = 0;
    for (const match of text.matchAll(pattern)) {
      if (match.index < until) continue;
      const value = read(match);
      if (value && named(value.name, value.start, value.end, value)) until = value.end;
    }
  };
  scan(ASSIGNMENT, match => assignedValue(text, match, ends));
  scan(INDIRECT, match => {
    const start = match.index + match[0].length;
    const name = NAME_CHARACTERS.exec(text.slice(Math.max(0, match.index - 64), match.index
      + new RegExp(NAMES, "i").exec(match[0])[0].length))[0];
    if (ORDINARY.test(name) || CLOSING_QUOTE.test(text.slice(start + 1, start + LOOKAHEAD))) return;
    return { name, quoted: true, ...quotedEnd(text, start + 1, 0, text[start], ends.line) };
  });
  scan(LOOSE_ASSIGNMENT, match => {
    const start = match.index + match[0].length;
    return { name: "password", start, end: withoutClosers(text, start, ends.value(start)) };
  });
  scan(NAMED_VALUE, match => credentialName(match[1])
    && assignedValue(text, Object.assign([match[0], ":"], { index: match.index }), ends, match[1]));
  for (const match of text.matchAll(STRICT_TOKEN)) {
    if (!SAMPLE.test(match[0])) add(match.index, match.index + match[0].length);
  }
  for (const match of text.matchAll(LOOSE_TOKEN)) {
    const [whole, prefix, body] = match;
    if (!/[0-9A-Z]/.test(body) || SAMPLE.test(body)) continue;
    add(match.index + (/^bearer $/i.test(prefix) ? prefix.length : 0), match.index + whole.length);
  }
  const passwords = [];
  for (const { start, end, local } of urlPasswords(text)) {
    if (!literal || !local) named("password", start, end);
    passwords.push({ start, end });
  }
  // "hunter2@db.example.com" is not a payment address here, and neither is a
  // placeholder in the same position. Keep the host.
  if (passwords.length) {
    let kept = 0;
    for (const span of spans) {
      let low = 0;
      let high = passwords.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (passwords[middle].end <= span.start) low = middle + 1; else high = middle;
      }
      const password = passwords[low];
      if (span.policy === "public" && password && span.start >= password.start && span.start < password.end && span.end > password.end) continue;
      spans[kept++] = span;
    }
    spans.length = kept;
  }
}
