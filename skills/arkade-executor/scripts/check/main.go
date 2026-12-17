// Runs a template through executord's own engine, with no executor and no network:
//
//	go run . [-operator <hex>] [-exit-delay <n>] <template.json> <delegation.json|-> <artifact.json>...
//
// It prints the ids the executor will return, and, given a delegation, the script each input
// resolves to. Pass the operatorPubkey of the executor's /v1/info and the unilateralExitDelay of
// arkd's /v1/info to get the scripts of that network; the ids do not depend on them.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"os"

	arklib "github.com/arkade-os/arkd/pkg/ark-lib"
	"github.com/arkade-os/executor/pkg/template"
	"github.com/arkade-os/executor/pkg/template/artifact"
	"github.com/btcsuite/btcd/btcec/v2"
	"github.com/btcsuite/btcd/btcec/v2/schnorr"
	"github.com/btcsuite/btcd/txscript/v2"
)

type report struct {
	Artifacts map[string]string `json:"artifacts"`
	Template  string            `json:"template,omitempty"`
	Type      string            `json:"type,omitempty"`
	Inputs    []input           `json:"inputs,omitempty"`
}

type input struct {
	Name     string `json:"name"`
	Script   string `json:"script"`
	Locktime uint32 `json:"locktime,omitempty"`
}

func main() {
	operator := flag.String("operator", "", "operatorPubkey of /v1/info, 33 bytes hex")
	exitDelay := flag.Uint("exit-delay", 0, "unilateralExitDelay of arkd's /v1/info")
	flag.Parse()
	if flag.NArg() < 3 {
		fail("usage: check [-operator hex] [-exit-delay n] <template> <delegation|-> <artifact>...")
	}
	r, err := check(flag.Arg(0), flag.Arg(1), flag.Args()[2:], *operator, *exitDelay)
	// check always returns a report of plain strings, so MarshalIndent can't fail.
	out, _ := json.MarshalIndent(r, "", "  ")
	fmt.Println(string(out))
	if err != nil {
		fail(err.Error())
	}
}

func check(
	tmplPath, delegationPath string, artifacts []string, operator string, exitDelay uint,
) (*report, error) {
	r := &report{Artifacts: map[string]string{}}
	docs := map[string][]byte{}
	for _, p := range artifacts {
		raw, err := os.ReadFile(p)
		if err != nil {
			return r, err
		}
		a, err := artifact.Parse(raw)
		if err != nil {
			return r, fmt.Errorf("%s: %w", p, err)
		}
		docs[a.ID()], r.Artifacts[p] = raw, a.ID()
		// registration recomputes the compiler's codeHash, and refuses an artifact it cannot
		if _, err := a.CodeHash(); err != nil {
			return r, fmt.Errorf("%s: %w", p, err)
		}
	}
	raw, err := os.ReadFile(tmplPath)
	if err != nil {
		return r, err
	}
	tmpl, err := template.Parse(raw, docs)
	if err != nil {
		return r, err
	}
	r.Template, r.Type = tmpl.ID(), string(tmpl.Type())
	if err := registrable(tmpl); err != nil {
		return r, err
	}
	if delegationPath == "-" {
		return r, nil
	}
	var d struct {
		Variables map[string]string `json:"variables"`
	}
	if raw, err = os.ReadFile(delegationPath); err != nil {
		return r, err
	}
	if err = json.Unmarshal(raw, &d); err != nil {
		return r, err
	}
	vars := map[string][]byte{}
	for name, v := range d.Variables {
		raw, err := hex.DecodeString(v)
		if err != nil || hex.EncodeToString(raw) != v {
			return r, fmt.Errorf("variable %q is not lower-case hex: %q", name, v)
		}
		vars[name] = raw
	}
	keys := template.Keys{BatchCosigner: placeholder("batch cosigner"), ExitDelay: relative(exitDelay)}
	if keys.Operator, err = key(operator, "operator"); err != nil {
		return r, err
	}
	inst, err := tmpl.Instantiate(template.Context{Keys: keys, Variables: vars})
	if err != nil {
		return r, err
	}
	for slot, s := range tmpl.Inputs() {
		if cosigned(inst.Tapscripts(slot), keys.BatchCosigner) {
			return r, fmt.Errorf("input %q: a leaf names <BATCH_COSIGNER_KEY>, which a delegation refuses", s.Name)
		}
		in := input{Name: s.Name, Script: hex.EncodeToString(inst.PkScript(slot))}
		if lt, ok := inst.Locktime(slot); ok {
			in.Locktime = uint32(lt)
		}
		r.Inputs = append(r.Inputs, in)
	}
	if err := inst.OfflineSpend(tmpl.Type() == template.Onchain); err != nil {
		return r, err
	}
	return r, nil
}

// registrable applies the rules executord adds to the engine's when a template is registered or
// delegated.
func registrable(tmpl *template.Template) error {
	switch {
	case (tmpl.Type() == template.Virtual || tmpl.Type() == template.Onchain) && !tmpl.Arkade():
		return fmt.Errorf("%s templates must carry an arkade packet: spend a function with a covenant", tmpl.Type())
	case tmpl.Type() == template.Onchain && !tmpl.PaysFees():
		return fmt.Errorf("onchain templates must pay their fee")
	case len(tmpl.Triggers()) > 1:
		return fmt.Errorf("a trigger of several rules is not served")
	case tmpl.NamesEmulatorKey():
		return fmt.Errorf("a contract names <EMULATOR_KEY:fn>, which a delegation refuses: name <OPERATOR_KEY:fn>")
	}
	return nil
}

// cosigned reports whether a leaf pushes the batch cosigner's x-only key.
func cosigned(tapscripts []string, batchCosigner *btcec.PublicKey) bool {
	key := schnorr.SerializePubKey(batchCosigner)
	for _, leaf := range tapscripts {
		script, err := hex.DecodeString(leaf)
		if err != nil {
			return false
		}
		tok := txscript.MakeScriptTokenizer(0, script)
		for tok.Next() {
			if bytes.Equal(tok.Data(), key) {
				return true
			}
		}
	}
	return false
}

func key(given, seed string) (*btcec.PublicKey, error) {
	if given == "" {
		return placeholder(seed), nil
	}
	raw, err := hex.DecodeString(given)
	if err != nil {
		return nil, err
	}
	return btcec.ParsePubKey(raw)
}

// arkd's unilateralExitDelay counts seconds from 512 on, blocks below, as the executor reads it.
// Without one, a placeholder delay lets a contract naming <OPERATOR_EXIT_DELAY> resolve.
func relative(delay uint) arklib.RelativeLocktime {
	switch {
	case delay == 0:
		return arklib.RelativeLocktime{Type: arklib.LocktimeTypeSecond, Value: 512}
	case delay >= 512:
		return arklib.RelativeLocktime{Type: arklib.LocktimeTypeSecond, Value: uint32(delay)}
	}
	return arklib.RelativeLocktime{Type: arklib.LocktimeTypeBlock, Value: uint32(delay)}
}

// placeholder keys are derived from a label, so they do not collide with the small private keys
// tests often use for owners
func placeholder(seed string) *btcec.PublicKey {
	sum := sha256.Sum256([]byte("arkade-executor check " + seed))
	_, pub := btcec.PrivKeyFromBytes(sum[:])
	return pub
}

func fail(msg string) {
	fmt.Fprintln(os.Stderr, msg)
	os.Exit(1)
}
