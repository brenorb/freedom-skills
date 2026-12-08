#!/usr/bin/env python3
"""Auditable GPQA Diamond evaluation against an OpenAI-compatible /v1 endpoint."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import csv
import hashlib
import json
from pathlib import Path
import random
import re
import sys
import time
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import api, digest, write_json


def build(row, index, seed):
    choices = [row['Correct Answer'].strip()] + [row[f'Incorrect Answer {i}'].strip() for i in range(1, 4)]
    order = list(range(4))
    random.Random(seed + index).shuffle(order)
    prompt = ('Answer the following multiple choice question. Think step by step first. '
              'The last line must be exactly "Answer: X", where X is A, B, C, or D.\n\n'
              + row['Question'].strip() + '\n\n'
              + '\n'.join(f'{"ABCD"[i]}) {choices[j]}' for i, j in enumerate(order)))
    return prompt, 'ABCD'[order.index(0)]


def extract(text):
    # Only score an explicit final answer. Never guess from a letter in reasoning.
    text = text.split('</think>')[-1].strip()
    match = re.search(r'(?:^|\n)Answer:\s*([ABCD])\s*$', text, re.I)
    return match.group(1).upper() if match else None


def summarize(rows, expected, full):
    errors = sum(r['status'] == 'infrastructure_error' for r in rows)
    complete = len(rows) == expected and not errors
    correct = sum(r.get('correct', False) for r in rows)
    return {'status': ('complete' if full else 'smoke') if complete else 'incomplete',
            'expected_attempts': expected, 'received_attempts': len(rows), 'errors': errors,
            'correct': correct, 'accuracy': correct / expected if complete else None,
            'truncated': sum(r.get('finish_reason') == 'length' for r in rows),
            'no_answer': sum(r['status'] == 'response' and r.get('prediction') is None for r in rows)}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--csv', type=Path, required=True)
    p.add_argument('--base-url', default='http://localhost:8000/v1')
    p.add_argument('--model', required=True)
    p.add_argument('--output', type=Path, required=True, help='New directory; never reuse a previous run')
    p.add_argument('--limit', type=int)
    p.add_argument('--concurrency', type=int, default=1)
    p.add_argument('--attempts', type=int, default=1)
    p.add_argument('--seed', type=int, default=0)
    p.add_argument('--temperature', type=float, default=1.0)
    p.add_argument('--top-p', type=float, default=0.95)
    p.add_argument('--max-tokens', type=int, help='Omitted by default; record server-side output limits separately')
    p.add_argument('--reasoning-effort', help='Optional standard API reasoning_effort field')
    p.add_argument('--timeout', type=float, default=7200)
    a = p.parse_args()
    if min(a.concurrency, a.attempts, a.timeout) <= 0: p.error('counts/timeouts must be positive')
    if a.limit is not None and a.limit < 1: p.error('--limit must be positive')
    if a.max_tokens is not None and a.max_tokens < 1: p.error('--max-tokens must be positive')
    with a.csv.open(newline='', encoding='utf-8-sig') as f: rows = list(csv.DictReader(f))
    if not a.limit and len(rows) != 198: p.error('Full GPQA Diamond requires exactly 198 rows; use --limit for smoke')
    if a.limit: rows = rows[:a.limit]
    if not rows: p.error('Empty dataset')
    prompts = [build(row, i, a.seed) for i, row in enumerate(rows)]
    a.output.mkdir(parents=True, exist_ok=False)
    config = {k: str(v) if isinstance(v, Path) else v for k, v in vars(a).items()}
    config.update(dataset_sha256=digest(a.csv), parser='explicit-final-answer-v1', protocol='model-toolkit-gpqa-v1')
    write_json(a.output / 'config.json', config)

    def ask(index, attempt):
        prompt, gold = prompts[index]
        body = {'model': a.model, 'messages': [{'role': 'user', 'content': prompt}],
                'temperature': a.temperature, 'top_p': a.top_p}
        if a.max_tokens: body['max_tokens'] = a.max_tokens
        if a.reasoning_effort: body['reasoning_effort'] = a.reasoning_effort
        started = time.monotonic()
        record = {'index': index, 'attempt': attempt, 'gold': gold, 'request': body,
                  'question_sha256': hashlib.sha256(rows[index]['Question'].encode()).hexdigest()}
        try:
            response = api(a.base_url, 'chat/completions', body, a.timeout)
            choice = response['choices'][0]
            text = choice['message'].get('content') or ''
            if not isinstance(text, str): raise ValueError('Non-text message content')
            finish = choice.get('finish_reason')
            if finish not in ('stop', 'length'): raise ValueError('Unexpected finish reason: ' + str(finish))
            prediction = extract(text)
            record.update(status='response', prediction=prediction, correct=prediction == gold,
                          response=response, finish_reason=finish)
        except Exception as e:
            record.update(status='infrastructure_error', error_type=type(e).__name__)
        record['elapsed_seconds'] = time.monotonic() - started
        return record

    records = []
    with (a.output / 'attempts.jsonl').open('x', encoding='utf-8') as out, ThreadPoolExecutor(max_workers=a.concurrency) as pool:
        futures = [pool.submit(ask, i, trial) for trial in range(a.attempts) for i in range(len(rows))]
        for future in as_completed(futures):
            record = future.result()
            out.write(json.dumps(record) + '\n'); out.flush()
            records.append(record)
            print(f'{len(records)}/{len(futures)} {record["status"]}', flush=True)
    result = summarize(records, len(rows) * a.attempts, len(rows) == 198 and a.limit is None)
    write_json(a.output / 'summary.json', result)
    print(json.dumps(result, indent=2))
    return 0 if result['status'] != 'incomplete' else 2


if __name__ == '__main__': raise SystemExit(main())
