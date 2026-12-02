//! Generic offline Simplicity execution fixture. Contains no policy expectations.
//! Copy to tests/common/mod.rs. See references/testing.md for usage.
#![allow(dead_code)]
use simplex::simplicityhl::ast::ElementsJetHinter;
use simplex::simplicityhl::elements::{self, confidential, hashes::sha256};
use simplex::simplicityhl::resolution::DependencyMapBuilder;
use simplex::simplicityhl::simplicity::jet::Elements;
use simplex::simplicityhl::simplicity::jet::elements::{ElementsEnv, ElementsUtxo};
use simplex::simplicityhl::simplicity::node::{ConstructNode, CoreConstructible, SimpleFinalizer};
use simplex::simplicityhl::simplicity::{BitMachine, Cmr, Word, bitcoin::secp256k1, types};
use simplex::simplicityhl::source::{CanonPath, CanonSourceFile};
use simplex::simplicityhl::{
    Arguments, TemplateAst, UnstableFeatures, Value, WitnessNameToValueMap, WitnessValues,
};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

/// One transaction input and the UTXO it spends.
#[derive(Clone, Debug)]
pub struct Input {
    pub txid: [u8; 32],
    pub vout: u32,
    pub sequence: u32,
    pub asset: [u8; 32],
    pub amount: u64,
    pub script: Vec<u8>,
    pub script_sig: Vec<u8>,
    /// Annex bytes after the 0x50 prefix.
    pub annex: Option<Vec<u8>>,
    /// Explicit new-issuance asset amount.
    pub issuance: Option<u64>,
}
impl Default for Input {
    fn default() -> Self {
        Input {
            txid: [0x0a; 32],
            vout: 0,
            sequence: 0xffff_fffe,
            asset: [1; 32],
            amount: 100_000,
            script: vec![0x51],
            script_sig: vec![],
            annex: None,
            issuance: None,
        }
    }
}

/// One explicit output. An empty script is a fee output.
#[derive(Clone, Debug)]
pub struct Output {
    pub asset: [u8; 32],
    pub amount: u64,
    pub script: Vec<u8>,
}
impl Default for Output {
    fn default() -> Self {
        Output { asset: [1; 32], amount: 99_000, script: vec![0x52] }
    }
}
impl Output {
    pub fn fee(amount: u64) -> Self {
        Output { amount, script: vec![], ..Default::default() }
    }
}

/// The spending transaction. Change any field with struct update syntax.
#[derive(Clone, Debug)]
pub struct Tx {
    pub version: u32,
    pub locktime: u32,
    pub inputs: Vec<Input>,
    pub outputs: Vec<Output>,
    /// Which input executes the program.
    pub index: usize,
    pub genesis: [u8; 32],
    pub internal_key: &'static str,
    /// Last-step edit of the raw transaction and UTXOs, for anything the fields do not cover
    /// (confidential values, nonces, proofs, reissuance).
    pub edit: Option<fn(&mut elements::Transaction, &mut Vec<ElementsUtxo>)>,
}
impl Default for Tx {
    fn default() -> Self {
        Tx {
            version: 2,
            locktime: 0,
            inputs: vec![Input::default()],
            outputs: vec![Output::default(), Output::fee(1_000)],
            index: 0,
            genesis: [0; 32],
            internal_key: "50929b74c1a04954b78b4b6035e97a5e078a5a0f28ec96d547bfee9ace803ac0",
            edit: None,
        }
    }
}
impl Tx {
    /// Default transaction whose only input has this sequence.
    pub fn sequence(sequence: u32) -> Self {
        Tx { inputs: vec![Input { sequence, ..Default::default() }], ..Default::default() }
    }
    /// Default transaction with this nLockTime and a non-final sequence.
    pub fn locktime(locktime: u32) -> Self {
        Tx { locktime, ..Default::default() }
    }
}

/// The environment a program executes in. Use it to assemble expected digests independently of
/// the contract, from native jets named as in references/jets.md.
pub struct Env(ElementsEnv<Arc<elements::Transaction>>);
impl Env {
    fn new(cmr: Cmr, tx: &Tx) -> Self {
        let mut input = vec![];
        let mut utxos = vec![];
        let mut annex = None;
        for (i, x) in tx.inputs.iter().enumerate() {
            let mut t = elements::TxIn {
                sequence: elements::Sequence(x.sequence),
                script_sig: elements::Script::from(x.script_sig.clone()),
                ..Default::default()
            };
            t.previous_output.txid = elements::Txid::from_byte_array(x.txid);
            t.previous_output.vout = x.vout;
            if let Some(amount) = x.issuance {
                t.asset_issuance.amount = confidential::Value::Explicit(amount);
                t.asset_issuance.asset_entropy = elements::AssetEntropy::from_byte_array([7; 32]);
            }
            if let Some(data) = &x.annex {
                let raw = [&[0x50], data.as_slice()].concat();
                t.witness.script_witness = elements::Witness::from(vec![vec![1u8], raw.clone()]);
                if i == tx.index {
                    annex = Some(raw);
                }
            }
            input.push(t);
            utxos.push(ElementsUtxo {
                script_pubkey: elements::Script::from(x.script.clone()),
                asset: confidential::Asset::Explicit(elements::AssetId::from_byte_array(x.asset)),
                value: confidential::Value::Explicit(x.amount),
            });
        }
        let output = tx
            .outputs
            .iter()
            .map(|x| elements::TxOut {
                asset: confidential::Asset::Explicit(elements::AssetId::from_byte_array(x.asset)),
                value: confidential::Value::Explicit(x.amount),
                script_pubkey: elements::Script::from(x.script.clone()),
                ..Default::default()
            })
            .collect();
        let mut raw = elements::Transaction {
            version: tx.version,
            lock_time: elements::LockTime::from_consensus(tx.locktime),
            input,
            output,
        };
        if let Some(edit) = tx.edit {
            edit(&mut raw, &mut utxos);
        }
        let control = [vec![0xbe], hex::decode(tx.internal_key).unwrap()].concat();
        Env(ElementsEnv::new(
            Arc::new(raw),
            utxos,
            tx.index as u32,
            cmr,
            elements::taproot::ControlBlock::from_slice(&control).unwrap(),
            annex,
            elements::BlockHash::from_byte_array(tx.genesis),
        ))
    }
    fn run(&self, name: &str, index: Option<u32>) -> simplex::simplicityhl::simplicity::Value {
        let jet: Elements = name.parse().unwrap_or_else(|_| panic!("no jet named {name}"));
        types::Context::with_context(|ctx| {
            let node = Arc::<ConstructNode>::jet(&ctx, &jet);
            let node = match index {
                Some(i) => {
                    let word = Arc::<ConstructNode>::const_word(&ctx, Word::u32(i));
                    Arc::<ConstructNode>::comp(&word, &node).unwrap()
                }
                None => node,
            };
            let commit = node.finalize_types_non_program().unwrap();
            let redeem = commit.finalize(&mut SimpleFinalizer::new(None.into_iter())).unwrap();
            BitMachine::for_program(&redeem).unwrap().exec(&redeem, &self.0).unwrap()
        })
    }
    /// Big-endian bytes of a jet without arguments, such as `env.jet("inputs_hash")`.
    pub fn jet(&self, name: &str) -> Vec<u8> {
        self.run(name, None).raw_byte_iter().collect()
    }
    /// Same for a jet that returns an option without arguments, such as `current_annex_hash`.
    pub fn jet_option(&self, name: &str) -> Option<Vec<u8>> {
        Some(self.run(name, None).as_right()?.raw_byte_iter().collect())
    }
    /// Same for an indexed jet that returns an option, such as `env.jet_at("output_hash", 0)`.
    pub fn jet_at(&self, name: &str, index: u32) -> Option<Vec<u8>> {
        Some(self.run(name, Some(index)).as_right()?.raw_byte_iter().collect())
    }
}

pub fn sha256(bytes: &[u8]) -> [u8; 32] {
    sha256::Hash::hash(bytes).to_byte_array()
}

fn key(index: usize) -> secp256k1::Keypair {
    let mut secret = [0; 32];
    secret[31] = index as u8;
    let secret = secp256k1::SecretKey::from_slice(&secret).unwrap();
    secp256k1::Keypair::from_secret_key(&secp256k1::Secp256k1::new(), &secret)
}

/// x-only public key of deterministic test key 1 through 8, as a SimplicityHL literal.
pub fn pubkey(index: usize) -> String {
    format!("0x{}", key(index).x_only_public_key().0)
}

/// SHA256 of that key's 32-byte x-only encoding, not of a compressed key.
pub fn pubkey_hash(index: usize) -> String {
    format!("0x{}", hex::encode(sha256(&key(index).x_only_public_key().0.serialize())))
}

#[derive(Debug)]
pub struct Failure {
    pub stage: &'static str,
    pub message: String,
}

/// One attempted spend. Values are SimplicityHL literals and may contain, anywhere inside them:
/// `@PK1`..`@PK8` x-only keys; `@SIG1`..`@SIG8` signatures over `sig_all_hash`;
/// `@MSG1`..`@MSG8` signatures over the digest given to `message`; `@INVALID`, 64 zero bytes.
pub struct Spend<'a> {
    source: String,
    params: HashMap<String, String>,
    witness: HashMap<String, String>,
    tx: Tx,
    signed: Option<Tx>,
    message: Option<Box<dyn Fn(&Env) -> [u8; 32] + 'a>>,
}
impl<'a> Spend<'a> {
    pub fn new(source: &str) -> Self {
        Spend {
            source: source.into(),
            params: HashMap::new(),
            witness: HashMap::new(),
            tx: Tx::default(),
            signed: None,
            message: None,
        }
    }
    pub fn param(mut self, name: &str, value: &str) -> Self {
        self.params.insert(name.into(), value.into());
        self
    }
    pub fn witness(mut self, name: &str, value: &str) -> Self {
        self.witness.insert(name.into(), value.into());
        self
    }
    /// The transaction the program executes in.
    pub fn tx(mut self, tx: Tx) -> Self {
        self.tx = tx;
        self
    }
    /// The transaction the signatures commit to, if it differs from the executed one. Use it to
    /// test what a signature does and does not cover.
    pub fn signed_tx(mut self, tx: Tx) -> Self {
        self.signed = Some(tx);
        self
    }
    /// Digest that `@MSGn` signs, computed from the signed transaction's environment.
    pub fn message(mut self, digest: impl Fn(&Env) -> [u8; 32] + 'a) -> Self {
        self.message = Some(Box::new(digest));
        self
    }

    /// Asserts that the program accepts.
    #[track_caller]
    pub fn accepts(self) {
        if let Err(e) = self.run() {
            panic!("expected acceptance, failed at {}: {}", e.stage, e.message);
        }
    }
    /// Asserts that the program itself rejects. A fixture or encoding mistake does not count.
    #[track_caller]
    pub fn rejects(self) {
        match self.run() {
            Ok(()) => panic!("expected rejection, but the program accepted"),
            Err(e) => assert_eq!(e.stage, "execution", "rejected for the wrong reason: {}", e.message),
        }
    }

    /// Stages: compilation, arguments, witness, satisfaction, execution.
    pub fn run(self) -> Result<(), Failure> {
        let fail = |stage| move |message: String| Failure { stage, message };
        let template = compile(&self.source).map_err(fail("compilation"))?;
        let mut args = HashMap::new();
        for (name, ty) in template.parameters().iter() {
            let text = self.params.get(name.as_str());
            let text = text.ok_or_else(|| fail("arguments")(format!("missing {}", name.as_str())))?;
            let text = (1..=8).fold(text.clone(), |t, i| t.replace(&format!("@PK{i}"), &pubkey(i)));
            let value = Value::parse_from_str(&text, ty);
            let value = value.map_err(|e| fail("arguments")(format!("{}: {ty}: {e}", name.as_str())))?;
            args.insert(name.clone(), value);
        }
        let program = template.instantiate(Arguments::from_map(args), false).map_err(fail("arguments"))?;
        let cmr = program.commit().cmr();

        let signed = Env::new(cmr, self.signed.as_ref().unwrap_or(&self.tx));
        let all = signed.0.c_tx_env().sighash_all().to_byte_array();
        let custom = self.message.as_ref().map(|digest| digest(&signed));
        let secp = secp256k1::Secp256k1::new();
        let sign = |digest: [u8; 32], i: usize| {
            let message = secp256k1::Message::from_digest(digest);
            format!("0x{}", secp.sign_schnorr_no_aux_rand(&message, &key(i)))
        };
        let mut values = HashMap::new();
        for (name, ty) in template.witness_types().iter() {
            let Some(text) = self.witness.get(name.as_str()) else { continue };
            let mut text = text.replace("@INVALID", &format!("0x{}", "00".repeat(64)));
            for i in 1..=8 {
                text = text.replace(&format!("@PK{i}"), &pubkey(i));
                text = text.replace(&format!("@SIG{i}"), &sign(all, i));
                if let Some(digest) = custom {
                    text = text.replace(&format!("@MSG{i}"), &sign(digest, i));
                }
            }
            let value = Value::parse_from_str(&text, ty);
            let value = value.map_err(|e| fail("witness")(format!("{}: {ty}: {e}", name.as_str())))?;
            values.insert(name.clone(), value);
        }
        for name in self.witness.keys() {
            if !template.witness_types().iter().any(|(n, _)| n.as_str() == name) {
                return Err(fail("witness")(format!("the program has no witness {name}")));
            }
        }
        let satisfied = program.satisfy(WitnessValues::from_map(values)).map_err(fail("satisfaction"))?;
        let env = Env::new(cmr, &self.tx);
        let redeem = satisfied.redeem().prune(&env.0).map_err(|e| fail("execution")(e.to_string()))?;
        let mut machine = BitMachine::for_program(&redeem).map_err(|e| fail("execution")(e.to_string()))?;
        machine.exec(&redeem, &env.0).map_err(|e| fail("execution")(e.to_string()))?;
        Ok(())
    }
}

/// Compiles `source` as if it were a file in `simf/`: `use crate::...` finds the project's modules and
/// `use NAME::...` the dependencies of Simplex.toml. Errors carry file, line and column.
pub fn compile(source: &str) -> Result<TemplateAst, String> {
    if source.trim_start().starts_with("mod unit_") {
        // Already flattened by `simplex build`, such as `ContractProgram::SOURCE`.
        return TemplateAst::new_with_unstable(source, &UnstableFeatures::all(), Box::new(ElementsJetHinter))
            .map_err(|errors| errors.to_string());
    }
    let text = |e: std::io::Error| e.to_string();
    let project = Path::new(env!("CARGO_MANIFEST_DIR"));
    let root = std::env::temp_dir().join(format!("simf-{}-{:?}", std::process::id(), std::thread::current().id()));
    let _ = std::fs::remove_dir_all(&root);
    copy(&project.join("simf"), &root).map_err(text)?;
    let path = root.join("entry_under_test.simf");
    std::fs::write(&path, source).map_err(text)?;
    let canon = |p: &Path| CanonPath::canonicalize(p).map_err(|e| e.to_string());
    let mut deps = DependencyMapBuilder::new();
    let config = std::fs::read_to_string(project.join("Simplex.toml")).unwrap_or_default();
    for line in config.lines().filter(|l| !l.trim_start().starts_with('#')) {
        let field = |key: &str| Some(line.split_once(&format!("{key} = \""))?.1.split_once('"')?.0.to_string());
        let dir = match (field("path"), field("git")) {
            (Some(path), _) => Some(project.join(path)),
            (_, Some(url)) => {
                let repo = url.trim_end_matches(".git").rsplit('/').next().unwrap_or("").to_string();
                let found = std::fs::read_dir(project.join("deps")).map_err(|_| "run `simplex install` first")?;
                found.flatten().map(|e| e.path()).find(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with(&repo)))
            }
            _ => continue,
        };
        let dir = dir.ok_or("run `simplex install` first")?.join("simf");
        let alias = line.split_once('=').map(|(name, _)| name.trim().to_string()).unwrap_or_default();
        deps.add_dependency(canon(&root)?, alias, canon(&dir)?);
    }
    let deps = deps.build(canon(&root)?).map_err(|e| e.to_string())?;
    let file = CanonSourceFile::new(canon(&path)?, source.into());
    TemplateAst::new_with_dep(file, &deps, &UnstableFeatures::all(), Box::new(ElementsJetHinter))
        .map_err(|errors| format!("\n{}", errors.render_to_string()))
}

fn copy(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let (from, to) = (entry.as_ref().unwrap().path(), to.join(entry?.file_name()));
        if from.is_dir() { copy(&from, &to)? } else { std::fs::copy(&from, &to).map(|_| ())? }
    }
    Ok(())
}
