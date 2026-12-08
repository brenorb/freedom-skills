# Adapted from 0xSero/model-toolkit, MIT; see LICENSE in this directory.
import contextlib
import hashlib
import importlib.util
import io
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
import numpy as np

ROOT = Path(__file__).resolve().parents[2]


def tool_path(file):
    tool, rest = str(file).split('/', 1)
    return ROOT / 'skills' / ('model-toolkit-' + tool) / 'scripts' / tool / rest


sys.path.insert(0, str(ROOT / 'skills/model-toolkit-evidence/scripts'))
from common import digest


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, tool_path(file))
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    return module


gpqa = load('gpqa', 'gpqa-diamond/run.py')
kl = load('kl', 'kl-divergence/compare.py')
prune = load('prune', 'reap-pruning/plan.py')
throughput = load('throughput', 'throughput/analyze.py')


def cli(file, *args, **kwargs):
    with tempfile.TemporaryDirectory(prefix='model tools é ') as work:
        return subprocess.run([sys.executable, str(tool_path(file)), *map(str, args)],
                              capture_output=True, text=True, encoding='utf-8', cwd=work, **kwargs)


class MathTests(unittest.TestCase):
    def test_kl_identical(self):
        r = np.array([[1, 2, 3], [-5, 4, 9]], dtype='float32')
        values, agreement = kl.compare(r, r)
        np.testing.assert_allclose(values, 0, atol=1e-12); self.assertEqual(agreement, 1)

    def test_kl_known_direction(self):
        r = np.log(np.array([[0.75, 0.25]], dtype='float32'))
        c = np.log(np.array([[0.5, 0.5]], dtype='float32'))
        values, _ = kl.compare(r, c)
        self.assertAlmostEqual(values[0], .75*np.log(1.5)+.25*np.log(.5), places=7)
        self.assertNotAlmostEqual(values[0], kl.compare(c, r)[0][0], places=5)

    def test_kl_rejects_bad_inputs(self):
        r = np.zeros((2, 4), dtype='float32')
        for c in [np.zeros((2, 3), dtype='float32'), r.astype('float16'), r + np.nan]:
            with self.assertRaises(ValueError): kl.compare(r, c)

    def test_kl_manifest_alignment(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d); arr=np.zeros((4, 3), dtype='float32')
            for name in ['r', 'c']:
                np.save(d/f'{name}.npy', arr)
                m={'model_id':name,'model_revision':'a'*40, 'tokenizer_sha256':'b'*64,
                   'panel_sha256':'c'*64,'positions_sha256':'d'*64,'logits_sha256':digest(d/f'{name}.npy'),
                   'vocab_size':3,'sequence_lengths':[1,3],'capture_dtype':'float32_logits'}
                (d/f'{name}.json').write_text(json.dumps(m))
            args=['--reference',d/'r.npy','--candidate',d/'c.npy','--reference-manifest',d/'r.json',
                  '--candidate-manifest',d/'c.json','--output',d/'result.json','--bootstrap','10']
            proc=cli('kl-divergence/compare.py',*args)
            self.assertEqual(proc.returncode,0,proc.stderr)
            self.assertEqual(json.loads((d/'result.json').read_text())['mean'],0)
            m['positions_sha256']='e'*64; (d/'c.json').write_text(json.dumps(m))
            proc=cli('kl-divergence/compare.py',*args)
            self.assertNotEqual(proc.returncode,0);self.assertIn('alignment mismatch',proc.stderr)

    def test_pruning_preserves_specialist(self):
        mass=np.array([[[100,10,0]], [[0,0,2]]],float)
        self.assertEqual(prune.make_plan(mass,[3],2,'massmax')['layers']['3'],[0,2])
        self.assertEqual(prune.make_plan(mass,[3],2,'global')['layers']['3'],[0,1])

    def test_pruning_ties_and_invalid(self):
        mass=np.ones((2,2,4))
        self.assertEqual(prune.make_plan(mass,[3,5],2,'balanced')['layers']['5'],[0,1])
        for bad in [mass*np.nan, mass*0, -mass]:
            with self.assertRaises(ValueError): prune.make_plan(bad,[3,5],2,'balanced')
        with self.assertRaises(ValueError): prune.make_plan(mass,[3,5],5,'massmax')

    def trace(self):
        return {'model':'toy','runtime':'toy','content_class':'prose','cache':'cold','sampling':{},
                'thinking':False,'isl':1,'osl':3,'idle_verified':True,
                'streams':[{'id':'a','request_t':0,'events':[{'t':t,'token_id':1} for t in [1,2,3]]},
                           {'id':'b','request_t':0,'events':[{'t':t,'token_id':2} for t in [1.5,2.5,3.5]]}]}

    def test_throughput_common_window(self):
        result=throughput.analyze(self.trace())
        self.assertEqual(result['aggregate_tokens'],3)
        self.assertEqual(result['aggregate_tok_s'],2)
        self.assertEqual(result['ttft_seconds'],[1,1.5])

    def test_throughput_rejects_disjoint(self):
        trace=self.trace()
        for e in trace['streams'][1]['events']: e['t']+=10
        with self.assertRaises(ValueError): throughput.analyze(trace)

    def test_throughput_requires_exact_tokens(self):
        trace=self.trace(); del trace['streams'][0]['events'][0]['token_id']
        with self.assertRaises(ValueError): throughput.analyze(trace)


class GPQATests(unittest.TestCase):
    def test_strict_parser(self):
        self.assertEqual(gpqa.extract('Thinking\nAnswer: B'), 'B')
        self.assertIsNone(gpqa.extract('I considered A and B'))
        self.assertIsNone(gpqa.extract('Answer: A\nActually uncertain'))
        self.assertEqual(gpqa.extract('<think>Answer: A</think>Answer: C'),'C')

    def test_error_withholds_score(self):
        result=gpqa.summarize([{'status':'infrastructure_error'}],1,False)
        self.assertIsNone(result['accuracy']); self.assertEqual(result['status'],'incomplete')

    def test_truncation_separate(self):
        result=gpqa.summarize([{'status':'response','correct':False,'prediction':None,'finish_reason':'length'}],1,False)
        self.assertEqual(result['accuracy'],0); self.assertEqual(result['truncated'],1)

    def test_mock_api_cli_and_runtime(self):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args): pass
            def do_GET(self):
                self.send_response(200); self.end_headers(); self.wfile.write(b'{"data":[{"id":"toy"}]}')
            def do_POST(self):
                body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                prompt=body['messages'][0]['content']
                text='{"answer":323}' if 'response_format' in body else '323' if '17 * 19' in prompt else 'Answer: A'
                self.send_response(200); self.end_headers()
                self.wfile.write(json.dumps({'choices':[{'message':{'content':text},'finish_reason':'stop'}]}).encode())
        server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            with tempfile.TemporaryDirectory() as d:
                d=Path(d); csv=d/'toy.csv'
                csv.write_text('Question,Correct Answer,Incorrect Answer 1,Incorrect Answer 2,Incorrect Answer 3\nQ,A,B,C,D\n')
                base=f'http://127.0.0.1:{server.server_port}/v1'
                env=dict(os.environ,OPENAI_API_KEY='test-only-secret')
                proc=cli('gpqa-diamond/run.py','--csv',csv,'--model','toy','--base-url',base,
                         '--limit','1','--attempts','2','--output',d/'gpqa',env=env)
                self.assertEqual(proc.returncode,0,proc.stderr)
                summary=json.loads((d/'gpqa/summary.json').read_text())
                self.assertEqual(summary['received_attempts'],2)
                self.assertNotIn('test-only-secret',(d/'gpqa/attempts.jsonl').read_text())
                proc=cli('runtime-checks/smoke.py','--model','toy','--base-url',base,'--output',d/'smoke.json',env=env)
                self.assertEqual(proc.returncode,0,proc.stderr)
                self.assertEqual(json.loads((d/'smoke.json').read_text())['status'],'pass')
        finally: server.shutdown(); server.server_close(); thread.join()


class ArtifactTests(unittest.TestCase):
    def test_evidence_nested_manifest_and_tampering(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d);(d/'a').write_text('original');(d/'child').mkdir();(d/'child/SHA256SUMS').write_text('nested')
            self.assertEqual(cli('evidence/seal_evidence.py',d).returncode,0)
            self.assertIn('child/SHA256SUMS',(d/'SHA256SUMS').read_text())
            self.assertEqual(cli('evidence/seal_evidence.py',d,'--verify').returncode,0)
            (d/'a').write_text('changed')
            self.assertEqual(cli('evidence/seal_evidence.py',d,'--verify').returncode,1)

    def test_evidence_rejects_symlink(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d);(d/'a').write_text('a')
            try:
                (d/'link').symlink_to(d/'a')
            except OSError as error:
                self.skipTest(f'Symlink creation is unavailable: {error}')
            self.assertNotEqual(cli('evidence/seal_evidence.py',d).returncode,0)

    def test_calibration_missing_expert(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d);(d/'corpus.jsonl').write_text('{"id":"a","text":"hello","domain":"prose"}\n')
            np.savez(d/'routes.npz', counts=np.array([[4,0]]), layer_ids=np.array([3]))
            p=cli('calibration/check.py','--corpus',d/'corpus.jsonl','--routes',d/'routes.npz',
                  '--expected-layers',1,'--expected-experts',2,'--output',d/'report.json')
            self.assertEqual(p.returncode,1,p.stderr)

    def test_exl3_resume_rejects_override(self):
        p=cli('exl3-quantization/run.py','--work','work','--resume','--input','model','--dry-run')
        self.assertEqual(p.returncode,2)

    def test_exl3_rejects_nested_paths(self):
        p=cli('exl3-quantization/run.py','--input','model','--output','model/out','--work','work','--dry-run')
        self.assertEqual(p.returncode,2)

    def test_graph_log_rejects_eager(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'server.log';p.write_text('toy EXL3 CUDA graph capture complete\nApplication startup complete\nenforce_eager=True')
            self.assertEqual(cli('runtime-checks/assert_graph_runtime.py','--log',p,'--model','toy').returncode,1)

    def test_campaign_valid_and_invalid(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'campaign.json'
            data=json.loads((tool_path('exl3-quantization/campaign.example.json')).read_text())
            data['source']['revision']='a'*40
            p.write_text(json.dumps(data))
            result=cli('exl3-quantization/validate_campaign.py',p,'--require-infrastructure')
            self.assertEqual(result.returncode,0,result.stdout)
            data['calibration']['natural_topk_routing']=False
            p.write_text(json.dumps(data))
            self.assertEqual(cli('exl3-quantization/validate_campaign.py',p).returncode,1)

    def test_dry_launchers(self):
        examples={
          'terminal-bench':['--model','openai/toy','--jobs-dir','runs/toy'],
          'deep-swe':['--model','openai/toy','--jobs-dir','runs/toy'],
          'scicode':['--model','openai/toy','--test-data','data/test.h5','--output','runs/toy'],
          'lm-evaluation':['--tasks','gsm8k','--model-args','pretrained=toy','--output','runs/toy'],
          'reap-observation':['--model','owner/toy','--name','toy.pt'],
          'exl3-quantization':['--input','models/source','--output','models/dest','--work','runs/work']}
        for name,args in examples.items():
            result=cli(name+'/run.py',*args,'--dry-run')
            self.assertEqual(result.returncode,0,result.stderr)
            if name=='terminal-bench':
                self.assertIn('terminal-bench/terminal-bench-2-1',result.stdout)
                self.assertIn('--n-attempts 2',result.stdout)


if __name__ == '__main__': unittest.main()
