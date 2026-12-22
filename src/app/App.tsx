import { useEffect, useState } from 'react';
import { CameraScreen } from '../camera/CameraScreen';
import { mapView } from '../map/map-view';
import { tileState } from '../map/protocol';
import { recorder } from '../recorder';
import { Icon, type IconName } from '../ui/icons';
import { goBack } from '../ui/parts';
import { About, Help, Report } from './Info';
import { session, live } from './live';
import { JourneyPage } from './JourneyPage';
import { Journeys } from './Journeys';
import { MapScreen } from './MapScreen';
import { Planner } from './Planner';
import { Preview } from './Preview';
import { SavedMaps } from './SavedMaps';
import { SettingsPage } from './SettingsPage';
import { noteError, settings, ui, useSettings, useStore, type Tab } from './store';
import { Welcome } from './Welcome';

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'map', label: 'Map', icon: 'map' },
  { id: 'journeys', label: 'Journeys', icon: 'journeys' },
  { id: 'maps', label: 'Saved maps', icon: 'download' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

function useDark(): boolean {
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)');
    const f = () => setDark(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return dark;
}

/** Called by MainActivity for Android's back button. False: nothing left to close, so the app goes to the background. */
function androidBack(): boolean {
  if (goBack()) return true;
  if (!settings.get().welcomed || ui.get().tab === 'map') return false;
  ui.set({ tab: 'map' });
  return true;
}
Object.assign(window, { androidBack });

let started = false;
function startOnce(): void {
  if (started) return;
  started = true;
  mapView.onError = (m) => noteError('map', m);
  window.addEventListener('error', (e) => noteError('app', e.message));
  window.addEventListener('unhandledrejection', (e) => noteError('app', e.reason));
  session.init().catch((e: unknown) => noteError('start', e));
}

export function App() {
  const { tab, overlay, toast } = useStore(ui, (v) => v);
  const welcomed = useSettings((s) => s.welcomed);
  const choice = useSettings((s) => s.theme);
  const battery = useSettings((s) => s.battery);
  const units = useSettings((s) => s.units);
  const online = useSettings((s) => s.mapOnline);
  const awake = useSettings((s) => s.keepScreenOn);
  const recording = useStore(live, (l) => l.status === 'recording');
  const dark = useDark();
  const theme = choice === 'auto' ? (dark ? 'dark' : 'light') : choice;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (!mapView.raw) mapView.start({ theme, battery });
    else mapView.setOptions({ theme, battery });
    startOnce();
  }, [theme, battery]);
  useEffect(() => {
    tileState.network = online;
    mapView.reloadTiles();
  }, [online]);
  useEffect(() => void recorder.setUnits({ units }).catch(() => {}), [units]);
  // A cabin at night is very dark, so the phone's own light is turned down too.
  useEffect(() => void recorder.setBrightness({ value: theme === 'cabin' ? 0.04 : -1 }).catch(() => {}), [theme]);

  const mapInUse = (tab === 'map' && !overlay) || overlay?.kind === 'planner' || overlay?.kind === 'preview' || overlay?.kind === 'journey';
  useEffect(() => mapView.setHidden(!mapInUse), [mapInUse]);
  const keep = awake && recording && tab === 'map';
  useEffect(() => void recorder.keepScreenOn({ on: keep }).catch(() => {}), [keep]);

  if (!welcomed) return <Welcome onDone={(demo) => { settings.set({ welcomed: true }); if (demo) void session.startDemo('del-ixl').catch((e: unknown) => noteError('demo', e)); }} />;
  return (
    <div className="app">
      <div className="stage">
        <MapScreen active={tab === 'map' && !overlay} />
        {tab === 'journeys' && <Journeys />}
        {tab === 'maps' && <SavedMaps />}
        {tab === 'settings' && <SettingsPage />}
      </div>
      <nav className="tabs" aria-label="Main">
        {TABS.map((t) => (
          <button key={t.id} type="button" aria-current={tab === t.id ? 'page' : undefined} onClick={() => ui.set({ tab: t.id })}>
            <i><Icon name={t.icon} /></i>{t.label}
          </button>
        ))}
      </nav>
      {overlay?.kind === 'journey' && <JourneyPage key={overlay.id} id={overlay.id} />}
      {overlay?.kind === 'planner' && <Planner />}
      {overlay?.kind === 'preview' && <Preview region={overlay.region} />}
      {overlay?.kind === 'camera' && <CameraScreen />}
      {overlay?.kind === 'help' && <Help />}
      {overlay?.kind === 'about' && <About />}
      {overlay?.kind === 'report' && <Report />}
      {toast && (
        <div className="toast" role="status">
          <span>{toast.text}</span>
          {toast.action && <button type="button" onClick={() => { toast.action!.run(); ui.set({ toast: null }); }}>{toast.action.label}</button>}
        </div>
      )}
    </div>
  );
}
