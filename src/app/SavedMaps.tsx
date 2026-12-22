import { useCallback, useEffect, useState } from 'react';
import { bytes } from '../core/units';
import { recorder } from '../recorder';
import type { Region, StorageInfo } from '../recorder/types';
import { Icon } from '../ui/icons';
import { Button, Empty, Group, Page, Row, Sheet } from '../ui/parts';
import { MODE_INFO } from './labels';
import { failed, toast, ui, useStore } from './store';

export function SavedMaps() {
  const [regions, setRegions] = useState<Region[] | null>(null);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [remove, setRemove] = useState<Region | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, s] = await Promise.all([recorder.listRegions(), recorder.storageInfo()]);
      setRegions(r.regions);
      setStorage(s);
    } catch (e) {
      failed('saved maps', e);
    }
  }, []);
  // Also after the planner was closed, which stays on top of this page and may have added a map.
  const open = useStore(ui, (u) => u.overlay === null);
  useEffect(() => {
    if (open) void Promise.resolve().then(load);
  }, [load, open]);
  useEffect(() => {
    const l = recorder.addListener('downloadProgress', (r) => {
      setRegions((all) => all?.map((x) => (x.id === r.id ? r : x)) ?? null);
      if (r.status === 'ready' || r.status === 'part_done') void recorder.storageInfo().then(setStorage, () => {});
    });
    return () => void l.then((x) => x.remove());
  }, []);

  const act = (f: () => Promise<unknown>) => void f().then(load, (e: unknown) => failed('map', e));
  return (
    <Page title="Saved maps">
      <Button kind="primary" wide icon="plus" onClick={() => ui.set({ overlay: { kind: 'planner' } })}>Map for a route</Button>
      {regions?.length === 0 && <Empty icon="download" title="No saved maps yet"><p>Download the map of your route at home. Then everything works in airplane mode.</p></Empty>}
      {regions?.map((r) => <RegionCard key={r.id} r={r} act={act} onRemove={() => setRemove(r)} />)}
      {storage && (
        <Group title="Storage on this phone">
          <Row title="Saved maps" end={<b>{bytes(storage.regionBytes)}</b>} />
          <Row title="Map cache" hint={`Parts of the map you looked at online, at most ${bytes(storage.cacheLimit)}`} end={<b>{bytes(storage.cacheBytes)}</b>} />
          <Row title="Journeys" end={<b>{bytes(storage.databaseBytes)}</b>} />
          <Row title="Free" end={<b>{bytes(storage.freeBytes)}</b>} />
          <Row icon="trash" title="Empty the map cache" hint="Saved maps stay" onClick={() => act(async () => { await recorder.clearCache(); toast('Map cache emptied.'); })} />
        </Group>
      )}
      {remove && (
        <Sheet title={`Delete "${remove.name}"?`} onClose={() => setRemove(null)}>
          <p>This frees up to {bytes(remove.bytes)}. Parts that another saved map needs are kept. Your journeys are not touched.</p>
          <div className="buttons"><Button onClick={() => setRemove(null)}>Keep</Button><Button kind="danger" icon="trash" onClick={() => { act(() => recorder.deleteRegion({ id: remove.id })); setRemove(null); }}>Delete</Button></div>
        </Sheet>
      )}
    </Page>
  );
}

function RegionCard({ r, act, onRemove }: { r: Region; act: (f: () => Promise<unknown>) => void; onRemove: () => void }) {
  const share = r.tilesTotal > 0 ? r.tilesDone / r.tilesTotal : 0;
  const text = {
    new: 'Not downloaded yet', downloading: `Downloading · ${Math.floor(share * 100)} %`, waiting: r.message || 'Starting', paused: r.message || `Paused at ${Math.floor(share * 100)} %`,
    part_done: `Download ${r.partsDone} of ${r.parts} is finished`, ready: 'Ready for airplane mode', failed: r.message,
  }[r.status];
  const busy = r.status === 'downloading' || r.status === 'waiting';
  return (
    <section className="card region" data-status={r.status}>
      <div className="row">
        <Icon name={MODE_INFO[r.mode].icon} />
        <span className="row-text"><b>{r.name}</b><small>{{ light: 'Light', normal: 'Normal', detailed: 'Detailed' }[r.detail]} · {busy ? `${bytes(r.bytes)} of about ${bytes(Math.max(r.bytes, share > 0.15 ? r.bytes / share : r.bytesEstimated))}` : bytes(r.bytes)}</small></span>
        <button type="button" className="icon-btn" aria-label={`Delete ${r.name}`} onClick={onRemove}><Icon name="trash" size={22} /></button>
      </div>
      <div className="pad">
        {r.status !== 'ready' && <progress value={share} max={1} aria-label="Download progress" />}
        <div className={`status ${r.status}`} role="status">{r.status === 'ready' && <Icon name="check" size={20} />}{r.status === 'failed' && <Icon name="warn" size={20} />}<span>{text}</span></div>
        {r.status === 'ready' && <Button icon="offline" onClick={() => ui.set({ overlay: { kind: 'preview', region: r } })}>Preview without internet</Button>}
        {busy && <Button icon="pause" onClick={() => act(() => recorder.pauseDownload({ id: r.id }))}>Pause</Button>}
        {(r.status === 'paused' || r.status === 'new' || r.status === 'failed') && <Button kind="primary" icon="download" onClick={() => act(() => recorder.resumeDownload({ id: r.id, wifiOnly: r.wifiOnly }))}>{r.status === 'new' ? 'Download' : 'Continue'}</Button>}
        {r.status === 'part_done' && <Button kind="primary" icon="download" onClick={() => act(() => recorder.downloadRegion({ id: r.id, wifiOnly: r.wifiOnly }))}>Start download {r.partsDone + 1} of {r.parts}</Button>}
      </div>
    </section>
  );
}
