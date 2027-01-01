import { useMemo, useRef, useState } from 'react';
import type { usePython } from './usePython';
import type { LessonInput, Network, SpendType } from './types';
import { ExecutionWalkthrough, useExecution, type Experiment } from './ExecutionWalkthrough';
import { fullProgram, missionFor, requiredSignatures, type PlanItem } from './executionPlan';

const explanations: Record<string, string> = {
  CHECK_WITNESS_SCRIPT_HASH: 'Compare SHA-256 of the last witness item with the 32 bytes in the lock. This is a witness check, not a Script opcode.',
  SELECT_WITNESS_PROGRAM: 'The P2SH check is complete. The pushed program now selects SegWit validation, which starts with a fresh stack.',
  LOAD_DUMMY: 'Load the empty item that CHECKMULTISIG consumes. It must be empty bytes (NULLDUMMY). Loading data is not a Script opcode.',
  LOAD_SIGNATURE: 'Load a signature and its SIGHASH byte from the witness. Loading data is not a Script opcode.',
  LOAD_PUBLIC_KEY: 'Load the public key from the witness, on top of the signature. The implied P2PKH script now works on this stack.',
  PUSH_SIGNATURE: 'Push a signature, including its SIGHASH byte, onto the stack.',
  PUSH_PUBLIC_KEY: 'Push the public key on top of the signature. Both stay on the stack when the locking script starts.',
  OP_DUP: 'Copy the public key. One copy gets hashed next, the other is kept for the signature check.',
  OP_0: 'Push empty bytes: the extra item that CHECKMULTISIG consumes. NULLDUMMY requires it to be empty.',
  PUSH_REDEEM_SCRIPT: 'Push the redeem script on top of the signatures. P2SH first checks its hash against the lock.',
  PUSH_PUBLICKEY_HASH: 'Push the public-key hash this spend has to match.',
  PUSH_SCRIPT_HASH: 'Push the script hash that the lock commits to.',
  OP_EQUAL: 'Compare the two hashes and push true or false. The redeem script only runs after true.',
  RESTORE_STACK: 'Go back to the stack from before the hash check, without the redeem script. Its dummy and signatures now feed the revealed rule.',
  OP_CHECKMULTISIG: 'Read both counts, match the signatures to the keys in order, and consume the empty dummy. Push true only if every required signature matches.',
  OP_EQUALVERIFY: 'Remove the two hashes and compare them. If they differ, execution stops here.',
  OP_CHECKSIG: 'Check the signature against this transaction’s digest and the public key. Push true or false.',
};

export function ScriptExecution({ runtime, hex, scripts, amounts, spendType, network, sighashNames }: {runtime: ReturnType<typeof usePython>; hex: string; scripts: string[]; amounts: number[]; spendType: SpendType; network: Network; sighashNames: string[]}) {
  const wsh = spendType === 'p2wsh';
  const nested = spendType === 'nested';
  const segwit = ['p2wpkh', 'p2wsh', 'nested'].includes(spendType);
  const multisig = spendType === 'p2sh' || wsh;
  const [inputIndex, setInputIndex] = useState(0);
  const [experiment, setExperiment] = useState('original');
  const input = useMemo<LessonInput>(() => ({ kind: 'execution', publicKey: '', network, compressed: true, execution: { hex, previousScript: scripts[inputIndex], amount: amounts[inputIndex], spendType, inputIndex, experiment } }), [hex, scripts, amounts, spendType, network, inputIndex, experiment]);
  const result = useExecution(runtime, input);
  // The required count comes from the revealed script; keep it while the next run is calculated.
  const required = useRef<number | undefined>(undefined);
  if (result && multisig) required.current = requiredSignatures(result);
  const program = fullProgram({ spendType, required: required.current, experiment });
  const scriptName = wsh ? 'witness' : 'redeem';
  const mode = sighashNames[inputIndex];
  const experiments: Experiment[] = [
    { id: 'original', label: 'Original signed transaction' },
    { id: 'key', label: multisig ? `Replace a ${scriptName}-script public key` : 'Replace the public key' },
    { id: 'signature', label: 'Alter a signature byte' },
    { id: 'output', label: 'Increase output 1 by 1 satoshi' },
    ...(multisig ? [{ id: 'order', label: 'Reverse signature order' }, { id: 'missing', label: 'Remove a required signature' }, { id: 'dummy', label: 'Use a nonempty dummy' }] : []),
    ...(nested ? [{ id: 'redeem', label: 'Alter the redeem program' }, { id: 'extra', label: 'Add an extra scriptSig item' }] : []),
    ...(segwit ? [{ id: 'amount', label: 'Use the wrong previous amount' }] : []),
  ];
  function explain({ phase, instruction }: PlanItem) {
    if (nested && instruction === 'PUSH_REDEEM_SCRIPT') return 'Push the 22-byte P2WPKH witness program. The outer P2SH lock checks its hash first.';
    if (multisig && instruction === 'PUSH_PUBLIC_KEY') return 'Push a participant’s public key from the spending script. Their order matters to CHECKMULTISIG.';
    if (instruction === 'OP_HASH160') return phase === 'scriptPubKey' && spendType !== 'p2pkh' ? 'Replace the redeem script with its hash: SHA-256, then RIPEMD-160.' : 'Replace the copy of the public key with its hash: SHA-256, then RIPEMD-160.';
    if (/^OP_[1-3]$/.test(instruction)) {
      if (phase === 'scriptSig') return 'Push 1 where the empty dummy item should be.';
      const number = instruction.slice(3);
      return number === '3' ? 'Push 3. At the end of this script it is the number of public keys; at the start it would be the number of signatures needed.' : `Push ${number}: this spending rule needs ${number === '1' ? 'one signature' : 'two signatures'}.`;
    }
    return explanations[instruction] ?? instruction;
  }
  return <ExecutionWalkthrough runKey={`${inputIndex}:${experiment}`} result={result} error={runtime.error} program={program} startOption={nested}
    inputs={scripts.length} inputIndex={inputIndex} chooseInput={setInputIndex} experiments={experiments} experiment={experiment} chooseExperiment={setExperiment}
    explain={explain} mission={missionFor(spendType)}
    passed={{ title: `This input’s ${wsh ? 'P2WSH multisig witness' : nested ? 'P2SH-P2WPKH witness' : segwit ? 'P2WPKH witness' : multisig ? 'P2SH multisig rule' : 'P2PKH script'} succeeds`, message: segwit ? 'Exactly one item is left on the stack, and it is true. The clean-stack check passes.' : multisig ? 'The redeem script matched its hash, the signatures matched in key order, and the dummy was empty. True is left on the stack.' : 'True is left on the stack, so this input may spend its coin.' }}
    ignoredEdit={`Still valid. This input was signed with ${mode}${experiment === 'output' ? ', which does not cover the output you changed.' : ', and your change did not affect anything it checks.'}`}
    detail={(step, run) => <>
      {step.digest && <details className="execution-digest"><summary>{segwit ? 'BIP143' : 'Transaction'} signature digest · {run.sighash ?? mode} · ECDSA check {step.signature_valid ? 'passed' : 'failed'}</summary><code>{step.digest}</code></details>}
      {!!step.checks?.length && <div className="execution-digest"><h3>CHECKMULTISIG · signature matching</h3><p>Each signature searches forward through the remaining public keys. An unused key can be skipped; keys cannot be revisited.</p><table><thead><tr><th>Signature</th><th>Public key</th><th>Result</th></tr></thead><tbody>{step.checks.map((check, i) => <tr key={i}><td>{check.signature}</td><td>{check.publicKey}</td><td>{check.valid ? 'Matched' : 'No match'}</td></tr>)}</tbody></table></div>}
    </>}
    notes={<>
      <p>{wsh ? 'The previous output commits to SHA256 of the witness script. Validation checks that commitment, loads the empty dummy and signatures from witness, then executes the revealed multisig rule. BIP143 uses the witness script as scriptCode and commits to the previous amount. The native scriptSig is empty.' : nested ? 'The scriptSig pushes only the P2WPKH witness program. Its HASH160 must satisfy the outer P2SH lock. That program then selects SegWit validation: load the witness signature and public key, check the key hash, and verify the BIP143 signature using the previous amount.' : segwit ? 'Each input starts with its signature and public key loaded from the witness. The previous output’s version-0 witness program selects an implied P2PKH script, which checks the public-key hash and verifies the BIP143 signature using the previous amount. The scriptSig stays empty.' : multisig ? 'Each input first runs its push-only scriptSig and the previous P2SH locking script to check the redeem-script hash. P2SH validation then restores the saved stack without the script and executes the revealed multisig rule. Signatures use the redeem script as scriptCode for the legacy digest.' : 'Each input runs its own unlocking script followed by the previous output’s locking script.'} Receiving nodes also perform these checks during transaction and block validation.</p>
      <p>Changes are made to a separate copy of the signed transaction. The copy is not signed again, and the transaction you carry into other lessons stays the same.</p>
      <p>Input {inputIndex + 1} was signed with {mode}. An output edit only matters when that mode commits to the output. {segwit ? 'The current input’s previous amount is committed in all six supported modes.' : multisig ? 'P2SH uses legacy signing: previous amounts are not committed. Reversing signatures tests key order; for a one-signature rule it leaves the order unchanged.' : 'Legacy signing does not commit to previous amounts.'}</p>
      <p>Scope: {wsh ? 'native P2WSH with canonical compressed-key 1, 2, or 3-of-3 multisig, exactly the required signatures, NULLDUMMY, a single true final item, and six BIP143 modes. Other witness scripts, low-S and NULLFAIL policy checks are outside this evaluator.' : nested ? 'P2SH-P2WPKH with one pushed 22-byte redeem program, a compressed public key, and six BIP143 modes. The core Script parser normalizes pushes; this object-based trace does not establish raw-byte canonicality. Other nested programs, low-S and NULLFAIL policy checks are outside this evaluator.' : segwit ? 'native P2WPKH with ALL, NONE, SINGLE, and their ANYONECANPAY variants. Compressed keys are this tracer’s scope and default-policy restriction, not an unconditional consensus requirement. It does not enforce low-S or NULLFAIL policy.' : multisig ? 'legacy P2SH with a canonical 1, 2, or 3-of-3 compressed-key multisig script, exactly the required signatures, NULLDUMMY, and all six exposed legacy SIGHASH modes. Other redeem scripts and low-S policy checks are outside this evaluator.' : 'standard legacy P2PKH with ALL, NONE, SINGLE, and their ANYONECANPAY variants. SINGLE needs an output at the same index as the input.'} This does not establish that a UTXO exists or is unspent, confirm the supplied amount against the chain, or validate the whole transaction, locktime, or all node policies.</p>
    </>}
    context={result && <div className="execution-context">
      {segwit && !nested ? null : <div><span>{spendType === 'p2pkh' ? 'PREVIOUS P2PKH LOCK' : multisig ? 'PREVIOUS P2SH LOCK · HASH160 COMMITMENT' : 'OUTER P2SH LOCK'}</span><code>{scripts[inputIndex]}</code></div>}
      {(spendType === 'p2sh' || nested) && <div><span>{nested ? 'REDEEM WITNESS PROGRAM' : `REVEALED REDEEM SCRIPT · ${result.required ?? '?'} OF 3`}</span><code>{result.redeem_script}</code></div>}
      {segwit && <><div><span>{wsh ? 'WITNESS PROGRAM · SHA256 SCRIPT COMMITMENT' : 'WITNESS PROGRAM · PUBLIC-KEY HASH'}</span><code>{result.witness_program}</code></div><div><span>{wsh ? `WITNESS SCRIPT · ${result.required ?? '?'} OF 3 · scriptCode` : 'IMPLIED P2PKH scriptCode'}</span><code>{result.script_code}</code></div><div><span>SUPPLIED PREVIOUS AMOUNT</span><strong>{result.amount?.toLocaleString()} sats</strong></div></>}
    </div>}
  />;
}
