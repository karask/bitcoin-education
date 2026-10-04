import { ArrowLeft, ArrowRight, Clock3 } from 'lucide-react';
import './lessonConnections.css';

type ConnectedLesson = 'transaction' | 'signing' | 'execution' | 'timelocks';

const previousLessons = {
  transaction: { href: '#coins', label: 'UTXOs & coin selection' },
  signing: { href: '#transaction', label: 'Transaction anatomy' },
  execution: { href: '#signing', label: 'Signing' },
  timelocks: { href: '#execution', label: 'Script execution' },
} satisfies Record<ConnectedLesson, { href: string; label: string }>;

export function PreviousLesson({ page }: { page: ConnectedLesson }) {
  const previous = previousLessons[page];
  return <a className="lesson-previous" href={previous.href}>
    <ArrowLeft size={14} aria-hidden="true" /><span>Builds on: {previous.label}</span>
  </a>;
}

const nextLessons = {
  transaction: {
    topic: 'Transactions', title: 'Give this payment its signatures.',
    description: 'You have chosen the inputs and outputs. Next, use the matching keys to authorize each input. Your transaction carries into Signing.',
    href: '#signing', label: 'Continue to signing',
  },
  signing: {
    topic: 'Scripts', title: 'Check what the signatures authorize.',
    description: 'Signing supplied the authorization data. Next, check the same signed transaction against each previous output’s spending condition in Script execution.',
    href: '#execution', label: 'Verify with Script execution',
  },
  execution: {
    topic: 'Network & Blocks', title: 'Follow this transaction to other nodes.',
    description: 'Next, explore how nodes receive and assess the signed transaction. Execution experiments use a separate copy; the transaction carried into Propagation keeps its original signed bytes.',
    href: '#propagation', label: 'Explore propagation',
  },
  timelocks: {
    topic: 'Scripts', title: 'Return to your transaction journey.',
    description: 'This timing lab uses its own P2WSH example. Return to Script execution to resume your selected transaction and continue from there into Propagation. Your earlier draft and signed result stay in memory while this tab is open.',
    href: '#execution', label: 'Return to Script execution',
  },
} satisfies Record<ConnectedLesson, { topic: string; title: string; description: string; href: string; label: string }>;

export function LessonConnections({ page, ready = true }: { page: ConnectedLesson; ready?: boolean }) {
  if (!ready && page !== 'execution') return null;
  const next = nextLessons[page];
  return <section className="lesson-connections" aria-label="Continue learning">
    {ready && <div className="lesson-next">
      <div><span className="output-kicker">NEXT · {next.topic.toUpperCase()}</span><h2>{next.title}</h2><p>{next.description}</p></div>
      <a className="primary-button" href={next.href}>{next.label}<ArrowRight size={16} aria-hidden="true" /></a>
    </div>}
    {page === 'execution' && <div className="lesson-related">
      <Clock3 size={20} aria-hidden="true" />
      <div><span className="output-kicker">EXPLORE MORE · SCRIPTS</span><h3>What if a signature is valid, but the spend is too early?</h3><p>Use a separate signed example to explore transaction locks, CLTV, and CSV. Then return here to your selected transaction.</p></div>
      <a className="secondary-button" href="#timelocks">Explore timelocks<ArrowRight size={15} aria-hidden="true" /></a>
    </div>}
  </section>;
}
