import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(new URL('../src/executionPlan.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } });
const { executionPlan, fullProgram, instructionName, missionFor, missionState, nameStacks, requiredSignatures } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Real traces from the project's Python, for every experiment the lesson offers.
const vectors = JSON.parse(execFileSync('python3', ['-W', 'ignore', '-c', "import sys,json;sys.path.insert(0,'tests');import python_test_support;from execution_plan_vectors import vectors;print(json.dumps(vectors()))"], { cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
const name = vector => `${vector.spendType} ${vector.path ?? ''} ${vector.experiment}`;
const programOf = ({ spendType, path, experiment, execution }) => fullProgram({ spendType, path: path ?? undefined, experiment, required: requiredSignatures(execution) });
const run = ({ execution }) => execution.steps.map(step => ({ phase: step.phase, instruction: instructionName(step.instruction) }));
const find = (spendType, experiment, path = null) => vectors.find(vector => vector.spendType === spendType && vector.experiment === experiment && vector.path === path);

test('the full program lists what a successful spend runs, and failures stop inside it', () => {
  assert.ok(vectors.length > 70);
  for (const vector of vectors) {
    const program = programOf(vector), steps = run(vector);
    assert.deepEqual(steps, program.slice(0, steps.length), name(vector));
    if (vector.execution.success) assert.equal(steps.length, program.length, name(vector));
    assert.deepEqual(executionPlan(vector.execution.steps, program), program, name(vector));
  }
});

test('an edit never changes how many instructions are listed, except for the removed signature push', () => {
  for (const vector of vectors) {
    const same = other => other.spendType === vector.spendType && other.path === vector.path && other.execution.required === vector.execution.required && other.experiment === 'original';
    const original = vectors.find(same);
    if (!original) continue;
    const removed = vector.experiment === 'missing' && vector.path === null ? 1 : 0;
    assert.equal(programOf(vector).length, programOf(original).length - removed, name(vector));
  }
});

test('every stack item has one name, and a name never outlives its bytes', () => {
  for (const vector of vectors) {
    const { steps } = vector.execution, names = nameStacks(steps, vector.path ?? undefined);
    const bytes = new Map();
    steps.forEach((step, i) => {
      assert.equal(names[i].before.length, step.stack_before.length, `${name(vector)} before ${step.instruction}`);
      assert.equal(names[i].after.length, step.stack_after.length, `${name(vector)} after ${step.instruction}`);
      names[i].after.forEach((label, j) => {
        if (/^(true|false|valid signatures)/.test(label)) return;
        if (!bytes.has(label)) bytes.set(label, step.stack_after[j]);
        assert.equal(step.stack_after[j], bytes.get(label), `${name(vector)} ${label}`);
      });
      if (names[i].after.at(-1) === 'true') assert.equal(step.stack_after.at(-1), '01');
      if (names[i].after.at(-1) === 'false') assert.equal(step.stack_after.at(-1), '');
    });
  }
});

test('stack names follow the P2PKH items through the checks', () => {
  const names = nameStacks(find('p2pkh', 'original').execution.steps);
  assert.deepEqual(names.map(step => step.after), [
    ['signature'], ['signature', 'public key'], ['signature', 'public key', 'copy of the public key'],
    ['signature', 'public key', 'hash of the public key'], ['signature', 'public key', 'hash of the public key', 'key hash in the lock'],
    ['signature', 'public key'], ['true'],
  ]);
  assert.deepEqual(nameStacks(find('p2pkh', 'signature').execution.steps).at(-1).after, ['false']);
  const slots = nameStacks(find('p2tr-script', 'missing', 'multisig').execution.steps, 'multisig');
  assert.deepEqual(slots.map(step => step.after.at(-1)).slice(-4), ['valid signatures: 1', 'valid signatures: 1', 'valid signatures: 1', 'false']);
});

test('each mission can be completed, and the original spend or a wrong change does not complete it', () => {
  const states = new Map();
  for (const { spendType, path, experiment, age, execution } of vectors) {
    const key = `${spendType}:${path ?? ''}`, mission = missionFor(spendType, path ?? undefined);
    if (!states.has(key)) states.set(key, {});
    (states.get(key)[missionState(mission.stopsAt, experiment, execution)] ??= new Set()).add(age ? `${experiment}@${age}` : experiment);
  }
  const done = key => [...states.get(key).done].sort();
  assert.deepEqual(done('p2pkh:'), ['output', 'signature']);
  assert.deepEqual(done('p2wpkh:'), ['amount', 'output', 'signature']);
  assert.deepEqual(done('nested:'), ['amount', 'output', 'signature']);
  // With one required signature there is nothing to reorder, so "order" still succeeds there.
  assert.deepEqual(done('p2sh:'), ['dummy', 'missing', 'order', 'output', 'signature']);
  assert.deepEqual(done('p2wsh:'), ['amount', 'dummy', 'missing', 'order', 'output', 'signature']);
  assert.deepEqual(done('p2tr:key'), ['amount', 'output']);
  assert.deepEqual(done('p2tr-script:key'), ['amount', 'output']);
  assert.deepEqual(done('p2tr-script:multisig'), ['missing']);
  assert.deepEqual(done('p2tr-script:recovery'), ['early', 'original@100']);
  assert.deepEqual(done('p2tr-script:hashlock'), ['secret']);
  for (const [key, state] of states) assert.ok(state.open.has('original'), key);
});

test('a missing signature is only noticed when OP_CHECKMULTISIG counts the stack', () => {
  for (const vector of vectors.filter(item => item.experiment === 'missing' && ['p2sh', 'p2wsh'].includes(item.spendType))) {
    assert.equal(vector.execution.error.code, 'SIGNATURE_COUNT');
    assert.equal(vector.execution.steps.at(-1).instruction, 'OP_CHECKMULTISIG');
  }
});
