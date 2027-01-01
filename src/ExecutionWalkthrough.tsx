import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Ban, Check, CircleHelp, Flag, Pause, Play, RotateCcw, SkipForward } from 'lucide-react';
import type { LessonInput, TaprootPath } from './types';
import type { usePython } from './usePython';
import { executionPlan, missionState, nameStacks, type ExecutionResult, type Mission, type MissionState, type PlanItem } from './executionPlan';
import './execution.css';

type Step = ExecutionResult['steps'][number];

/** Runs one request and returns only the reply that belongs to it. */
export function useExecution(runtime: ReturnType<typeof usePython>, input: LessonInput) {
  const { calculate } = runtime;
  useEffect(() => { calculate(input); }, [calculate, input]);
  return runtime.traceInput === input ? runtime.trace?.execution ?? null : null;
}

const short = (hex: string) => hex.length > 20 ? `${hex.slice(0, 8)}…${hex.slice(-6)}` : hex;
const size = (hex: string) => `${hex.length / 2} ${hex.length === 2 ? 'byte' : 'bytes'}`;
function shared(a: string[], b: string[]) { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; }

function Stack({ title, values, names, unchanged, kind, rows }: { title: string; values: string[]; names: string[]; unchanged: number; kind: 'used' | 'new'; rows: number }) {
  return <section className="execution-stack"><h3>{title}<span>{values.length ? 'top first' : 'empty'}</span></h3>
    <ol style={{ minHeight: rows * 46 - 6 }}>{values.map((value, i) => ({ value, name: names[i], i })).reverse().map(({ value, name, i }) => <li key={i} className={i < unchanged ? undefined : kind === 'new' && (name === 'true' || name === 'false') ? name : kind}>
      {value.length > 20 ? <details><summary><strong>{name}</strong><code>{short(value)}</code></summary><code>{value}</code><small>{size(value)}</small></details> : <div><strong>{name}</strong><code>{value || 'no bytes'}</code></div>}
    </li>)}</ol>
  </section>;
}

type Guess = number | 'skipped' | null;
type RunProps = {
  result: ExecutionResult | null; program: PlanItem[]; path?: TaprootPath; startOption: boolean;
  explain: (step: PlanItem) => string; passed: { title: string; message: string }; ignoredEdit: string | null;
  detail: (step: Step, result: ExecutionResult) => ReactNode; onFinish: (result: ExecutionResult) => void;
};

function Run({ result, program, path, startOption, explain, passed, ignoredEdit, detail, onFinish }: RunProps) {
  const [guess, setGuess] = useState<Guess>(null);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const next = useRef<HTMLButtonElement>(null);
  const plan = result ? executionPlan(result.steps, program) : program;
  const names = useMemo(() => result ? nameStacks(result.steps, path) : [], [result, path]);
  const steps = result?.steps ?? [];
  const asking = guess === null;
  const done = !asking && !!result && position >= steps.length;
  const step = steps[position - 1];
  const stopped = result?.success ? plan.length : steps.length - 1;
  // Room for the items this program loads. It must not depend on the result, which would give the answer away.
  const rows = Math.min(4, program.filter(item => /^(LOAD_|PUSH_|OP_DUP)/.test(item.instruction)).length);

  useEffect(() => { if (!asking) next.current?.focus({ preventScroll: true }); }, [asking]);
  useEffect(() => { if (done && result) { setPlaying(false); onFinish(result); } }, [done, result, onFinish]);
  useEffect(() => {
    if (!playing || !result || done) return;
    const timer = setTimeout(() => setPosition(value => value + 1), 1500);
    return () => clearTimeout(timer);
  }, [playing, result, position, done]);

  function move(value: number) { setPlaying(false); setPosition(Math.max(0, Math.min(steps.length, value))); }
  const label = (index: number) => index < 0 ? 'before the first instruction' : index >= plan.length ? 'the end' : plan[index].instruction;
  function chip(index: number, name: string, place: string) {
    const unreached = done && index > stopped;
    const current = asking ? false : index === plan.length ? done && !!result?.success : index === position - 1 || (index < 0 && position === 0);
    const failed = done && !result?.success && index === stopped;
    const state = failed ? 'failed' : unreached ? 'unreached' : current && index === plan.length ? 'accepted' : current ? 'selected' : !asking && index < position - 1 ? 'visited' : '';
    return <li key={index}><button type="button" className={state} aria-pressed={asking ? undefined : current} aria-disabled={unreached || undefined} onClick={() => {
      if (asking) setGuess(index); else if (!unreached) move(index + 1);
    }}><small>{failed ? <><Ban size={11} aria-hidden="true" />stopped here</> : unreached ? 'never reached' : !asking && guess === index ? <><Flag size={11} aria-hidden="true" />your answer</> : place}</small>{name}</button></li>;
  }

  return <div className="execution-run">
    <div className="execution-current" aria-live="polite">
      {asking ? <><span className="output-kicker"><CircleHelp size={13} aria-hidden="true" />BEFORE YOU RUN IT</span><h2>Where will this spend stop?</h2><p>Pick the instruction that will stop it, or “Runs to the end”. Nothing is scored: you will see what really happens.</p></>
        : <><span className="output-kicker">{step ? step.phase : 'READY'} · {position} / {plan.length}</span><h2>{step ? explain({ phase: step.phase, instruction: plan[position - 1].instruction }) : !result ? 'Python is checking the spend…' : done ? 'Nothing was executed.' : 'The stack is empty. Run the first instruction.'}</h2>
          {done && <div className={`execution-verdict ${result.success ? 'passed' : 'failed'}`} role="status"><strong>{result.success ? passed.title : result.error?.code === 'UNSUPPORTED_SIGHASH' ? 'This evaluator cannot check that SIGHASH mode yet' : `Stopped ${stopped < 0 ? label(stopped) : `at ${label(stopped)}`}`}</strong><p>{result.success ? ignoredEdit ?? passed.message : result.error?.message}{typeof guess === 'number' && <em>{guess === stopped ? ' Just as you expected.' : guess >= plan.length ? ' You expected it to run to the end.' : ` You expected it to stop ${guess < 0 ? label(guess) : `at ${label(guess)}`}.`}</em>}</p></div>}</>}
    </div>
    <ol className="execution-instructions" aria-label={asking ? 'Where will it stop?' : 'Execution instructions'}>
      {startOption && chip(-1, asking ? 'Never starts' : 'Start', 'before it runs')}
      {plan.map((item, i) => chip(i, item.instruction, item.phase))}
      {chip(plan.length, asking ? 'Runs to the end' : 'Spend accepted', asking ? 'nothing stops it' : 'the end')}
    </ol>
    <div className="execution-controls">{asking ? <button type="button" className="secondary-button" onClick={() => { setGuess('skipped'); setPlaying(true); }}><Play size={14} aria-hidden="true" />Skip the question and show me</button> : <>
      <button type="button" className="icon-button" aria-label="Previous instruction" title="Previous instruction" disabled={position === 0} onClick={() => move(position - 1)}><ArrowLeft size={16} /></button>
      <button ref={next} type="button" className="primary-button" aria-disabled={done || !result || undefined} onClick={() => { if (!done && result) move(position + 1); }}>Next instruction<ArrowRight size={15} aria-hidden="true" /></button>
      <button type="button" className="secondary-button" disabled={done} onClick={() => setPlaying(!playing)}>{playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}{playing ? 'Pause' : 'Play'}</button>
      <button type="button" className="secondary-button" disabled={done || !result} onClick={() => move(steps.length)}><SkipForward size={14} aria-hidden="true" />Jump to the result</button>
      <button type="button" className="text-button" disabled={position === 0} onClick={() => move(0)}><RotateCcw size={13} aria-hidden="true" />Restart</button></>}
    </div>
    <div className="execution-stacks">
      <Stack key={`before-${position}`} title="Stack before" values={step?.stack_before ?? []} names={names[position - 1]?.before ?? []} unchanged={step ? shared(step.stack_before, step.stack_after) : 0} kind="used" rows={rows} />
      <Stack key={`after-${position}`} title="Stack after" values={step?.stack_after ?? []} names={names[position - 1]?.after ?? []} unchanged={step ? shared(step.stack_before, step.stack_after) : 0} kind="new" rows={rows} />
    </div>
    {step && result && detail(step, result)}
  </div>;
}

export type Experiment = { id: string; label: string };
type Props = Omit<RunProps, 'onFinish' | 'ignoredEdit'> & {
  /** Changes whenever a different run is requested; the question starts again. */
  runKey: string; error: string | null;
  inputs: number; inputIndex: number; chooseInput: (index: number) => void;
  experiments: Experiment[]; experiment: string; chooseExperiment: (id: string) => void; extraControl?: ReactNode;
  mission: Mission; ignoredEdit: string; notes: ReactNode; context?: ReactNode;
};

export function ExecutionWalkthrough({ runKey, error, inputs, inputIndex, chooseInput, experiments, experiment, chooseExperiment, extraControl, mission, notes, context, ignoredEdit, result, ...run }: Props) {
  const id = useId();
  const select = useRef<HTMLSelectElement>(null);
  const [progress, setProgress] = useState<{ goal: string; state: MissionState; run: string; stop: string }>({ goal: '', state: 'open', run: '', stop: '' });
  const { goal, stopsAt } = mission;
  const finish = useCallback((finished: ExecutionResult) => {
    const last = finished.steps[finished.steps.length - 1];
    const stop = finished.success ? 'ran to the end' : last ? `stopped at ${last.instruction}` : 'was rejected before the first instruction';
    setProgress(previous => previous.goal === goal && previous.state === 'done' ? previous : { goal, state: missionState(stopsAt, experiment, finished), run: runKey, stop });
  }, [goal, stopsAt, experiment, runKey]);
  const state: MissionState = progress.goal !== goal ? 'open' : progress.state === 'missed' && progress.run !== runKey ? 'open' : progress.state;
  const edited = experiment !== 'original';

  return <section className="panel execution-lesson" aria-label="Script execution lab">
    <div className="execution-setup">
      {inputs > 1 && <label>Input<select aria-label="Execution input" value={inputIndex} onChange={event => chooseInput(Number(event.target.value))}>{Array.from({ length: inputs }, (_, i) => <option key={i} value={i}>Input {i + 1}</option>)}</select></label>}
      <label htmlFor={`${id}-experiment`}>Check this spend<select ref={select} id={`${id}-experiment`} value={experiment} onChange={event => chooseExperiment(event.target.value)}>{experiments.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      {extraControl}
    </div>
    {error ? <p className="input-error" role="alert">{error}</p> : <Run key={runKey} {...run} result={result} ignoredEdit={edited ? ignoredEdit : null} onFinish={finish} />}
    <section className={`execution-mission ${state}`} aria-label="Mission"><div aria-live="polite"><span className="output-kicker">{state === 'done' ? <Check size={13} aria-hidden="true" /> : <Flag size={13} aria-hidden="true" />}{state === 'done' ? 'MISSION COMPLETE' : 'YOUR MISSION'}</span><h3>{goal}</h3>{state === 'done' ? <p>{mission.done}</p> : state === 'missed' ? <p>Not yet: this run {progress.stop}. Try a different change.</p> : <p>Change one thing in a copy of the transaction and run it. Python decides whether you got it.</p>}</div>
      {state !== 'done' && <div className="execution-mission-actions"><button type="button" className="secondary-button" onClick={() => select.current?.focus()}>Choose a change</button><details><summary>Give me a hint</summary><p>{mission.hint}</p></details></div>}
    </section>
    <details className="mining-details"><summary>How this check works, and what the lab leaves out</summary>{notes}</details>
    {context && <details className="mining-details"><summary>The scripts behind this input</summary>{context}</details>}
    {result && <details className="mining-details"><summary>Python executed for this run</summary><p>The bitcoin_education helper is included with this project. To run this example locally, add public/python to your Python module path.</p><pre>{result.python}</pre></details>}
  </section>;
}
