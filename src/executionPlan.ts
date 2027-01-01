import type { LessonTrace, SpendType, TaprootPath } from './types';

export type ExecutionResult = NonNullable<LessonTrace['execution']>;
type Step = Pick<ExecutionResult['steps'][number], 'phase' | 'instruction' | 'stack_before' | 'stack_after'>;
export type PlanItem = { phase: string; instruction: string };

const list = (phase: string, ...instructions: string[]): PlanItem[] => instructions.map(instruction => ({ phase, instruction }));
const keyHashScript = (phase: string) => list(phase, 'OP_DUP', 'OP_HASH160', 'PUSH_PUBLICKEY_HASH', 'OP_EQUALVERIFY', 'OP_CHECKSIG');
const multisigScript = (phase: string, required: number) => list(phase, `OP_${required}`, 'PUSH_PUBLIC_KEY', 'PUSH_PUBLIC_KEY', 'PUSH_PUBLIC_KEY', 'OP_3', 'OP_CHECKMULTISIG');

/** P2PKH traces name the hash push by its bytes. Everything else already has a name. */
export const instructionName = (instruction: string) => /^[0-9a-f]{40}$/.test(instruction) ? 'PUSH_PUBLICKEY_HASH' : instruction;

/** The m of an m-of-3 script, read from the script the spender reveals. */
export function requiredSignatures(result: Pick<ExecutionResult, 'redeem_script' | 'witness_script' | 'required'>) {
  const opcode = parseInt((result.witness_script ?? result.redeem_script ?? '').slice(0, 2), 16) - 0x50;
  return opcode >= 1 && opcode <= 3 ? opcode : result.required ?? 2;
}

/** Every instruction this spend would run if nothing stopped it. The evaluators stop at the first failure. */
export function fullProgram({ spendType, path, required = 2, experiment = 'original' }: { spendType: SpendType; path?: TaprootPath; required?: number; experiment?: string }): PlanItem[] {
  const signatures = (name: string) => Array<string>(experiment === 'missing' ? required - 1 : required).fill(name);
  switch (spendType) {
    case 'p2pkh': return [...list('scriptSig', 'PUSH_SIGNATURE', 'PUSH_PUBLIC_KEY'), ...keyHashScript('scriptPubKey')];
    case 'p2wpkh': return [...list('witness', 'LOAD_SIGNATURE', 'LOAD_PUBLIC_KEY'), ...keyHashScript('scriptCode')];
    case 'nested': return [...list('scriptSig', 'PUSH_REDEEM_SCRIPT'), ...list('scriptPubKey', 'OP_HASH160', 'PUSH_SCRIPT_HASH', 'OP_EQUAL'), ...list('SegWit validation', 'SELECT_WITNESS_PROGRAM'), ...list('witness', 'LOAD_SIGNATURE', 'LOAD_PUBLIC_KEY'), ...keyHashScript('scriptCode')];
    case 'p2sh': return [...list('scriptSig', experiment === 'dummy' ? 'OP_1' : 'OP_0', ...signatures('PUSH_SIGNATURE'), 'PUSH_REDEEM_SCRIPT'), ...list('scriptPubKey', 'OP_HASH160', 'PUSH_SCRIPT_HASH', 'OP_EQUAL'), ...list('P2SH validation', 'RESTORE_STACK'), ...multisigScript('redeemScript', required)];
    case 'p2wsh': return [...list('witness program', 'CHECK_WITNESS_SCRIPT_HASH'), ...list('witness', 'LOAD_DUMMY', ...signatures('LOAD_SIGNATURE')), ...multisigScript('witnessScript', required)];
    default: break;
  }
  const proof = list('script commitment', 'CHECK_TAPROOT_PROOF');
  if (path === 'multisig') return [...proof, ...list('witness', 'LOAD_ARGUMENT', 'LOAD_ARGUMENT', 'LOAD_ARGUMENT'), ...list('tapscript', 'OP_CHECKSIG', 'OP_CHECKSIGADD', 'OP_CHECKSIGADD', 'OP_NUMEQUAL')];
  if (path === 'recovery') return [...proof, ...list('witness', 'LOAD_ARGUMENT'), ...list('tapscript', 'OP_CHECKSEQUENCEVERIFY'), ...list('modeled UTXO age', 'CHECK_RELATIVE_AGE'), ...list('tapscript', 'OP_CHECKSIG')];
  if (path === 'hashlock') return [...proof, ...list('witness', 'LOAD_ARGUMENT', 'LOAD_ARGUMENT'), ...list('tapscript', 'OP_SHA256', 'OP_EQUALVERIFY', 'OP_CHECKSIG')];
  return [...list('witness', 'LOAD_SIGNATURE'), ...list('key path', 'VERIFY_SCHNORR')];
}

/** The steps Python ran, followed by the instructions it never reached. */
export function executionPlan(steps: readonly Step[], program: readonly PlanItem[]): PlanItem[] {
  return [...steps.map(({ phase, instruction }) => ({ phase, instruction: instructionName(instruction) })), ...program.slice(steps.length)];
}

const truth = (value: string) => value === '01' ? 'true' : 'false';
const number = (value: string) => value ? parseInt(value, 16) : 0;

/** Names for the stack items in each step. Python supplies the bytes; this only follows where each item came from. */
export function nameStacks(steps: readonly Step[], path?: TaprootPath): { before: string[]; after: string[] }[] {
  const count = (...names: string[]) => steps.filter(step => names.includes(step.instruction)).length;
  const manySignatures = count('PUSH_SIGNATURE', 'LOAD_SIGNATURE') > 1, manyKeys = count('PUSH_PUBLIC_KEY', 'LOAD_PUBLIC_KEY') > 1;
  let signatures = 0, keys = 0, loaded = 0, scriptNumbers = 0;
  let names: string[] = [], saved: string[] = [];
  return steps.map(step => {
    const before = names, after = step.stack_after, top = after[after.length - 1] ?? '';
    const instruction = instructionName(step.instruction);
    const keep = (removed: number, ...added: string[]) => [...before.slice(0, before.length - removed), ...added];
    if (instruction === 'PUSH_SIGNATURE' || instruction === 'LOAD_SIGNATURE') names = keep(0, manySignatures ? `signature ${++signatures}` : 'signature');
    else if (instruction === 'PUSH_PUBLIC_KEY' || instruction === 'LOAD_PUBLIC_KEY') names = keep(0, manyKeys ? `public key ${++keys}` : 'public key');
    else if (instruction === 'LOAD_DUMMY' || (step.phase === 'scriptSig' && instruction.startsWith('OP_'))) names = keep(0, top ? 'dummy item, not empty' : 'empty dummy item');
    else if (instruction === 'PUSH_REDEEM_SCRIPT') { saved = before; names = keep(0, 'redeem script'); }
    else if (instruction === 'OP_DUP') names = keep(0, 'copy of the public key');
    else if (instruction === 'OP_HASH160') names = keep(1, before[before.length - 1] === 'redeem script' ? 'hash of the redeem script' : 'hash of the public key');
    else if (instruction === 'PUSH_SCRIPT_HASH') names = keep(0, 'script hash in the lock');
    else if (instruction === 'PUSH_PUBLICKEY_HASH') names = keep(0, count('SELECT_WITNESS_PROGRAM') ? 'key hash in the program' : 'key hash in the lock');
    else if (instruction === 'RESTORE_STACK') names = saved;
    else if (instruction === 'SELECT_WITNESS_PROGRAM') names = [];
    else if (instruction === 'LOAD_ARGUMENT') {
      const slot = loaded++;
      names = keep(0, path === 'multisig' ? `${top ? 'signature' : 'empty'} · slot for key ${4 - slot}` : slot === 0 ? 'signature' : 'secret');
    } else if (instruction === 'OP_SHA256') names = keep(1, 'hash of the secret');
    else if (path === 'multisig' && instruction === 'OP_CHECKSIG') names = keep(1, `valid signatures: ${number(top)}`);
    else if (instruction === 'OP_CHECKSIGADD') names = keep(2, `valid signatures: ${number(top)}`);
    else if (/^OP_[1-3]$/.test(instruction)) names = keep(0, scriptNumbers++ ? 'number of keys' : 'signatures needed');
    else if (/^(OP_EQUAL|OP_EQUALVERIFY|OP_CHECKSIG|OP_CHECKMULTISIG|OP_NUMEQUAL|VERIFY_SCHNORR)$/.test(instruction)) {
      // These consume their items. Except for a passed OP_EQUALVERIFY, they leave true or false on top.
      const untouched = after.every((value, i) => value === step.stack_before[i]);
      names = untouched ? before.slice(0, after.length) : [...before.slice(0, after.length - 1), truth(top)];
    }
    return { before, after: names };
  });
}

export type Mission = { goal: string; stopsAt: string; hint: string; done: string };

/** One goal per spend, checked against the instruction where Python really stopped. */
export function missionFor(spendType: SpendType, path?: TaprootPath): Mission {
  if (spendType === 'p2sh' || spendType === 'p2wsh') return {
    goal: 'Make this spend fail at OP_CHECKMULTISIG, while its script still matches the lock.', stopsAt: 'OP_CHECKMULTISIG',
    hint: 'The lock only commits to the script. Leave the script alone and change something around the signatures.',
    done: 'The script matched the lock, so its rule was allowed to run. Then OP_CHECKMULTISIG turned the signatures down.',
  };
  if (spendType === 'p2tr' || (spendType === 'p2tr-script' && (!path || path === 'key'))) return {
    goal: 'Make VERIFY_SCHNORR fail without touching the signature.', stopsAt: 'VERIFY_SCHNORR',
    hint: 'A signature covers more than itself. Change something in the transaction, or about the coin it spends.',
    done: 'The signature is untouched, but it was made for different data. That is enough to reject it.',
  };
  if (path === 'multisig') return {
    goal: 'Make this spend fail at OP_NUMEQUAL, after every signature slot has been read.', stopsAt: 'OP_NUMEQUAL',
    hint: 'A wrong signature stops the script at once. An empty slot does not.',
    done: 'An empty slot is allowed, it just adds zero. Only the final count showed that one signature is not enough.',
  };
  if (path === 'recovery') return {
    goal: 'Make the script accept the delay, but have the spend arrive too early.', stopsAt: 'CHECK_RELATIVE_AGE',
    hint: 'The script reads the sequence number. The real age of the coin is checked separately.',
    done: 'The sequence number promised 144 blocks, and the script accepted that. The coin itself was still too young.',
  };
  if (path === 'hashlock') return {
    goal: 'Make this spend fail at OP_EQUALVERIFY, before its signature is checked.', stopsAt: 'OP_EQUALVERIFY',
    hint: 'This leaf asks for two things. One of them is not a signature.',
    done: 'The proof passed and the leaf ran, but the secret had the wrong hash. The valid signature was never read.',
  };
  return {
    goal: 'Make this spend fail at OP_CHECKSIG, but not at OP_EQUALVERIFY.', stopsAt: 'OP_CHECKSIG',
    hint: 'OP_EQUALVERIFY only looks at the public key. Keep the key, and change something that the signature covers.',
    done: 'The public key still matched its hash, so the script went on. The signature no longer matched the transaction.',
  };
}

export type MissionState = 'open' | 'missed' | 'done';
/** A Taproot key-path signature edit reaches VERIFY_SCHNORR too, but the mission asks to leave the signature alone. */
export function missionState(stopsAt: string, experiment: string, result: Pick<ExecutionResult, 'success' | 'steps'>): MissionState {
  if (result.success) return experiment === 'original' ? 'open' : 'missed';
  const stopped = result.steps[result.steps.length - 1]?.instruction;
  return stopped === stopsAt && !(stopped === 'VERIFY_SCHNORR' && experiment === 'signature') ? 'done' : 'missed';
}
