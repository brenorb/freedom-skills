#!/usr/bin/env python3
"""Count exact token emission events over a common all-stream wall-clock window."""
import argparse
import json
import math
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import write_json


def analyze(data):
    for field in ['model', 'runtime', 'content_class', 'cache', 'sampling', 'thinking', 'isl', 'osl']:
        if field not in data: raise ValueError('Missing metadata: ' + field)
    if data.get('idle_verified') is not True: raise ValueError('An exclusive idle gate is required')
    streams = data['streams']
    if not streams or len({s['id'] for s in streams}) != len(streams): raise ValueError('Need nonempty uniquely identified streams')
    times = []
    for stream in streams:
        events = stream['events']
        if len(events) < 2: raise ValueError('Each stream needs at least two timestamped emitted tokens')
        ts = [e['t'] for e in events]
        if not all(isinstance(t, (float, int)) and math.isfinite(t) for t in ts) or ts != sorted(ts):
            raise ValueError('Timestamps must be finite and monotonic in one shared clock')
        if any(type(e.get('token_id')) is not int or e['token_id'] < 0 for e in events):
            raise ValueError('Exact nonnegative token IDs required; text/SSE chunks are not token counts')
        if not isinstance(stream.get('request_t'), (int, float)) or not math.isfinite(stream['request_t']) or stream['request_t'] > ts[0]:
            raise ValueError('Invalid request start time')
        times.append(ts)
    start, end = max(ts[0] for ts in times), min(ts[-1] for ts in times)
    if end <= start: raise ValueError('No overlapping all-stream interval')
    counts = [sum(start < t <= end for t in ts) for ts in times]
    if min(counts) == 0: raise ValueError('A stream was silent in the common window')
    duration = end - start
    ttft = [ts[0] - s['request_t'] for ts, s in zip(times, streams)]
    return {'window_start': start, 'window_end': end, 'seconds': duration,
            'aggregate_tokens': sum(counts), 'aggregate_tok_s': sum(counts) / duration,
            'per_stream_tok_s': [n / duration for n in counts], 'ttft_seconds': ttft,
            'counting_interval': '(start, end]', 'source_metadata': {k: v for k, v in data.items() if k != 'streams'}}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--trace', type=Path, required=True)
    p.add_argument('--output', type=Path, required=True)
    a = p.parse_args()
    result = analyze(json.loads(a.trace.read_text(encoding='utf-8')))
    write_json(a.output, result); print(json.dumps(result, indent=2))


if __name__ == '__main__': main()
