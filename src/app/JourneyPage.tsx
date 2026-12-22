import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import app from '../../app.config.json';
import { toGpx } from '../core/gpx';
import type { Point } from '../core/model';
import { replayAt, series } from '../core/replay';
import { dayShift, localDate, localTime } from '../core/time';
import { altitude, coordinates, distanceText, durationText, speed, type Shown } from '../core/units';
import { complete, readPoints } from '../data/journeys';
import { loadWorld, type World } from '../data/world';
import { mapView } from '../map/map-view';
import { recorder } from '../recorder';
import type { Journey, JourneyEvent, JourneyPatch, Photo, StoredPoint } from '../recorder/types';
import { Chart } from '../ui/Chart';
import { Button, Group, IconButton, Page, Row, Segmented, Sheet, useBack, Value } from '../ui/parts';
import { ModePicker } from './ModePicker';
import { removeJourney } from './Journeys';
import { MODE_INFO } from './labels';
import { ShareCard } from './ShareCard';
import { ageText } from '../core/stamp';
import { failed, settings, toast, ui, useSettings } from './store';

type Data = { journey: Journey; events: JourneyEvent[]; photos: Photo[]; points: StoredPoint[] };
const EVENT_TEXT: Partial<Record<JourneyEvent['type'], string>> = { takeoff: 'Take-off', landing: 'Landing', moment: 'Marked moment' };
const REPLAY_SECONDS = 60;

export function JourneyPage({ id }: { id: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [world, setWorld] = useState<World | null>(null);
  const load = useCallback(async () => {
    try {
      const got = await recorder.getJourney({ id });
      const [journey, points] = await Promise.all([complete(got.journey), readPoints({ id, maxPoints: 8000 })]);
      setData({ ...got, journey, points });
    } catch (e) {
      failed('journey', e);
      ui.set({ overlay: null });
    }
  }, [id]);
  useEffect(() => {
    void Promise.resolve().then(load);
    void loadWorld().then(setWorld, () => {});
  }, [load]);
  if (!data) return <Page title="Journey" onBack={() => ui.set({ overlay: null })}><p>Loading…</p></Page>;
  return <Details {...data} world={world} reload={load} />;
}

function Details({ journey: j, events, photos, points, world, reload }: Data & { world: World | null; reload: () => Promise<void> }) {
  const u = useSettings((s) => s.units);
  const colorBy = useSettings((s) => s.colorBy);
  const from = points[0]?.t ?? j.startedAt;
  const to = points.at(-1)?.t ?? from;
  const [t, setT] = useState(from);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState<1 | 2 | 4>(1);
  const [follow, setFollow] = useState(false);
  const [menu, setMenu] = useState(false);
  const [edit, setEdit] = useState(false);
  const [share, setShare] = useState(false);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const slot = useRef<HTMLDivElement>(null);
  const now = useRef(from);
  const close = () => ui.set({ overlay: null });
  useBack(close);

  const seek = useCallback((time: number) => {
    now.current = time;
    setT(time);
    mapView.wake();
  }, []);

  useLayoutEffect(() => {
    mapView.attach(slot.current!);
    mapView.setInsets(0, 0);
    mapView.setTrack(points, j.mode, colorBy);
    mapView.setVehicle(j.mode);
    mapView.setPlaces(photos.filter((p) => p.lat !== null).map((p) => ({ name: 'Photo', lat: p.lat!, lon: p.lon! })));
    mapView.follow(() => {
      const s = replayAt(points, now.current);
      return s && { ...s, altM: s.altM ?? 0 };
    });
    mapView.fit(points, 14, 45);
    return () => {
      mapView.follow(null);
      mapView.setPlaces([]);
    };
  }, [points, photos, j.mode, colorBy]);

  // The whole journey takes one minute, half or a quarter of it.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let before = performance.now();
    let shown = 0;
    const tick = (at: number) => {
      now.current = Math.min(to, now.current + ((at - before) / 1000) * ((to - from) / REPLAY_SECONDS) * rate);
      before = at;
      mapView.wake();
      if (at - shown > 120 || now.current >= to) {
        shown = at;
        setT(now.current);
      }
      if (now.current >= to) setPlaying(false);
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, rate, from, to]);

  const play = () => {
    if (now.current >= to) seek(from);
    if (!playing && !follow) {
      setFollow(true);
      mapView.setCamera('chase');
    }
    setPlaying(!playing);
  };
  const overview = () => {
    setFollow(!follow);
    if (follow) mapView.fit(points, 14, 45);
    else mapView.setCamera('chase');
  };

  const state = useMemo(() => replayAt(points, t), [points, t]);
  const alts = useMemo(() => series(points, (p) => p.altMsl), [points]);
  const speeds = useMemo(() => series(points, (p) => p.speed), [points]);
  const text = (s: Shown) => (s.unit ? `${s.value} ${s.unit}` : s.value);
  const s = j.stats;
  const endZone = j.endZone ?? j.startZone;
  const shift = j.endedAt === null ? 0 : dayShift(j.startedAt, j.startZone, j.endedAt, endZone);
  const marks = events.filter((e) => EVENT_TEXT[e.type]);

  const exportGpx = async () => {
    setMenu(false);
    try {
      const all = await readPoints({ id: j.id });
      const file = await recorder.saveText({ name: `${fileName(j)}.gpx`, text: toGpx(j.name, all, app.appName) });
      await recorder.shareFile({ uri: file.uri, title: j.name });
    } catch (e) {
      failed('GPX', e);
    }
  };
  return (
    <main className="page over details" aria-label={j.name}>
      <header className="page-head"><IconButton icon="back" label="Back" onClick={close} /><h1>{j.name}</h1><IconButton icon="share" label="Share a picture" onClick={() => setShare(true)} /><IconButton icon="more" label="More" onClick={() => setMenu(true)} /></header>
      <div className="details-map"><div className="map-slot" ref={slot} />
        {j.isDemo && <em className="tag on-map">DEMO</em>}
        <div className="details-now float">
          {state?.measured === false ? <span>No GPS here</span> : <><span>{text(altitude(state?.altM, u))}</span><span>{text(speed(state?.speed, u))}</span></>}
          <span>{localTime(t, t - from > (to - from) / 2 ? endZone : j.startZone)}</span>
        </div>
        <span className="credit on-map-credit">© EOX · © OpenStreetMap · OpenFreeMap · Mapzen</span>
      </div>
      {points.length > 1 && (
        <div className="player">
          <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause the replay' : 'Play the replay'} className="play" onClick={play} />
          <input type="range" min={0} max={1000} value={Math.round(((t - from) / Math.max(1, to - from)) * 1000)} aria-label="Position in the journey" onChange={(e) => seek(from + (Number(e.target.value) / 1000) * (to - from))} />
          <button type="button" className="btn ghost rate" aria-label={`Replay speed ${rate}x. Change.`} onClick={() => setRate(rate === 1 ? 2 : rate === 2 ? 4 : 1)}>{rate}x</button>
          <IconButton icon={follow ? 'map' : 'view'} label={follow ? 'Show the whole journey' : 'Follow the vehicle'} onClick={overview} />
        </div>
      )}
      <div className="page-body">
        {points.length === 0 && <p>No GPS position was recorded on this journey.</p>}
        <Chart title="Altitude" lines={alts} from={from} to={to} t={t} onSeek={seek} format={(v) => text(altitude(v, u))} value={state?.measured ? text(altitude(state.altM, u)) : 'No GPS'} />
        <Chart title="Speed" zero lines={speeds} from={from} to={to} t={t} onSeek={seek} format={(v) => text(speed(v, u))} value={state?.measured ? text(speed(state.speed, u)) : 'No GPS'} />
        {photos.length > 0 && (
          <div className="photos">{photos.map((p) => <button key={p.id} type="button" onClick={() => { setPhoto(p); if (p.lat !== null) seek(Math.max(from, Math.min(to, p.t))); }}><img src={p.src} alt={`Photo at ${localTime(p.t, j.startZone)}`} loading="lazy" /></button>)}</div>
        )}
        <div className="card stats">
          <Value label="Distance" shown={distanceText(s.distanceM, u)} />
          <Value label="Duration" shown={{ value: durationText(s.durationMs), unit: '' }} />
          <Value label="Moving time" shown={{ value: durationText(s.movingMs), unit: '' }} />
          <Value label="Highest altitude" shown={altitude(s.maxAltM, u)} />
          <Value label="Top speed" shown={speed(s.maxSpeedMps, u)} />
          <Value label="Average speed" shown={speed(s.avgSpeedMps, u)} />
          <Value label="GPS coverage" shown={{ value: `${Math.round(s.coveragePct)}`, unit: '%' }} />
          <Value label="Start" shown={{ value: localTime(j.startedAt, j.startZone), unit: '' }} />
          <Value label="End" shown={{ value: j.endedAt === null ? '–' : localTime(j.endedAt, endZone), unit: shift === 0 ? '' : `${shift > 0 ? '+' : '−'}${Math.abs(shift)} day` }} />
        </div>
        <div className="card">
          <Row icon={MODE_INFO[j.mode].icon} title={localDate(j.startedAt, j.startZone)} hint={MODE_INFO[j.mode].label} />
          {j.countries && j.countries.length > 0 && <Row icon="map" title={j.countries.map((c) => world?.countryName(c) ?? c).join(', ')} hint="Countries crossed" />}
          {j.notes && <Row icon="edit" title={j.notes} hint="Notes" />}
        </div>
        {marks.length > 0 && <Group title="Moments">{marks.map((e) => <Row key={e.id} icon={e.type === 'moment' ? 'star' : 'plane'} title={e.data || EVENT_TEXT[e.type]!} hint={localTime(e.t, j.startZone)} onClick={() => seek(Math.max(from, Math.min(to, e.t)))} />)}</Group>}
      </div>
      {menu && (
        <Sheet title={j.name} onClose={() => setMenu(false)}>
          <div className="card">
            <Row icon="edit" title="Edit name, type and notes" onClick={() => { setMenu(false); setEdit(true); }} />
            <Row icon="view" title={`Colour by ${colorBy === 'altitude' ? 'speed' : 'altitude'}`} onClick={() => { settings.set({ colorBy: colorBy === 'altitude' ? 'speed' : 'altitude' }); setMenu(false); }} />
            <Row icon="file" title="Export as GPX" hint="Contains every exact position" onClick={() => void exportGpx()} />
            <Row icon="trash" title="Delete" onClick={() => { close(); removeJourney(j, () => ui.set({ changed: ui.get().changed + 1 })); }} />
          </div>
        </Sheet>
      )}
      {edit && <Edit j={j} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); ui.set({ changed: ui.get().changed + 1 }); void reload(); }} />}
      {share && <ShareCard j={j} points={points as Point[]} onClose={() => setShare(false)} />}
      {photo && <PhotoView p={photo} zone={j.startZone} demo={j.isDemo} onClose={() => setPhoto(null)} />}
    </main>
  );
}

const fileName = (j: Journey) => `${j.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'journey'}-${new Date(j.startedAt).toISOString().slice(0, 10)}`;

function Edit({ j, onClose, onSaved }: { j: Journey; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(j.name);
  const [mode, setMode] = useState(j.mode);
  const [notes, setNotes] = useState(j.notes);
  const save = async () => {
    try {
      const patch: JourneyPatch = { name: name.trim() || j.name, mode, notes: notes.trim() };
      await recorder.updateJourney({ id: j.id, patch });
      toast('Saved.');
      onSaved();
    } catch (e) {
      failed('saving', e);
    }
  };
  return (
    <Sheet title="Edit journey" onClose={onClose}>
      <input className="field" aria-label="Name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <ModePicker value={mode} onChange={setMode} />
      <textarea className="field" aria-label="Notes" placeholder="Notes" value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} />
      <Button kind="primary" wide onClick={() => void save()}>Save</Button>
    </Sheet>
  );
}

function PhotoView({ p, zone, demo, onClose }: { p: Photo; zone: string; demo: boolean; onClose: () => void }) {
  const u = useSettings((s) => s.units);
  const facts = [localTime(p.t, zone), p.altMsl === null ? '' : `${altitude(p.altMsl, u).value} ${altitude(p.altMsl, u).unit}`, p.lat === null ? '' : coordinates(p.lat, p.lon!), p.fixAgeMs !== null && ageText(p.fixAgeMs) ? `GPS ${ageText(p.fixAgeMs)}` : ''].filter(Boolean);
  const [which, setWhich] = useState<'stamped' | 'clean'>('stamped');
  return (
    <Sheet title="Photo" onClose={onClose}>
      <img className="big-photo" src={which === 'clean' && p.cleanSrc ? p.cleanSrc : p.src} alt="" />
      {p.cleanSrc && <Segmented label="Version" value={which} onChange={setWhich} options={[{ value: 'stamped', label: 'With stamp' }, { value: 'clean', label: 'Without' }]} />}
      <p>{facts.join(' · ')}</p>
      {p.lat !== null && !demo && <p>The photo file contains the exact place. Many messengers remove it, email does not.</p>}
      <Button icon="share" wide onClick={() => recorder.shareFile({ uri: which === 'clean' ? p.cleanUri : p.stampedUri, title: 'Photo' }).catch((e: unknown) => failed('share', e))}>Share</Button>
    </Sheet>
  );
}
