import { useCallback, useEffect, useState } from 'react';
import { localDate } from '../core/time';
import { distanceText, durationText } from '../core/units';
import { listJourneys } from '../data/journeys';
import { recorder } from '../recorder';
import type { Journey } from '../recorder/types';
import { Icon } from '../ui/icons';
import { Button, Empty, Page } from '../ui/parts';
import { MODE_INFO } from './labels';
import { live } from './live';
import { thumbnail } from './picture';
import { failed, settings, toast, ui, useSettings, useStore } from './store';

export async function backup(): Promise<void> {
  try {
    toast('Making the backup. This can take a minute.');
    const file = await recorder.exportBackup({ photos: true, settings: JSON.stringify(settings.get()) });
    const { journeys } = await recorder.listJourneys({ includeDemo: false });
    settings.set({ backupAt: journeys.length });
    await recorder.shareFile({ uri: file.uri, title: file.name });
    toast(file.inDownloads ? 'Backup saved in Downloads/GPS Buddy. Keep a copy that is not on this phone.' : 'Backup made. Keep it somewhere that is not this phone.');
  } catch (e) {
    failed('backup', e);
  }
}

export function removeJourney(j: Journey, done: () => void): void {
  recorder.deleteJourney({ id: j.id }).then(() => {
    done();
    toast(`"${j.name}" deleted.`, { label: 'Undo', run: () => void recorder.restoreJourney({ id: j.id }).then(done, (e: unknown) => failed('undo', e)) });
  }, (e: unknown) => failed('delete', e));
}

export function Journeys() {
  const [all, setAll] = useState<Journey[] | null>(null);
  const backupAt = useSettings((s) => s.backupAt);
  const u = useSettings((s) => s.units);
  const version = useStore(ui, (v) => v.changed);
  const last = useStore(live, (l) => l.finished);
  const load = useCallback(() => listJourneys().then(setAll, (e: unknown) => failed('journeys', e)), []);
  useEffect(() => void load(), [load, version, last]);

  const real = all?.filter((j) => !j.isDemo) ?? [];
  const demos = all?.filter((j) => j.isDemo) ?? [];
  const total = distanceText(real.reduce((n, j) => n + j.stats.distanceM, 0), u);
  return (
    <Page title="Journeys">
      {real.length > 0 && (
        <div className="totals"><div><b>{real.length}</b><small>{real.length === 1 ? 'journey' : 'journeys'}</small></div><div><b>{total.value}</b><small>{total.unit}</small></div><div><b>{new Set(real.flatMap((j) => j.countries ?? [])).size}</b><small>countries</small></div></div>
      )}
      {real.length - backupAt >= 5 && (
        <div className="card pad">
          <b>Make a backup</b>
          <p>Your journeys exist only on this phone. Save one file somewhere else, for example in your cloud storage.</p>
          <div className="buttons"><Button onClick={() => settings.set({ backupAt: real.length })}>Later</Button><Button kind="primary" icon="share" onClick={() => void backup()}>Back up</Button></div>
        </div>
      )}
      {all?.length === 0 && <Empty icon="journeys" title="No journeys yet"><p>Press Start on the map. The journey appears here when you finish it.</p><Button kind="primary" onClick={() => ui.set({ tab: 'map' })}>Go to the map</Button></Empty>}
      {real.length > 0 && <List journeys={real} />}
      {demos.length > 0 && <section className="group"><h2>Demo journeys, not counted</h2><List journeys={demos} /></section>}
    </Page>
  );
}

function List({ journeys }: { journeys: Journey[] }) {
  const u = useSettings((s) => s.units);
  return (
    <div className="journey-list">
      {journeys.map((j) => {
        const d = distanceText(j.stats.distanceM, u);
        return (
          <button key={j.id} type="button" className="card journey" onClick={() => ui.set({ overlay: { kind: 'journey', id: j.id } })}>
            <Thumb j={j} />
            <span className="row-text">
              <b>{j.name || MODE_INFO[j.mode].label}</b>
              <small><Icon name={MODE_INFO[j.mode].icon} size={16} /> {localDate(j.startedAt, j.startZone)}</small>
              <small>{d.value} {d.unit} · {durationText(j.stats.durationMs)}{j.photoCount > 0 && ` · ${j.photoCount} ${j.photoCount === 1 ? 'photo' : 'photos'}`}</small>
            </span>
            {j.isDemo && <em className="tag">DEMO</em>}
          </button>
        );
      })}
    </div>
  );
}

function Thumb({ j }: { j: Journey }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let on = true;
    void thumbnail(j).then((s) => on && setSrc(s), () => {});
    return () => void (on = false);
  }, [j]);
  return <span className="thumb">{src && <img src={src} alt="" />}</span>;
}
