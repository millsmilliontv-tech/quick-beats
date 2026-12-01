import { useState } from 'preact/hooks';
import { finishOnboarding, isIOS } from '../state';

const CARDS = () => [
  {
    h: 'Grab',
    p: isIOS()
      ? 'In Splice, tap Download, then Save to Files. Then tap Import here and pick them from On My Device › Splice › Samples.'
      : 'In Splice, tap Download, then Share, then Quick Beats. Your loops land straight in the app, keeping their original names.',
  },
  { h: 'Build', p: 'Everything snaps to one tempo. Tap steps, chop loops into pads, drag pads into a new order, and chain patterns into a song.' },
  { h: 'Finish & License', p: 'One tap renders the WAV into Google Drive for Sage. Then grab the Splice certificate and share the PDF back. About a minute.' },
];

export function Onboarding() {
  const [i, setI] = useState(0);
  const cards = CARDS();
  const c = cards[i];
  return (
    <div class="onb" role="dialog" aria-label="Welcome to Quick Beats">
      <div class="row">
        <span class="logo grow">Quick Beats</span>
        <button class="ghost" onClick={finishOnboarding}>
          Skip
        </button>
      </div>
      <div class="slide">
        <div class="num">{i + 1}</div>
        <h2>{c.h}</h2>
        <p>{c.p}</p>
      </div>
      <div class="dots">
        {cards.map((_, k) => (
          <i class={k === i ? 'on' : ''} key={k} />
        ))}
      </div>
      <button class="primary big" onClick={() => (i < cards.length - 1 ? setI(i + 1) : finishOnboarding())}>
        {i < cards.length - 1 ? 'Next' : 'Start'}
      </button>
    </div>
  );
}
