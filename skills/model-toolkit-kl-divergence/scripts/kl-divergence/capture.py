#!/usr/bin/env python3
"""Capture teacher-forced full-vocabulary FP32 logits from a Transformers-compatible model."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import digest, write_json


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--model', required=True)
    p.add_argument('--revision', required=True, help='Immutable source revision, including for local candidates')
    p.add_argument('--panel', type=Path, required=True, help='JSONL rows: {"id": "...", "input_ids": [...]}')
    p.add_argument('--output', type=Path, required=True, help='New directory')
    p.add_argument('--dtype', choices=['bfloat16', 'float16', 'float32'], default='bfloat16')
    p.add_argument('--trust-remote-code', action='store_true')
    a = p.parse_args()
    if not re.fullmatch('[0-9a-f]{40}', a.revision): p.error('--revision must be an immutable 40-character commit')
    import numpy as np
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer
    panel = [json.loads(line) for line in a.panel.read_text(encoding='utf-8').splitlines() if line.strip()]
    if not panel or len({r['id'] for r in panel}) != len(panel): p.error('Require nonempty panel with unique ids')
    for row in panel:
        if len(row['input_ids']) < 2 or any(type(x) is not int or x < 0 for x in row['input_ids']):
            p.error('Each sequence requires at least two valid token IDs')
    a.output.mkdir(parents=True, exist_ok=False)
    tok = AutoTokenizer.from_pretrained(a.model, revision=a.revision, trust_remote_code=a.trust_remote_code)
    identity = {'vocab': tok.get_vocab(), 'special_tokens': tok.special_tokens_map,
                'chat_template': tok.chat_template}
    tokenizer_hash = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()
    model = AutoModelForCausalLM.from_pretrained(a.model, revision=a.revision, device_map='auto',
               torch_dtype=getattr(torch, a.dtype), trust_remote_code=a.trust_remote_code).eval()
    lengths = [len(row['input_ids']) - 1 for row in panel]
    target = a.output / 'logits.npy'
    array = None
    offset = 0
    with torch.inference_mode():
        for row, length in zip(panel, lengths):
            ids = torch.tensor([row['input_ids']], device=model.get_input_embeddings().weight.device)
            logits = model(input_ids=ids, use_cache=False).logits[0, :-1].float().cpu().numpy()
            if not np.isfinite(logits).all(): raise ValueError('Non-finite logits; capture incomplete')
            if array is None:
                array = np.lib.format.open_memmap(target, mode='w+', dtype='float32', shape=(sum(lengths), logits.shape[-1]))
            array[offset:offset + length] = logits
            offset += length
            print(f'{offset}/{sum(lengths)} positions', flush=True)
    array.flush()
    positions = [{'id': row['id'], 'input_ids': row['input_ids']} for row in panel]
    write_json(a.output / 'manifest.json', {'model_id': a.model, 'model_revision': a.revision,
        'model_compute_dtype': a.dtype, 'capture_dtype': 'float32_logits',
        'tokenizer_sha256': tokenizer_hash, 'panel_sha256': digest(a.panel),
        'positions_sha256': hashlib.sha256(json.dumps(positions, sort_keys=True).encode()).hexdigest(),
        'logits_sha256': digest(target), 'vocab_size': array.shape[-1], 'sequence_lengths': lengths,
        'transformers_version': __import__('transformers').__version__, 'torch_version': torch.__version__})


if __name__ == '__main__': main()
