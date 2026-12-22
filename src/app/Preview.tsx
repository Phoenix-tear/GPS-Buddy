import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { angleDiff, lineLength, normalizeHeading, pointAlong } from '../core/geo';
import type { Mode } from '../core/model';
import { mapView } from '../map/map-view';
import { tileState } from '../map/protocol';
import type { Region } from '../recorder/types';
import { Icon } from '../ui/icons';
import { Button, IconButton, useBack } from '../ui/parts';
import { settings, ui } from './store';

const HEIGHT: Record<Mode, number> = { plane: 10_500, car: 0, train: 0, ship: 0, bike: 0, walk: 0 };
const SECONDS = 60;

/** Moves along a saved route with the internet switched off inside the app, so the user can see that it works. */
export function Preview({ region }: { region: Region }) {
  const slot = useRef<HTMLDivElement>(null);
  const [share, setShare] = useState(0);
  const [round, setRound] = useState(0);
  const close = () => ui.set({ overlay: null });
  useBack(close);

  useLayoutEffect(() => {
    tileState.network = false;
    mapView.reloadTiles();
    mapView.attach(slot.current!);
    mapView.setInsets(60, 120);
    mapView.setTrack([], region.mode, 'altitude');
    mapView.setVehicle(region.mode);
    mapView.setRoute(region.line);
    mapView.setPlaces(region.stops);
    mapView.setCamera('chase');
    return () => {
      tileState.network = settings.get().mapOnline;
      mapView.follow(null);
      mapView.setRoute(null);
      mapView.setPlaces([]);
      mapView.reloadTiles();
    };
  }, [region]);

  useEffect(() => {
    const total = lineLength(region.line);
    let start = 0;
    let shown = -1;
    mapView.follow((now) => {
      start ||= now;
      const t = Math.min(1, (now - start) / 1000 / SECONDS);
      const p = pointAlong(region.line, total * t)!;
      const ahead = pointAlong(region.line, Math.min(total, total * t + total / 200))!;
      const percent = Math.floor(t * 100);
      if (percent !== shown) setShare((shown = percent));
      const climb = Math.min(1, t * 12, (1 - t) * 12);
      return { lat: p.lat, lon: p.lon, altM: HEIGHT[region.mode] * climb, heading: normalizeHeading(p.heading), pitchDeg: 0, rollDeg: Math.max(-15, Math.min(15, angleDiff(p.heading, ahead.heading))) };
    });
  }, [region, round]);

  return (
    <main className="page over" aria-label="Preview without internet">
      <div className="map-slot" ref={slot} />
      <div className="hud">
        <div className="top"><div className="buttons"><IconButton icon="back" label="Back" className="float" onClick={close} /><div className="chip float"><Icon name="offline" size={20} /><span>Internet is off inside the app</span></div></div></div>
        <div className="middle" />
        <div className="panel"><progress value={share} max={100} aria-label="Way through the route" />
          <p>{region.name}. This is what you will see in airplane mode.</p>
          {share >= 100 && <Button icon="play" onClick={() => setRound(round + 1)}>Again</Button>}</div>
      </div>
    </main>
  );
}
