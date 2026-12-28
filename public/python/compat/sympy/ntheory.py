"""The one SymPy function used by bitcoin-utils: a modular square root."""


def sqrt_mod(a, p, all_roots=False):
    """Return the square root(s) of ``a`` modulo a prime ``p`` with p % 4 == 3.

    The secp256k1 field prime has this form, so one exponentiation is enough.
    Results follow SymPy: a sorted list with ``all_roots`` (empty when there is
    no root), otherwise the smaller root or None.
    """
    if p % 4 != 3:
        raise NotImplementedError('Only primes with p % 4 == 3 are supported.')
    a %= p
    root = pow(a, (p + 1) // 4, p)
    roots = sorted({root, -root % p}) if root * root % p == a else []
    if all_roots:
        return roots
    return roots[0] if roots else None
