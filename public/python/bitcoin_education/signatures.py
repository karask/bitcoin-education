"""Strict DER encoding for the ECDSA signatures produced by the core library."""
import inspect


def canonical_ecdsa_signature(signature):
    """Re-encode r and s as strict DER (BIP66), keeping the sighash byte.

    bitcoin-utils pads a low-S value to 32 bytes. About 1 in 500 signatures
    then carries an extra leading zero, which Bitcoin nodes reject. The r and s
    values do not change, and nothing is signed again.
    """
    from ecdsa import SECP256k1
    from ecdsa.util import sigencode_der
    raw = bytes.fromhex(signature)
    s_start = 6 + raw[3]
    assert len(raw) == s_start + raw[s_start - 1] + 1
    r = int.from_bytes(raw[4:4 + raw[3]], 'big')
    s = int.from_bytes(raw[s_start:-1], 'big')
    return (sigencode_der(r, s, SECP256k1.order) + raw[-1:]).hex()


# Lessons run and display this exact text, so copied examples stay self-contained.
CANONICAL_SIGNATURE_SOURCE = inspect.getsource(canonical_ecdsa_signature)
