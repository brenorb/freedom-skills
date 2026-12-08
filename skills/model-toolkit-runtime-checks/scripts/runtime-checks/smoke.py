#!/usr/bin/env python3
"""Check served identity and exact arithmetic/JSON answers through the real API."""
import argparse
import json
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import api, write_json


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--base-url', default='http://localhost:8000/v1')
    p.add_argument('--model', required=True)
    p.add_argument('--output', type=Path, required=True)
    p.add_argument('--timeout', type=float, default=300)
    a = p.parse_args()
    result = {'model': a.model, 'checks': []}
    try:
        models = api(a.base_url, 'models', timeout=a.timeout)
        if a.model not in [m['id'] for m in models['data']]: raise ValueError('Requested model is not listed')
        result['checks'].append({'name': 'served_identity', 'pass': True})
        prompts = [('arithmetic', 'What is 17 * 19? Reply with only the integer.', False),
                   ('json', 'Return a JSON object with the single key answer and integer value 323.', True)]
        for name, prompt, structured in prompts:
            request = {'model': a.model, 'messages': [{'role': 'user', 'content': prompt}], 'temperature': 0}
            if structured: request['response_format'] = {'type': 'json_object'}
            response = api(a.base_url, 'chat/completions', request, a.timeout)
            content = response['choices'][0]['message'].get('content') or ''
            text = content.split('</think>')[-1].strip()
            try: passed = json.loads(text) == {'answer': 323} if structured else text == '323'
            except ValueError: passed = False
            result['checks'].append({'name': name, 'pass': passed, 'response': response})
    except Exception as e:
        result['checks'].append({'name': 'request', 'pass': False, 'error_type': type(e).__name__})
    result['status'] = 'pass' if len(result['checks']) == 3 and all(x['pass'] for x in result['checks']) else 'fail'
    write_json(a.output, result); print(json.dumps(result, indent=2))
    return int(result['status'] != 'pass')


if __name__ == '__main__': raise SystemExit(main())
