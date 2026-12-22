import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { loadWorld, type World } from '../data/world';
import type { Place } from '../recorder/types';
import { Button, Empty, Page, Row } from '../ui/parts';
import { noteError } from './store';

/** Search by airport code or city name, without internet. */
export function PlacePicker({ title, onPick, onClose, onMap }: { title: string; onPick: (p: Place) => void; onClose: () => void; onMap?: () => void }) {
  const [text, setText] = useState('');
  const [world, setWorld] = useState<World | null>(null);
  const query = useDeferredValue(text);
  useEffect(() => void loadWorld().then(setWorld, (e: unknown) => noteError('places', e)), []);
  const found = useMemo(() => world?.search(query, 30) ?? [], [world, query]);
  return (
    <Page title={title} onBack={onClose}>
      <input className="field" type="search" autoFocus placeholder="Airport code or city, e.g. DEL" aria-label="Search a place" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" spellCheck={false} />
      {onMap && <Button icon="pin" onClick={onMap}>Choose on the map</Button>}
      {found.length > 0 && (
        <div className="card">
          {found.map((r, i) => <Row key={i} icon={r.place.iata ? 'plane' : 'pin'} title={r.place.iata ? `${r.place.name} (${r.place.iata})` : r.place.name} hint={r.detail} onClick={() => onPick(r.place)} />)}
        </div>
      )}
      {query.trim() && found.length === 0 && world && <Empty icon="search" title="Nothing found"><p>Try the three-letter airport code or a larger city nearby.</p></Empty>}
    </Page>
  );
}
