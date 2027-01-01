"""Every experiment the Script execution lesson offers, on signed fixtures, for the JavaScript plan and mission tests."""
import test_native_transactions as native
import test_p2sh_transactions as p2sh
import test_taproot_transactions as taproot
import test_witness_journeys as witness
from bitcoinutils.keys import PrivateKey
from bitcoinutils.setup import setup
from test_transactions import trace

KEY = ('original', 'key', 'signature', 'output')
MULTISIG = (*KEY, 'order', 'missing', 'dummy')


def legacy():
    setup('mainnet')
    addresses = [PrivateKey(secret_exponent=n).get_public_key().get_address().to_string() for n in (1, 2)]
    row = dict(txid='0123456789abcdef' * 4, vout='0', amount='100000', sourceType='address', source=addresses[0],
               privateKey='1'.zfill(64), compressed=True)
    return dict(kind='transaction', network='mainnet', signTransaction=True, transaction=dict(spendType='p2pkh', inputs=[row],
        outputs=[dict(address=addresses[1], amount='60000'), dict(address=addresses[0], amount='39000')]))


def vectors():
    result = []

    def add(signed, experiments, path=None, **extra):
        for experiment in experiments:
            request = taproot.execution_request(signed, experiment, **extra) if path else witness.execution_request(signed, 0, experiment)
            result.append(dict(spendType=signed['transaction']['spendType'], path=path, experiment=experiment,
                               execution=trace(request)['execution'], **extra))

    add(trace(legacy()), KEY)
    add(trace(native.request()), (*KEY, 'amount'))
    add(trace(witness.request('nested')), (*KEY, 'redeem', 'extra', 'amount'))
    for threshold in (1, 2, 3):
        add(trace(p2sh.request(threshold=threshold)), MULTISIG)
        add(trace(witness.request('p2wsh', threshold=threshold)), (*MULTISIG, 'amount'))
    shared = ('original', 'signature', 'output', 'amount')
    add(trace(taproot.request()), shared, 'key')
    add(trace(taproot.request(True, 'key')), shared, 'key')
    add(trace(taproot.request(True, 'multisig')), (*shared, 'control', 'leaf', 'order', 'missing'), 'multisig')
    add(trace(taproot.request(True, 'recovery')), (*shared, 'control', 'leaf', 'early', 'sequence'), 'recovery')
    add(trace(taproot.request(True, 'recovery')), ('original',), 'recovery', age=100)
    add(trace(taproot.request(True, 'hashlock', 3)), (*shared, 'control', 'leaf', 'secret'), 'hashlock')
    return result
