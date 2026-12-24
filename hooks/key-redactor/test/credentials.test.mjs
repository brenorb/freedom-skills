import assert from "node:assert/strict";
import { test } from "node:test";
import { PrivacySession } from "../lib/session.mjs";
import { address, npub, pubkey, seed, xpub } from "./vectors.mjs";

const MARKERS = /CPRV_[a-f0-9]{32}_END/g;
const session = (mode = "filter") => new PrivacySession({ mode });
const body = "a1B2c3D4e5F6g7H8i9J0";

// "[[…]]" marks what must be masked. Every value is made up.
const SECRETS = [
  // Known prefixes, with or without a name in front.
  "key [[sk-proj-" + body + "]] ok", "[[sk-ant-api03-" + body + "-_x]]", "[[sk-or-v1-" + body + "]]", "[[sk-" + body + "]]",
  "[[xoxb-" + body + "]]", "[[glpat-" + body + "]]", "[[AIza" + body + "]]", "[[ghp_" + body + "]]", "[[github_pat_" + body + "_x]]",
  "[[npm_" + body + "]]", "[[hf_" + body + "]]", "[[sk_live_" + body + "]]", "[[AKIAIOSFODNN7EXAMPLE]].",
  "Authorization: Bearer [[" + body + "==]]", "jwt [[eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abc_def-123]].",
  "log line\\n[[sk-ant-" + body + "]]\\nnext",
  // Values after a name.
  "PASSWORD=[[hunter2]]", "DB_PASSWORD=[[p@ss,w0rd;!]] # note", "password:   [[hunter2]]", "password   = [[hunter2]]",
  'password := "[[hunter2]]"', "'password' => '[[hunter2]]',", "clientSecret: '[[it is here]]',", 'password="[[correct horse battery]]" # note',
  'password="[[ab\\"cd]]" x', '{\\"password\\": \\"[[hunter2]]\\"} trailing', 'password="[[hunter2]]', "password = '''[[two\nlines]]'''",
  'const password = "[[hunter2]]"', 'self.password = "[[hunter2]]"', "X-Api-Key: [[abc123]]", "PASSWORD=[[nullify]]", "PASSWORD=[[await]]",
  "login(password=[[hunter2]], user=bob);", "{token: [[abc123]]}", "password = [[hunter2]];", "password: [[hunter2]] and user bob",
  "https://example.com/?api_key=[[abc123]]&page=2",
  // Passwords in URLs. The host stays readable.
  "postgres://admin:[[hunter2]]@db.example.com:5432/app", "https://me:[[ghp_" + body + "]]@github.com/a/b",
];

const READABLE = [
  // Words that only start like a token.
  "risk-averse-people-do-this-often", "sk-loading-indicator-wrapper-large", "pip install sk-learn", "npm_lifecycleeventnames",
  "npm_config_registry_url=https://example.com", "http://localhost:3000/path", "Bearer authentication-is-required",
  // References and code.
  "TOKEN=$OTHER", 'TOKEN="$OTHER"', 'croc_secret="$code"', "TOKEN=$(gh auth token)", "token: ${{ secrets.GITHUB_TOKEN }}",
  "postgres://{user}:{password}@{host}/db", "https://example.com?token={token}", "token = await getToken();", "token = getToken()",
  "const token = other", "let apiKey = config.apiKey;", 'api_key = os.environ["API_KEY"]', "self.token = token", "$token = $request->token;",
  "login(password=password, token=user_token)", "login(username: string, password: string): void", "token: string | null = null,",
  "if (token === null || password == other) {", "Token::new() && token => token.id", "next_key = last_key + 1", "token = previous or None",
  "fn sign(secret_key: &[u8; 32], token: &str)", "let mut secret = [0; 32];", "sign(secretKey: Uint8Array, id: string)", 'token = header[len("x") :]',
  'log("token: " + token)', 'input("Password: ")', 'printf("token=%s", token)', "secret: {", "token: |", 'password=""',
  // Names, labels and prose.
  "primary_key: id", 'cache_key="orders.v1"', 'env_key="MY_SERVICE_VAR"', "next_page_token: CAUQAA", "cost_per_token = 0.0031",
  "pad_token: <pad>", "id-token: write", "max_tokens: 1000", '"forgot_password": "Forgot your password?"', "the secret garden, a token gesture",
  "    token: The user's API token.", "**Token:** required", "API_KEY=<your key>", "OPENAI_API_KEY=sk-...", "API_KEY=your_api_key_here",
];

test("API keys, passwords and tokens are masked and restored exactly", () => {
  for (const marked of SECRETS) {
    const [before, secret, after] = marked.split(/\[\[|\]\]/);
    const input = before + secret + after;
    const filter = session();
    const masked = filter.redact(input);
    assert.equal(masked.replace(MARKERS, "[[" + secret.replaceAll("$", "$$$$") + "]]"), marked);
    assert.equal(filter.restore(masked), input);
    for (const mode of ["watch-only", "redact"]) {
      const permanent = session(mode);
      assert.equal(permanent.restore(permanent.redact(input)).includes(secret), false, mode + ": " + marked);
    }
    assert.equal(session("trusted").redact(input), input);
  }
});

test("code, references, labels and prose stay readable", () => {
  for (const input of READABLE) assert.equal(session().redact(input), input);
});

test("structured fields use the same names", () => {
  const filter = session();
  const input = { user: "bob", password: "hunter2", accessToken: "abc", nested: { api_key: ["k1", "k2"] }, port: 80, primary_key: "id",
    next_page_token: "CAUQAA", secret: { type: "object" }, token: "${TOKEN}", max_tokens: 12, account_key: npub, blinding_key: "0x" + pubkey };
  const masked = filter.redact(input);
  for (const value of [masked.password, masked.accessToken, ...masked.nested.api_key]) assert.match(value, /^CPRV_[a-f0-9]{32}_END$/);
  assert.deepEqual({ ...masked, password: 0, accessToken: 0, nested: 0, account_key: 0 },
    { ...input, password: 0, accessToken: 0, nested: 0, account_key: 0 });
  assert.deepEqual(filter.restore(masked), input);
  assert.equal(JSON.parse(filter.redact(JSON.stringify(input))).password, masked.password);
});

test("a common word used as a password is masked in place and nowhere else", () => {
  const filter = session();
  const masked = filter.redact({ text: "POSTGRES_PASSWORD=postgres", command: "psql -U postgres", type: "postgres" });
  assert.match(masked.text, /^POSTGRES_PASSWORD=CPRV_/);
  assert.equal(masked.command, "psql -U postgres");
  assert.equal(masked.type, "postgres");
  assert.equal(filter.redact("postgres"), "postgres");
  // Distinctive values are found again without their name.
  const token = filter.redact("password=" + body).slice(9);
  assert.equal(filter.redact("error: " + body + " rejected"), "error: " + token + " rejected");
  // A value first seen as a weak password becomes strong once a prefix proves it.
  assert.equal(filter.redact("AKIAIOSFODNN7EXAMPLE and AKIAIOSFODNN7EXAMPLE").match(MARKERS).length, 2);
});

test("public wallet values keep their policy under a key name", () => {
  const watch = session("watch-only");
  for (const value of [xpub, npub]) assert.equal(watch.restore(watch.redact("account_key: " + value)), "account_key: " + value);
  const masked = watch.redact("wallet_password: " + address);
  assert.equal(watch.restore(masked), masked);
  assert.ok(!watch.redact("token=" + seed.replaceAll(" ", "-")).includes("abandon"));
});

test("masking is stable, and credentials written by the model run unchanged", () => {
  const watch = session("watch-only");
  const once = watch.redact("export API_KEY=abc123 PASSWORD='hunter2'");
  assert.equal(watch.redact(once), once);
  const command = { cmd: "PGPASSWORD=postgres psql -h localhost" };
  assert.deepEqual(watch.restore(command), command);
  assert.match(watch.redact(command).cmd, /^PGPASSWORD=CPRV_/);
});

test("a stored session keeps credential placeholders without their values", () => {
  const first = session("watch-only");
  const text = "password=hunter2 token=" + body;
  const masked = first.redact(text);
  const snapshot = JSON.parse(JSON.stringify(first.snapshot()));
  assert.ok(!JSON.stringify(snapshot).includes("hunter2") && !JSON.stringify(snapshot).includes(body));
  assert.equal(new PrivacySession({ mode: "watch-only", snapshot }).redact(text), masked);
});

test("long input without separators stays fast", () => {
  for (const input of ["a".repeat(2_000_000), "token".repeat(200_000), "://a:".repeat(200_000), "password: ".repeat(100_000),
    "sk-".repeat(400_000), "password=" + "x".repeat(1_000_000), "password=\"" + "\\".repeat(500_000)]) {
    const start = performance.now();
    session().redact(input);
    assert.ok(performance.now() - start < 5000, input.slice(0, 12));
  }
});
