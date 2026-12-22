import app from '../../app.config.json';
import { formatVersion } from '../core/version';
import { recorder } from '../recorder';
import { Group, Page, Row, Segmented, Switch } from '../ui/parts';
import { backup } from './Journeys';
import { NUMBER_LABELS } from './labels';
import { failed, NUMBERS, restoreSettings, settings, toast, ui, useSettings } from './store';

async function restore(): Promise<void> {
  try {
    const r = await recorder.importBackup();
    if ('cancelled' in r) return;
    if (r.settings) restoreSettings(r.settings);
    ui.set({ changed: ui.get().changed + 1 });
    toast(`${r.journeys} journeys and ${r.photos} photos restored.${r.skipped > 0 ? ` ${r.skipped} were already here.` : ''}${r.photosFailed > 0 ? ` ${r.photosFailed} photos could not be saved. Check storage and permissions, then restore again.` : ''}`);
  } catch (e) {
    failed('restore', e);
  }
}

export function SettingsPage() {
  const s = useSettings((v) => v);
  return (
    <Page title="Settings">
      <Group title="Look">
        <div className="pad">
          <Segmented label="Theme" value={s.theme} onChange={(theme) => settings.set({ theme })} options={[{ value: 'auto', label: 'Auto' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'cabin', label: 'Cabin' }]} />
          {s.theme === 'cabin' && <small>Very dim and warm, for night flights. The screen brightness goes down too.</small>}
        </div>
      </Group>
      <Group title="Units">
        <div className="pad">
          <Segmented label="Units" value={s.units} onChange={(units) => settings.set({ units })} options={[{ value: 'metric', label: 'Metric' }, { value: 'imperial', label: 'Imperial' }, { value: 'aviation', label: 'Aviation' }]} />
          <small>{{ metric: 'Metres, km/h, kilometres', imperial: 'Feet, mph, miles', aviation: 'Feet, knots, nautical miles' }[s.units]}</small>
        </div>
      </Group>
      <Group title="Screen while recording">
        <Switch label="Keep the screen on" hint="Only while you look at the map" checked={s.keepScreenOn} onChange={(keepScreenOn) => settings.set({ keepScreenOn })} />
        <Switch label="Battery saver" hint="Fewer pictures per second and less detail. Recording stays the same." checked={s.battery} onChange={(battery) => settings.set({ battery })} />
      </Group>
      <Group title="Numbers on the map screen">
        {NUMBERS.map((n) => <Switch key={n} label={NUMBER_LABELS[n]} checked={s.numbers.includes(n)} onChange={(on) => settings.set({ numbers: NUMBERS.filter((x) => (x === n ? on : s.numbers.includes(x))) })} />)}
      </Group>
      <Group title="Map">
        <Switch label="Load the map from the internet" hint="Off: only saved maps and the world map, no mobile data is used" checked={s.mapOnline} onChange={(mapOnline) => settings.set({ mapOnline })} />
      </Group>
      <Group title="Recording in the background">
        <Row icon="warn" title="Stop battery restrictions" hint="Some phones close apps to save power" onClick={() => void recorder.openBatterySettings().catch((e: unknown) => failed('battery settings', e))} />
        <Row icon="settings" title="Permissions of this app" onClick={() => void recorder.openAppSettings().catch((e: unknown) => failed('app settings', e))} />
      </Group>
      <Group title="Your data">
        <Row icon="share" title="Back up everything" hint="Journeys, photos and settings in one file. Saved maps can be downloaded again." onClick={() => void backup()} />
        <Row icon="download" title="Restore a backup" hint="Journeys that are already here stay as they are" onClick={() => void restore()} />
      </Group>
      <Group title="Help">
        <Row icon="help" title="How to use it in a plane" hint="And what to do on Xiaomi, Oppo, Vivo, Realme, OnePlus and Samsung" onClick={() => ui.set({ overlay: { kind: 'help' } })} />
        <Row icon="file" title="Problem report" hint="Text you can copy when something does not work" onClick={() => ui.set({ overlay: { kind: 'report' } })} />
        <Row icon="map" title={`About ${app.appName}`} hint="Map credits and privacy" onClick={() => ui.set({ overlay: { kind: 'about' } })} />
      </Group>
      <p className="version" data-testid="version">{formatVersion(__APP_VERSION__)}</p>
    </Page>
  );
}
