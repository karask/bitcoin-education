"""Strict DER checks for every ECDSA spend, using amounts that expose the core padding bug.

Without re-encoding, bitcoin-utils 0.8.7 returns a non-minimal S value for each case below.
"""
import contextlib
import io
import json
import unittest

from python_test_support import adapter
from test_native_transactions import request as native_request
from test_p2sh_transactions import request as p2sh_request
from test_signing import signed_request
from test_timelocks import request as timelock_request
from test_witness_journeys import request as witness_request
from bitcoin_education.signatures import canonical_ecdsa_signature

CASES = [
    ('p2pkh', signed_request, 38403),
    ('p2pkh', signed_request, 37028),
    ('p2wpkh', lambda: dict(native_request(), signTransaction=True), 38426),
    ('p2sh', p2sh_request, 38992),
    ('p2wsh', lambda: witness_request('p2wsh'), 38855),
    ('nested', lambda: witness_request('nested'), 38983),
]


def requests():
    results = []
    for _, make, change in CASES:
        request = make()
        request['transaction']['outputs'][-1]['amount'] = str(change)
        results.append(request)
    results.append(timelock_request('cltv', value=1102, locktime=1102))
    return results


def trace(request):
    return json.loads(adapter.trace_lesson(json.dumps(request)))


def strict_der(signature):
    """BIP66 IsValidSignatureEncoding, written independently of the ecdsa package."""
    raw = bytes.fromhex(signature)
    if not 9 <= len(raw) <= 73 or raw[0] != 0x30 or raw[1] != len(raw) - 3:
        return False
    r_length = raw[3]
    if 5 + r_length >= len(raw):
        return False
    s_length = raw[5 + r_length]
    if r_length + s_length + 7 != len(raw):
        return False
    for marker, start, length in ((raw[2], 4, r_length), (raw[4 + r_length], 6 + r_length, s_length)):
        if marker != 2 or length == 0 or raw[start] & 0x80:
            return False
        if length > 1 and raw[start] == 0 and not raw[start + 1] & 0x80:
            return False
    return True


def wasm_vectors():
    return [dict(input=request, trace=trace(request)) for request in requests()]


class SignatureEncodingTests(unittest.TestCase):
    def test_transaction_signatures_are_strict_der_and_execute(self):
        for (kind, _, change), request in zip(CASES, requests()):
            with self.subTest(kind=kind, change=change):
                signed = trace(request)
                data = signed['transaction']
                item = data['signing']['inputs'][0]
                for signature in item.get('signatures', [item['signature']]):
                    self.assertTrue(strict_der(signature), signature)
                execution = trace(dict(kind='execution', network=signed['network'], execution=dict(
                    hex=signed['steps'][0]['hex'], previousScript=data['previousScripts'][0], amount=data['previousAmounts'][0],
                    inputIndex=0, spendType=kind, experiment='original')))['execution']
                self.assertTrue(execution['success'], execution['error'])
                namespace = {}
                with contextlib.redirect_stdout(io.StringIO()):
                    exec(data['python'], namespace)
                self.assertEqual(namespace['raw_hex'], signed['steps'][0]['hex'])

    def test_timelock_signature_and_its_python_are_strict_der(self):
        result = trace(requests()[-1])['timelocks']
        self.assertTrue(strict_der(result['signature']))
        with contextlib.redirect_stdout(io.StringIO()) as out:
            exec(result['python'], {})
        self.assertEqual(out.getvalue().strip(), result['hex'])

    def test_displayed_signing_python_has_no_project_imports(self):
        for request in (signed_request(), dict(native_request(), signTransaction=True), p2sh_request()):
            self.assertNotIn('bitcoin_education', trace(request)['transaction']['python'])

    def test_reencoding_only_removes_padding(self):
        padded = '3008020200ff0202007f01'
        self.assertFalse(strict_der(padded))
        self.assertEqual(canonical_ecdsa_signature(padded), '3007020200ff02017f01')
        valid = '3007020200ff02017f83'
        self.assertEqual(canonical_ecdsa_signature(valid), valid)


if __name__ == '__main__':
    unittest.main()
