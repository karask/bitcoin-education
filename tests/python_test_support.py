"""Load pinned core dependencies and project-local Python; prohibit old imports."""
import hashlib
import importlib.abc
import importlib.util
import json
from pathlib import Path
import shutil
import sys
import tempfile
import zipfile

# Runtime source lives under public/; never leave CPython caches in static assets.
sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = (ROOT / 'public/runtime/manifest.json').read_text()
PACKAGES = ROOT / '.test-artifacts' / f'python-packages-{hashlib.sha256(MANIFEST.encode()).hexdigest()[:12]}'
if not PACKAGES.exists():
    # Several test processes can start at once: unpack aside, then publish the finished folder in one step.
    PACKAGES.parent.mkdir(parents=True, exist_ok=True)
    unpacked = Path(tempfile.mkdtemp(prefix='unpacking-', dir=PACKAGES.parent))
    for wheel in json.loads(MANIFEST)['wheels']:
        with zipfile.ZipFile(ROOT / 'public/runtime' / wheel['path']) as archive:
            archive.extractall(unpacked)
    try:
        unpacked.rename(PACKAGES)
    except OSError:
        shutil.rmtree(unpacked)
sys.path.insert(0, str(PACKAGES))
# Same order as the browser worker, so a locally installed SymPy is never used.
sys.path[:0] = [str(ROOT / 'public/python'), str(ROOT / 'public/python/compat')]


class NoLibraryLearning(importlib.abc.MetaPathFinder):
    def find_spec(self, fullname, path=None, target=None):
        if fullname == 'bitcoinutils.learning' or fullname.startswith('bitcoinutils.learning.'):
            raise ModuleNotFoundError('Tests prohibit imports from the removed bitcoinutils.learning package.')


sys.meta_path.insert(0, NoLibraryLearning())
spec = importlib.util.spec_from_file_location('lesson_adapter', ROOT / 'public/python/lesson_adapter.py')
adapter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(adapter)
