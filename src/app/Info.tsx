// Help, About and the problem report.
import { useEffect, useState } from 'react';
import app from '../../app.config.json';
import { formatVersion } from '../core/version';
import { recorder } from '../recorder';
import { Button, Group, Page, Row } from '../ui/parts';
import { appErrors, failed, toast, ui } from './store';

const close = () => ui.set({ overlay: null });

const PHONES: { brands: RegExp; name: string; steps: string[] }[] = [
  { brands: /xiaomi|redmi|poco/i, name: 'Xiaomi, Redmi, Poco', steps: ['Settings > Apps > Manage apps > GPS Buddy', 'Turn on Autostart', 'Battery saver: No restrictions', 'In the list of recent apps, hold GPS Buddy and tap the lock'] },
  { brands: /oppo/i, name: 'Oppo', steps: ['Settings > Apps > App management > GPS Buddy', 'Battery usage: allow background activity', 'Turn on Allow auto launch'] },
  { brands: /realme/i, name: 'Realme', steps: ['Settings > Apps > App management > GPS Buddy', 'Battery usage: allow background activity', 'Turn on Allow auto launch'] },
  { brands: /vivo|iqoo/i, name: 'Vivo, iQOO', steps: ['Settings > Battery > Background power consumption management', 'GPS Buddy: Don’t restrict', 'Settings > Apps > Permission management > Autostart: turn on GPS Buddy'] },
  { brands: /oneplus/i, name: 'OnePlus', steps: ['Settings > Apps > App management > GPS Buddy', 'Battery usage: allow background activity', 'In the list of recent apps, open the menu of GPS Buddy and tap Lock'] },
  { brands: /samsung/i, name: 'Samsung', steps: ['Settings > Apps > GPS Buddy > Battery', 'Choose Unrestricted', 'Settings > Battery > Background usage limits: GPS Buddy must not be in Sleeping apps'] },
];

export function Help() {
  const [maker, setMaker] = useState('');
  useEffect(() => void recorder.deviceInfo().then((d) => setMaker(d.manufacturer), () => {}), []);
  const phones = [...PHONES].sort((a, b) => Number(b.brands.test(maker)) - Number(a.brands.test(maker)));
  return (
    <Page title="Help" onBack={close}>
      <Group title="In a plane">
        <ol className="steps">
          <li>At home, download the map of your route in Saved maps.</li>
          <li>Take a window seat. In the middle of the cabin there is usually no GPS.</li>
          <li>Start before take-off if the crew allows phones then. The first position comes much faster on the ground.</li>
          <li>Keep airplane mode on. GPS only receives, it does not send.</li>
          <li>Hold the phone close to the window. The first position can take several minutes.</li>
          <li>Always follow the instructions of the crew.</li>
        </ol>
      </Group>
      <Group title="If the signal is lost">
        <p className="pad">This is normal. The app then shows an estimated position with a dashed line and says so. Estimated positions are never saved and never count.</p>
      </Group>
      <Group title="If recording stops by itself">
        <p className="pad">Some phones close apps to save power. Change this once and recording is safe.</p>
        <div className="pad"><Button icon="settings" onClick={() => void recorder.openBatterySettings().catch((e: unknown) => failed('battery settings', e))}>Open the battery settings</Button></div>
        {phones.map((p) => (
          <details key={p.name} open={p.brands.test(maker)}>
            <summary>{p.name}</summary>
            <ol className="steps">{p.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          </details>
        ))}
      </Group>
      <p>{app.appName} is for passengers and for fun. Do not use it to navigate.</p>
    </Page>
  );
}

export function About() {
  return (
    <Page title={`About ${app.appName}`} onBack={close}>
      <Group title="Privacy"><p className="pad">There is no account, no server, no advertising and no tracking. Journeys and photos stay on this phone. When you look at the map online or download a map, the map servers below see which area you load, like any website.</p></Group>
      <Group title="Satellite pictures"><p className="pad">Sentinel-2 cloudless 2016 by EOX IT Services GmbH, s2maps.eu. Contains modified Copernicus Sentinel data 2016. Licence CC BY 4.0. Changed: brightness and colour, enlarged where no detail is saved.</p></Group>
      <Group title="Roads, water, borders and names"><p className="pad">OpenFreeMap, OpenMapTiles. Data from OpenStreetMap contributors, licence ODbL. openstreetmap.org/copyright</p></Group>
      <Group title="Terrain heights">
        <p className="pad">Terrain Tiles by Mapzen on AWS. ArcticDEM: DEMs provided by the Polar Geospatial Center under NSF awards. Australia: © Commonwealth of Australia (Geoscience Australia) 2017. Austria: © offene Daten Österreichs, Digitales Geländemodell. Canada: Contains information licensed under the Open Government Licence, Canada. Europe: produced using Copernicus data and information funded by the European Union, EU-DEM layers. Global: ETOPO1 U.S. National Oceanic and Atmospheric Administration. Mexico: INEGI, Continental relief, 2016. New Zealand: © Crown copyright (c) Land Information New Zealand. Norway: © Kartverket. United Kingdom: © Environment Agency copyright and/or database right 2015. United States: 3DEP and SRTM courtesy of the U.S. Geological Survey.</p>
      </Group>
      <Group title="World map and places"><p className="pad">Natural Earth (public domain) and OurAirports (public domain).</p></Group>
      <Group title="Software"><p className="pad">MapLibre GL JS (BSD-3-Clause), Three.js, React and Capacitor (MIT), pbf (BSD-3-Clause).</p></Group>
      <p className="version">{formatVersion(__APP_VERSION__)}</p>
    </Page>
  );
}

export function Report() {
  const [text, setText] = useState('');
  useEffect(() => void recorder.problemReport({ appErrors }).then((r) => setText(r.text), (e: unknown) => failed('report', e)), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older web views: copy from the visible text field.
      document.querySelector<HTMLTextAreaElement>('.report')?.select();
      document.execCommand('copy');
    }
    toast('Copied. You can paste it into a message.');
  };
  return (
    <Page title="Problem report" onBack={close}>
      <p>It contains the app version, phone model, permissions, errors and recording events. It does not contain any place you have been to.</p>
      <Button kind="primary" wide icon="file" disabled={!text} onClick={() => void copy()}>Copy the report</Button>
      <textarea className="field report" readOnly value={text} aria-label="Report" rows={18} />
      <Row icon="help" title="Help" hint="Most recording problems come from battery settings" onClick={() => ui.set({ overlay: { kind: 'help' } })} />
    </Page>
  );
}
