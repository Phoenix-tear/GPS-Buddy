import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MAX_TILES, planRoute, type Measured } from '../core/plan';
import type { Detail } from '../core/tiles';
import { bytes, distanceText } from '../core/units';
import { loadWorld } from '../data/world';
import { mapView, placeText } from '../map/map-view';
import { recorder } from '../recorder';
import type { Place } from '../recorder/types';
import { Icon } from '../ui/icons';
import { Button, Fullscreen, IconButton, Segmented, Switch, useBack } from '../ui/parts';
import { ModePicker } from './ModePicker';
import { PlacePicker } from './PlacePicker';
import { failed, settings, toast, ui, useSettings } from './store';

/** Choose a route and see how large its map is. */
export function Planner() {
  const u = useSettings((s) => s.units);
  const [mode, setMode] = useState(settings.get().mode);
  const [stops, setStops] = useState<(Place | null)[]>([null, null]);
  const [detail, setDetail] = useState<Detail>('normal');
  const [wifiOnly, setWifiOnly] = useState(true);
  const [picking, setPicking] = useState<number | null>(null);
  const [tapping, setTapping] = useState<number | null>(null);
  const [free, setFree] = useState<number | null>(null);
  const [measured, setMeasured] = useState<Measured>({});
  const [busy, setBusy] = useState(false);
  const slot = useRef<HTMLDivElement>(null);
  const close = () => ui.set({ overlay: null });
  useBack(tapping === null && picking === null ? close : undefined);
  useBack(tapping !== null ? () => setTapping(null) : undefined);

  const known = useMemo(() => stops.filter((s): s is Place => s !== null), [stops]);
  const complete = known.length === stops.length;
  const plan = useMemo(() => (complete ? planRoute(mode, detail, known, measured) : null), [complete, mode, detail, known, measured]);
  const tooLarge = !!plan && plan.tiles > MAX_TILES;

  useLayoutEffect(() => {
    mapView.attach(slot.current!);
    mapView.setTrack([], 'plane', 'altitude');
    mapView.follow(null);
    mapView.setInsets(0, 0);
    mapView.setCamera('free');
    recorder.estimateRegion({ parts: [] }).then((e) => {
      setFree(e.freeBytes);
      setMeasured(e.measured);
    }, (e: unknown) => failed('free storage', e));
    return () => {
      mapView.setArea([]);
      mapView.setRoute(null);
      mapView.setPlaces([]);
    };
  }, []);
  useEffect(() => {
    mapView.setPlaces(known);
    mapView.setRoute(plan?.line ?? null);
    mapView.setArea(plan && !tooLarge ? plan.area : []);
    if (plan) mapView.fit(plan.line, 9);
    else if (known.length > 0) mapView.fit(known, 6);
  }, [known, plan, tooLarge]);

  const set = (i: number, p: Place | null) => setStops((s) => s.map((x, k) => (k === i ? p : x)));
  useEffect(() => {
    if (tapping === null) return;
    mapView.onTap = (at) => {
      void loadWorld().then((w) => w.nearestCity(at), () => null).then((c) => {
        setStops((s) => s.map((x, k) => (k === tapping ? { ...at, name: c && c.distanceM < 80_000 ? (c.distanceM < 8000 ? c.name : `Near ${c.name}`) : `${at.lat.toFixed(1)}°, ${at.lon.toFixed(1)}°` } : x)));
        setTapping(null);
      });
    };
    return () => void (mapView.onTap = null);
  }, [tapping]);

  const start = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      const { region } = await recorder.createRegion({ name: `${known[0]!.name} to ${known.at(-1)!.name}`, mode, detail, line: plan.line, stops: known, parts: plan.parts, bytesEstimated: Math.round(plan.bytes) });
      await recorder.downloadRegion({ id: region.id, wifiOnly });
      ui.set({ tab: 'maps', overlay: null });
      toast('Download started. It continues in the background.');
    } catch (e) {
      failed('download', e);
      setBusy(false);
    }
  };
  const label = (i: number) => (i === 0 ? 'Start' : i === stops.length - 1 ? 'Destination' : 'Stop on the way');
  const land = mode !== 'plane' && mode !== 'ship';
  return (
    <main className="page over planner" aria-label="Download a route">
      <div className="planner-map"><div className="map-slot" ref={slot} />
        <IconButton icon="back" label="Back" className="float planner-back" onClick={() => (tapping === null ? close() : setTapping(null))} />
        {tapping !== null && <div className="chip float planner-hint"><Icon name="pin" size={20} /><span>Tap the map: {label(tapping).toLowerCase()}</span></div>}
      </div>
      {tapping === null && (
        <div className="planner-form">
          <h1>Map for a route</h1>
          <ModePicker value={mode} onChange={setMode} />
          <div className="stops">
            {stops.map((s, i) => (
              <div key={i} className="stop-row">
                <button type="button" className="dest" onClick={() => setPicking(i)}><Icon name={i === 0 ? 'target' : 'pin'} /><span>{s ? placeText(s) : label(i)}</span></button>
                {i > 0 && i < stops.length - 1 && <IconButton icon="close" label="Remove stop" onClick={() => setStops(stops.filter((_, k) => k !== i))} />}
              </div>
            ))}
            {complete && stops.length < 12 && <Button kind="ghost" icon="plus" onClick={() => { setStops([...stops.slice(0, -1), null, stops.at(-1)!]); setPicking(stops.length - 1); }}>Add a stop</Button>}
          </div>
          {land && <p>Between the points a straight line is used. Add stops along your real road or track to make the map more accurate.</p>}
          <Segmented label="Detail" value={detail} onChange={setDetail} options={[{ value: 'light', label: 'Light' }, { value: 'normal', label: 'Normal' }, { value: 'detailed', label: 'Detailed' }]} />
          <div className="card"><Switch label="Only on Wi-Fi" hint="Saves your mobile data" checked={wifiOnly} onChange={setWifiOnly} /></div>
          {plan && !tooLarge && (
            <div className="card pad">
              <div className="mains">
                <div className="value"><small>Size, about</small><div><b>{bytes(plan.bytes)}</b></div></div>
                <div className="value"><small>Free on phone</small><div><b>{free === null ? '–' : bytes(free)}</b></div></div>
                <div className="value"><small>Route</small><div><b>{distanceText(plan.distanceM, u).value}</b><span>{distanceText(plan.distanceM, u).unit}</span></div></div>
              </div>
              {plan.parts.length > 1 && <p>This is a large area. OpenFreeMap allows only a limited size at once, so there will be {plan.parts.length} downloads. You start each one with a tap.</p>}
            </div>
          )}
          {tooLarge && <p className="bad">This area is too large. Choose Light, or make two shorter routes.</p>}
          {plan && free !== null && plan.bytes * 1.1 > free && <p className="bad">There is not enough free space on this phone.</p>}
          <Button kind="primary" wide icon="download" disabled={!plan || tooLarge || busy || (free !== null && plan.bytes * 1.1 > free)} onClick={() => void start()}>Download</Button>
        </div>
      )}
      {picking !== null && (
        <Fullscreen><PlacePicker title={label(picking)} onClose={() => { if (stops[picking] === null && picking > 0 && picking < stops.length - 1) setStops(stops.filter((_, k) => k !== picking)); setPicking(null); }}
          onPick={(p) => { set(picking, p); setPicking(null); }} onMap={() => { setTapping(picking); setPicking(null); }} /></Fullscreen>
      )}
    </main>
  );
}
