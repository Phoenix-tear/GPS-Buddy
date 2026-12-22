import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { scaleMax } from '../core/colors';
import type { Mode } from '../core/model';
import { altitude, durationText, distanceText, heading, speed } from '../core/units';
import type { CameraMode } from '../map/cameras';
import { mapView, placeText } from '../map/map-view';
import { recorder } from '../recorder';
import type { Place } from '../recorder/types';
import { DEMOS } from '../sim/demos';
import { Icon, type IconName } from '../ui/icons';
import { Button, Fullscreen, IconButton, Row, Sheet, Value } from '../ui/parts';
import type { DemoSpeed } from './demo';
import { MODE_INFO, NUMBER_LABELS, numberFor, useful } from './labels';
import { live, session } from './live';
import { ModePicker } from './ModePicker';
import { PlacePicker } from './PlacePicker';
import { failed, settings, ui, useSettings, useStore } from './store';

const VIEWS: { id: Exclude<CameraMode, 'free'>; label: string; hint: string; icon: IconName }[] = [
  { id: 'chase', label: 'Chase', hint: 'Behind the vehicle', icon: 'view' },
  { id: 'top', label: 'Top view', hint: 'Straight down, north is up', icon: 'map' },
  { id: 'pilot', label: 'Pilot view', hint: 'Look ahead from inside', icon: 'plane' },
];

export function MapScreen({ active }: { active: boolean }) {
  const status = useStore(live, (l) => l.status);
  const finished = useStore(live, (l) => l.finished);
  const slot = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [demos, setDemos] = useState(false);

  useLayoutEffect(() => {
    if (!active) return;
    mapView.attach(slot.current!);
    session.show(true);
    return () => session.show(false);
  }, [active]);

  // The vehicle stays in the middle of the part that is not covered.
  useEffect(() => {
    const el = panel.current;
    if (!active || !el) return;
    const fit = () => {
      const landscape = window.innerWidth > window.innerHeight && window.innerHeight <= 520;
      mapView.setInsets(landscape ? 0 : 60, landscape ? 0 : el.offsetHeight + 16);
    };
    const seen = new ResizeObserver(fit);
    seen.observe(el);
    fit();
    return () => seen.disconnect();
  }, [active, status]);

  const running = status === 'recording' || status === 'paused';
  return (
    <div className="stage-inner" hidden={!active}>
      <div className="map-slot" ref={slot} />
      <div className={`hud ${running ? 'live' : 'idle'}`}>
        {running ? <LiveTop /> : <IdleTop />}
        {running ? <Side /> : <div className="middle"><div /><div className="side"><IconButton icon="target" label="Show where I am" onClick={() => void whereAmI()} /></div></div>}
        <button type="button" className="credit" onClick={() => ui.set({ overlay: { kind: 'about' } })}>© EOX · © OpenStreetMap · OpenFreeMap · Mapzen</button>
        <div className="panel" ref={panel}>{running ? <LivePanel /> : <StartPanel onDemo={() => setDemos(true)} />}</div>
      </div>
      {active && status === 'interrupted' && <Interrupted />}
      {active && demos && <DemoSheet onClose={() => setDemos(false)} />}
      {active && finished && <Finished />}
      {active && running && <Glance />}
    </div>
  );
}

let searchTimer = 0;
/** GPS costs battery, so it does not stay on after the position was shown. A running journey has its own GPS. */
function endSearch(afterMs: number): void {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => void recorder.watchGps({ on: false }).then((gps) => live.set({ gps }), () => {}), afterMs);
}
async function whereAmI(): Promise<void> {
  try {
    if ((await recorder.requestPermission({ what: 'location' })).result !== 'granted') return ui.set({ toast: { text: 'Location is not allowed.', action: { label: 'Settings', run: () => void recorder.openAppSettings() } } });
    const now = await recorder.watchGps({ on: true });
    const at = now.position ?? live.get().gps?.position;
    if (at && at.ageMs < 60_000) {
      mapView.flyTo(at, 12);
      endSearch(10_000);
    } else {
      endSearch(300_000);
      ui.set({ toast: { text: 'Searching for your position. This can take a minute.' } });
      const stop = live.subscribe(() => {
        const p = live.get().gps?.position;
        if (!p || p.ageMs > 60_000) return;
        stop();
        endSearch(10_000);
        ui.set({ toast: null });
        if (live.get().status === 'idle' && ui.get().tab === 'map') mapView.flyTo(p, 12);
      });
    }
  } catch (e) {
    failed('position', e);
  }
}

function IdleTop() {
  const gps = useStore(live, (l) => l.gps);
  if (!gps?.searching) return <div className="top" />;
  return <div className="top"><div className="chip float"><i className="dot search" /><span>Searching · {gps.satsSeen} satellites in view</span></div></div>;
}

function StartPanel({ onDemo }: { onDemo: () => void }) {
  const mode = useSettings((s) => s.mode);
  const [to, setTo] = useState<Place | null>(null);
  const [from, setFrom] = useState<Place | null>(null);
  const [pick, setPick] = useState<'to' | 'from' | null>(null);
  const [ask, setAsk] = useState<'location' | 'refused' | null>(null);
  const [busy, setBusy] = useState(false);

  const begin = async () => {
    setBusy(true);
    try {
      const { location } = await recorder.checkPermissions();
      if (location !== 'granted') return setAsk(location === 'denied' ? 'refused' : 'location');
      await go();
    } catch (e) {
      failed('start', e);
    } finally {
      setBusy(false);
    }
  };
  const go = async () => {
    setAsk(null);
    // Only for the notification with altitude and speed. Recording also works without it.
    await recorder.requestPermission({ what: 'notifications' });
    await session.start({ mode, origin: from, destination: to });
  };
  const allow = async () => {
    try {
      const { result } = await recorder.requestPermission({ what: 'location' });
      if (result === 'granted') await go();
      else setAsk('refused');
    } catch (e) {
      failed('permission', e);
    }
  };
  return (
    <>
      <ModePicker value={mode} onChange={(m: Mode) => settings.set({ mode: m })} />
      <button type="button" className="dest" onClick={() => setPick('to')}>
        <Icon name="pin" /><span>{to ? placeText(to) : 'Destination (optional)'}</span>
        {to && <IconSpan label="Remove destination" onClick={() => { setTo(null); setFrom(null); }} />}
      </button>
      {to && <button type="button" className="dest" onClick={() => setPick('from')}><Icon name="target" /><span>{from ? `From ${placeText(from)}` : 'Start (optional)'}</span></button>}
      <Button kind="primary" className="start" wide disabled={busy} onClick={() => void begin()}>Start</Button>
      <Button kind="ghost" wide onClick={onDemo}>Try it with a demo journey</Button>
      {pick && <Fullscreen><PlacePicker title={pick === 'to' ? 'Where are you going?' : 'Where do you start?'} onClose={() => setPick(null)} onPick={(p) => { (pick === 'to' ? setTo : setFrom)(p); setPick(null); }} /></Fullscreen>}
      {ask && <PermissionSheet state={ask} onAllow={() => void allow()} onClose={() => setAsk(null)} />}
    </>
  );
}

function IconSpan({ label, onClick }: { label: string; onClick: () => void }) {
  return <i role="button" aria-label={label} tabIndex={0} className="icon-btn" onClick={(e) => { e.stopPropagation(); onClick(); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); onClick(); } }}><Icon name="close" size={20} /></i>;
}

function PermissionSheet({ state, onAllow, onClose }: { state: 'location' | 'refused'; onAllow: () => void; onClose: () => void }) {
  if (state === 'location') {
    return (
      <Sheet title="Allow your location" onClose={onClose}>
        <p>GPS Buddy needs your exact location to draw your journey. It is saved only on this phone. Choose &quot;Precise&quot; and &quot;While using the app&quot;.</p>
        <Button kind="primary" wide onClick={onAllow}>Continue</Button>
      </Sheet>
    );
  }
  return (
    <Sheet title="Location is switched off for this app" onClose={onClose}>
      <p>Without it no journey can be recorded. Open the settings, tap Permissions, then Location, and choose &quot;Allow only while using the app&quot; with &quot;Use precise location&quot;.</p>
      <div className="buttons"><Button onClick={onAllow}>Ask again</Button><Button kind="primary" onClick={() => void recorder.openAppSettings()}>Open settings</Button></div>
    </Sheet>
  );
}

function DemoSheet({ onClose }: { onClose: () => void }) {
  const go = (id: string) => {
    onClose();
    session.startDemo(id).catch((e: unknown) => failed('demo', e));
  };
  return (
    <Sheet title="Demo journeys" onClose={onClose}>
      <p>Simulated, but handled like a real journey. They never count in your statistics.</p>
      <div className="card">{DEMOS.map((d) => <Row key={d.id} icon={MODE_INFO[d.mode].icon} title={d.title} hint={d.subtitle} onClick={() => go(d.id)} />)}</div>
    </Sheet>
  );
}

function LiveTop() {
  const l = useStore(live, (v) => v);
  const j = l.journey;
  if (!j) return <div className="top" />;
  const title = j.destination ? `${j.origin ? `${j.origin.iata ?? j.origin.name} → ` : 'To '}${j.destination.iata ?? j.destination.name}` : MODE_INFO[j.mode].label;
  const waiting = l.status === 'recording' && !l.point && !l.demo;
  return (
    <div className="top">
      <div className="chip float">
        <i className={`dot ${l.status === 'paused' ? '' : waiting ? 'search' : l.quality}`} />
        <span>{l.status === 'paused' ? `Paused · ${title}` : title}</span>{l.demo && <em>DEMO</em>}
      </div>
      {l.demo && (
        <div className="speeds float" role="radiogroup" aria-label="Demo speed">
          {([1, 10, 60] as DemoSpeed[]).map((s) => <button key={s} type="button" role="radio" aria-checked={l.demo!.speed === s} onClick={() => session.setDemoSpeed(s)}>{s}x</button>)}
        </div>
      )}
      {waiting && <SearchHelp />}
      {l.gapText && <div className="chip float gap"><Icon name="satellite" size={20} /><span>{l.gapText}</span></div>}
    </div>
  );
}

function SearchHelp() {
  const { gps, journey } = useStore(live, (v) => v);
  if (gps && !gps.enabled) return <button type="button" className="chip float wrap gap" onClick={() => void recorder.openLocationSettings()}><Icon name="warn" size={20} /><span>Location is switched off on this phone. Tap to turn it on.</span></button>;
  const place = journey?.mode === 'plane' || journey?.mode === 'train' || journey?.mode === 'car' ? 'Hold the phone close to the window.' : 'Go where you can see the sky.';
  const waited = gps && gps.searchingMs > 60_000 ? ` Still trying for ${durationText(gps.searchingMs)}. The first time can take several minutes.` : '';
  return <div className="chip float wrap"><Icon name="satellite" size={20} /><span>Searching for satellites. {place} {gps ? `${gps.satsSeen} in view.` : ''}{waited}</span></div>;
}

function Side() {
  const camera = useCamera();
  const [menu, setMenu] = useState(false);
  const j = useStore(live, (l) => l.journey);
  const by = useSettings((s) => s.colorBy);
  const u = useSettings((s) => s.units);
  if (!j) return <div className="middle" />;
  const top = scaleMax(j.mode, by);
  const show = (v: number) => {
    const s = by === 'altitude' ? altitude(v, u) : speed(v, u);
    return `${s.value} ${s.unit}`;
  };
  return (
    <div className="middle">
      <button type="button" className="key float" aria-label={`Trail colour shows ${by}. Change.`} onClick={() => { settings.set({ colorBy: by === 'altitude' ? 'speed' : 'altitude' }); session.show(true); }}>
        <i /><span>{show(top)}</span><span>{by === 'altitude' ? 'Altitude' : 'Speed'}</span><span>0</span>
      </button>
      <div className="side">
        {camera === 'free' && <IconButton icon="target" label="Follow again" active onClick={() => mapView.setCamera('chase')} />}
        <IconButton icon={VIEWS.find((v) => v.id === camera)?.icon ?? 'view'} label="Change the view" onClick={() => setMenu(true)} />
        <IconButton icon="star" label="Mark this moment" onClick={() => void session.moment()} />
      </div>
      {menu && (
        <Sheet title="View" onClose={() => setMenu(false)}>
          <div className="card">{VIEWS.map((v) => <Row key={v.id} icon={v.icon} title={v.label} hint={v.hint} onClick={() => { mapView.setCamera(v.id); setMenu(false); }} end={camera === v.id ? <Icon name="check" /> : <span />} />)}</div>
          <p>Drag the map to look around freely. Two fingers zoom and turn.</p>
        </Sheet>
      )}
    </div>
  );
}

function useCamera(): CameraMode {
  const [mode, setMode] = useState<CameraMode>(mapView.cameraMode);
  useEffect(() => {
    mapView.onCamera = setMode;
    return () => void (mapView.onCamera = () => {});
  }, []);
  return mode;
}

function LivePanel() {
  const l = useStore(live, (v) => v);
  const u = useSettings((s) => s.units);
  const chosen = useSettings((s) => s.numbers);
  const [open, setOpen] = useState(false);
  const [stop, setStop] = useState(false);
  const paused = l.status === 'paused';
  const more = chosen.filter((n) => useful(n, l));
  const run = (f: () => Promise<void>, what: string) => void f().catch((e: unknown) => failed(what, e));
  return (
    <>
      <button type="button" className="handle" aria-expanded={open} aria-label={open ? 'Show fewer numbers' : 'Show more numbers'} onClick={() => setOpen(!open)}>
        <span className="mains">
          <Value big label="Altitude" shown={altitude(l.altitude, u)} />
          <Value big label="Speed" shown={speed(l.speed, u)} />
          <Value big label="Heading" shown={heading(l.heading)} />
        </span>
        <Icon name={open ? 'down' : 'up'} size={20} />
      </button>
      <div className="grid">{(open ? more : more.slice(0, 3)).map((n) => <Value key={n} label={NUMBER_LABELS[n]} shown={numberFor(n, l, u)} />)}</div>
      <div className="buttons">
        <Button icon={paused ? 'play' : 'pause'} onClick={() => run(paused ? () => session.resume() : () => session.pause(), 'pause')}>{paused ? 'Resume' : 'Pause'}</Button>
        <Button icon="camera" onClick={() => ui.set({ overlay: { kind: 'camera' } })}>Photo</Button>
        <Button kind="danger" icon="stop" onClick={() => setStop(true)}>Stop</Button>
      </div>
      {stop && (
        <Sheet title="Finish this journey?" onClose={() => setStop(false)}>
          <p>It will be saved in Journeys.</p>
          <div className="buttons"><Button onClick={() => setStop(false)}>Keep going</Button><Button kind="primary" onClick={() => { setStop(false); run(() => session.stop(), 'stop'); }}>Finish and save</Button></div>
        </Sheet>
      )}
    </>
  );
}

function Interrupted() {
  const j = useStore(live, (l) => l.journey);
  const [refused, setRefused] = useState(false);
  const go = async () => {
    try {
      const { result } = await recorder.requestPermission({ what: 'location' });
      setRefused(result !== 'granted');
      if (result === 'granted') await session.resume();
    } catch (e) {
      failed('resume', e);
    }
  };
  if (!j) return null;
  return (
    <Sheet title="Unfinished journey found">
      <p>Your {MODE_INFO[j.mode].label.toLowerCase()} journey{j.destination ? ` to ${j.destination.name}` : ''} was interrupted. Everything recorded so far is safe: {distanceText(j.stats.distanceM, settings.get().units).value} {distanceText(j.stats.distanceM, settings.get().units).unit}.</p>
      {refused && <p>To continue, allow the location in the settings: Permissions, then Location. <button type="button" className="link" onClick={() => void recorder.openAppSettings()}>Open settings</button></p>}
      <div className="buttons">
        <Button onClick={() => session.stop().catch((e: unknown) => failed('stop', e))}>Finish and save</Button>
        <Button kind="primary" onClick={() => void go()}>Continue</Button>
      </div>
    </Sheet>
  );
}

function Finished() {
  const j = useStore(live, (l) => l.finished)!;
  const u = useSettings((s) => s.units);
  const close = () => live.set({ finished: null });
  const far = distanceText(j.stats.distanceM, u);
  return (
    <Sheet title="Journey saved" onClose={close}>
      <div className="mains">
        <Value label="Distance" shown={far} /><Value label="Duration" shown={{ value: durationText(j.stats.durationMs), unit: '' }} /><Value label="Highest" shown={altitude(j.stats.maxAltM, u)} />
      </div>
      <p>{j.name}</p>
      <Button kind="primary" wide onClick={() => { close(); ui.set({ tab: 'journeys', overlay: { kind: 'journey', id: j.id } }); }}>Look at it</Button>
    </Sheet>
  );
}

const GLANCE_MPS = 10 / 3.6;

/** For a driver or rider: only the most important number, no controls. */
function Glance() {
  const { journey, speed: v, demo, status } = useStore(live, (l) => l);
  // In a tunnel the speed is unknown. The controls stay away until the vehicle is known to stand.
  const [fast, setFast] = useState(false);
  const next = status === 'recording' && (v === null ? fast : v > GLANCE_MPS);
  if (next !== fast) setFast(next);
  const u = useSettings((s) => s.units);
  const [passenger, setPassenger] = useState<string | null>(null);
  const j = journey;
  const moving = (j?.mode === 'car' || j?.mode === 'bike') && !demo && fast;
  if (!j || !moving || passenger === j.id) return null;
  const s = speed(v, u);
  return (
    <div className="glance">
      <small>Speed</small>
      <b>{s.value}</b>
      <span>{s.unit}</span>
      <p>Recording. Keep your eyes on the road.</p>
      <Button onClick={() => setPassenger(j.id)}>I&apos;m a passenger</Button>
    </div>
  );
}
