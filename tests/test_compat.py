"""The SymPy stand-in must cover what bitcoin-utils uses and follow SymPy's results."""
import unittest

import python_test_support  # Put the browser module path first.
import sympy
from sympy.ntheory import sqrt_mod
from bitcoinutils.keys import PrivateKey, PublicKey

P = 2**256 - 2**32 - 977


class SquareRootTests(unittest.TestCase):
    def test_tests_use_the_same_stand_in_as_the_browser(self):
        self.assertIn('public/python/compat', sympy.__file__.replace('\\', '/'))

    def test_every_residue_of_a_small_prime(self):
        for prime in (3, 7, 19, 23):
            for value in range(prime):
                expected = [root for root in range(prime) if root * root % prime == value]
                self.assertEqual(sqrt_mod(value, prime, True), expected)
                self.assertEqual(sqrt_mod(value, prime), expected[0] if expected else None)

    def test_secp256k1_points_decompress_to_both_parities(self):
        for scalar in range(1, 25):
            key = PrivateKey(secret_exponent=scalar).get_public_key()
            full = key.to_hex(compressed=False)
            x, y = int(full[2:66], 16), int(full[66:], 16)
            self.assertEqual(sqrt_mod((x**3 + 7) % P, P, True), sorted([y, P - y]))
            self.assertEqual(PublicKey(key.to_hex()).to_hex(compressed=False), full)

    def test_missing_roots_and_unsupported_primes(self):
        self.assertEqual(sqrt_mod((5**3 + 7) % P, P, True), [])
        with self.assertRaises(NotImplementedError):
            sqrt_mod(4, 13)


if __name__ == '__main__':
    unittest.main()
