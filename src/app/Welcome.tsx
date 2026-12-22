import { useState } from 'react';
import app from '../../app.config.json';
import { Icon, type IconName } from '../ui/icons';
import { Button } from '../ui/parts';

const PAGES: { icon: IconName; title: string; text: string }[] = [
  { icon: 'plane', title: 'See where you are, even in a plane', text: 'Your journey on a live 3D map with mountains, coasts and cities. It uses only the GPS of your phone, so airplane mode can stay on.' },
  { icon: 'download', title: 'Download the map at home', text: 'Choose your route before you travel. After that everything works without internet.' },
  { icon: 'journeys', title: 'Every journey is kept', text: 'Recording goes on with the screen off. Journeys and photos stay only on this phone. There is no account.' },
];

export function Welcome({ onDone }: { onDone: (demo: boolean) => void }) {
  const [page, setPage] = useState(0);
  const p = PAGES[page]!;
  const last = page === PAGES.length - 1;
  return (
    <main className="welcome">
      <div className="welcome-top"><b>{app.appName}</b>{!last && <button type="button" className="btn ghost" onClick={() => setPage(PAGES.length - 1)}>Skip</button>}</div>
      <div className="welcome-body" key={page}>
        <div className="orbit" aria-hidden="true">
          <svg viewBox="0 0 240 240"><circle cx="120" cy="120" r="78" /><ellipse cx="120" cy="120" rx="34" ry="78" /><path d="M42 120h156M55 78h130M55 162h130" /><path className="route" d="M52 166Q104 20 196 88" /></svg>
          <i><Icon name={p.icon} size={40} /></i>
        </div>
        <h1>{p.title}</h1>
        <p>{p.text}</p>
      </div>
      <div className="dots" aria-label={`Page ${page + 1} of ${PAGES.length}`}>{PAGES.map((_, i) => <i key={i} className={i === page ? 'on' : ''} />)}</div>
      <div className="welcome-end">
        {last ? <><Button kind="primary" className="start" wide onClick={() => onDone(true)}>Watch a demo flight</Button><Button kind="ghost" wide onClick={() => onDone(false)}>Go to the map</Button></> : <Button kind="primary" className="start" wide onClick={() => setPage(page + 1)}>Next</Button>}
      </div>
    </main>
  );
}
