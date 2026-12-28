import copy
import json
import unittest
from test_signing import vectors
from test_transactions import trace
from test_p2pkh import adapter


class ExecutionTests(unittest.TestCase):
    def test_signed_inputs_and_experiments(self):
        for vector in vectors():
            trace = vector['trace']
            for index, script in enumerate(trace['transaction']['previousScripts']):
                for experiment, error in [('original', None), ('key', 'EQUALVERIFY_FAILED'), ('signature', 'CHECKSIG_FAILED'), ('output', 'CHECKSIG_FAILED')]:
                    request = dict(kind='execution', execution=dict(hex=trace['steps'][0]['hex'], previousScript=script, inputIndex=index, experiment=experiment))
                    result = json.loads(adapter.trace_lesson(json.dumps(request)))['execution']
                    self.assertEqual(result['error']['code'] if result['error'] else None, error)
                    self.assertEqual(result['success'], error is None)
                    for before, after in zip(result['steps'], result['steps'][1:]):
                        self.assertEqual(before['stack_after'], after['stack_before'])
                    namespace = {}
                    exec(result['python'], namespace)
                    self.assertEqual(namespace['result']['steps'], result['steps'])

    def test_all_legacy_modes_execute_and_respect_their_output_scope(self):
        for request, mode, index, expected in sighash_requests():
            with self.subTest(mode=mode, index=index, experiment=request['execution']['experiment']):
                execution = adapter.trace_execution(request)['execution']
                self.assertEqual(execution['success'], expected, execution['error'])
                self.assertEqual(execution['sighash'], adapter.SIGHASH_NAMES[mode])

    def test_wrong_key_stops_at_equalverify(self):
        trace = vectors()[0]['trace']
        result = adapter.trace_execution(dict(execution=dict(hex=trace['steps'][0]['hex'], previousScript=trace['transaction']['previousScripts'][0], inputIndex=0, experiment='key')))['execution']
        self.assertEqual(result['error']['code'], 'EQUALVERIFY_FAILED')
        self.assertEqual(result['steps'][-1]['instruction'], 'OP_EQUALVERIFY')


def sighash_requests():
    """Every legacy mode on two inputs, before and after output 1 is edited."""
    requests = []
    for index in (0, 1):
        for mode in adapter.SIGHASH_NAMES:
            request = copy.deepcopy(vectors()[-1]['input'])
            request['transaction']['inputs'][index]['sighashType'] = mode
            signed = trace(request)
            for experiment in ('original', 'output'):
                execution = dict(hex=signed['steps'][0]['hex'], previousScript=signed['transaction']['previousScripts'][index],
                                 inputIndex=index, experiment=experiment)
                committed = mode & 31 == 1 or (mode & 31 == 3 and index == 0)
                requests.append((dict(kind='execution', execution=execution), mode, index, experiment == 'original' or not committed))
    return requests


def wasm_vectors():
    results = [dict(input=request, trace=json.loads(adapter.trace_lesson(json.dumps(request)))) for request, *_ in sighash_requests()]
    for vector in vectors():
        trace = vector['trace']
        for index, script in enumerate(trace['transaction']['previousScripts']):
            for experiment in ['original', 'key', 'signature', 'output']:
                request = dict(kind='execution', execution=dict(hex=trace['steps'][0]['hex'], previousScript=script, inputIndex=index, experiment=experiment))
                results.append(dict(input=request, trace=json.loads(adapter.trace_lesson(json.dumps(request)))))
    return results
