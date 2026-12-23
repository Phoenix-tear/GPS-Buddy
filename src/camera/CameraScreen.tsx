import { useCallback, useEffect, useRef, useState } from 'react';
import { stampData, usefulPoint, type StampInput } from '../core/stamp';
import { recorder } from '../recorder';
import { Button, IconButton, Segmented, Sheet, Switch, useBack } from '../ui/parts';
import { session } from '../app/live';
import { failed, noteError, settings, STAMP_FIELDS, toast, ui, useSettings, type StampField, type StampStyle } from '../app/store';
import { drawStamp } from './draw';

const FIELD_LABELS: Record<StampField, string> = { altitude: 'Altitude', speed: 'Speed', place: 'Place or country below', coordinates: 'Coordinates', heading: 'Heading', date: 'Date and local time', route: 'From and to', journey: 'Journey name' };
const close = () => ui.set({ overlay: null });
type Trouble = null | 'denied' | 'broken';

/** Full photo resolution where the web view allows it, otherwise the best video picture. */
async function takePicture(video: HTMLVideoElement, track: MediaStreamTrack): Promise<ImageBitmap> {
  if ('ImageCapture' in window) {
    try {
      const blob = await Promise.race([new ImageCapture(track).takePhoto(), new Promise<never>((_, no) => setTimeout(() => no(new Error('too slow')), 6000))]);
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch (e) {
      noteError('full resolution photo', e);
    }
  }
  return createImageBitmap(video);
}
const base64 = (c: HTMLCanvasElement) => new Promise<string>((ok, no) => c.toBlob((b) => {
  if (!b) return no(new Error('The photo is too large for this phone.'));
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1]!);
  r.onerror = () => no(r.error ?? new Error('The photo could not be read.'));
  r.readAsDataURL(b);
}, 'image/jpeg', 0.93));

export async function saveStamped(img: ImageBitmap, input: StampInput & { journeyId: string | null }): Promise<string> {
  const { stampStyle, stampFields, units } = settings.get();
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  img.close();
  const clean = await base64(c);
  drawStamp(ctx, c.width, c.height, stampStyle, stampData(input, stampFields, units));
  const stamped = await base64(c);
  const p = usefulPoint(input);
  const { photo } = await recorder.savePhoto({ journeyId: input.journeyId, isDemo: !!input.demo, t: input.t, clean, stamped, point: p && { lat: p.lat, lon: p.lon, altMsl: p.altMsl, speed: p.speed, heading: p.heading, t: p.t } });
  return photo.src;
}

export function CameraScreen() {
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [back, setBack] = useState(true);
  const [trouble, setTrouble] = useState<Trouble>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const style = useSettings((s) => s.stampStyle);
  const fields = useSettings((s) => s.stampFields);
  const units = useSettings((s) => s.units);
  useBack(close);

  const open = useCallback(async (isOn: () => boolean) => {
    setReady(false);
    try {
      const { result } = await recorder.requestPermission({ what: 'camera' });
      if (result !== 'granted') return setTrouble('denied');
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: back ? 'environment' : 'user', width: { ideal: 4096 }, height: { ideal: 3072 } } });
      if (!isOn()) return s.getTracks().forEach((t) => t.stop());
      stream.current = s;
      setTrouble(null);
      video.current!.srcObject = s;
      await video.current!.play();
      setReady(true);
    } catch (e) {
      if (!isOn()) return;
      noteError('camera', e);
      setTrouble('broken');
    }
  }, [back]);
  useEffect(() => {
    let on = true;
    const stop = () => {
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
    void Promise.resolve().then(() => open(() => on));
    const seen = () => {
      stop();
      if (!document.hidden) void open(() => on);
    };
    document.addEventListener('visibilitychange', seen);
    return () => {
      on = false;
      document.removeEventListener('visibilitychange', seen);
      stop();
    };
  }, [open]);

  // The stamp over the live picture, drawn by the same code as on the photo.
  useEffect(() => {
    if (!ready) return;
    const paint = () => {
      const c = overlay.current;
      const v = video.current;
      if (!c || !v?.videoWidth) return;
      const box = v.parentElement!.getBoundingClientRect();
      const scale = Math.min(box.width / v.videoWidth, box.height / v.videoHeight);
      const [w, h] = [Math.round(v.videoWidth * scale), Math.round(v.videoHeight * scale)];
      const ratio = Math.min(2, devicePixelRatio);
      c.width = w * ratio;
      c.height = h * ratio;
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      drawStamp(c.getContext('2d')!, c.width, c.height, style, stampData(session.photoFacts(), fields, units));
    };
    paint();
    const timer = window.setInterval(paint, 1000);
    window.addEventListener('resize', paint);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', paint);
    };
  }, [ready, style, fields, units]);

  const shoot = async () => {
    const track = stream.current?.getVideoTracks()[0];
    if (!track || !video.current) return;
    setBusy(true);
    try {
      const facts = session.photoFacts();
      setLast(await saveStamped(await takePicture(video.current, track), facts));
      toast('Two photos saved in the album GPS Buddy.');
    } catch (e) {
      failed('photo', e);
    } finally {
      setBusy(false);
    }
  };
  const phoneCamera = async () => {
    setBusy(true);
    try {
      const { jpeg } = await recorder.systemCamera();
      if (!jpeg) return;
      const blob = await (await fetch(`data:image/jpeg;base64,${jpeg}`)).blob();
      setLast(await saveStamped(await createImageBitmap(blob, { imageOrientation: 'from-image' }), session.photoFacts()));
      toast('Two photos saved in the album GPS Buddy.');
    } catch (e) {
      failed('phone camera', e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="camera" aria-label="Camera">
      <div className="camera-top"><IconButton icon="close" label="Close the camera" onClick={close} /><IconButton icon="settings" label="What the stamp shows" onClick={() => setOptions(true)} /></div>
      <div className="camera-view">
        <video poster="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" ref={video} playsInline muted className={back ? '' : 'mirror'} />
        {!trouble && <canvas ref={overlay} aria-label="Stamp preview" />}
        {trouble && (
          <div className="camera-trouble">
            <h2>{trouble === 'denied' ? 'The camera is not allowed' : 'The camera does not open'}</h2>
            <p>{trouble === 'denied' ? 'Open the settings, tap Permissions and allow the camera. Android 8 and 9 also need Storage, for saving into the gallery.' : 'Another app may be using it. You can use the phone’s own camera app. The stamp is added afterwards.'}</p>
            {trouble === 'denied' ? <Button kind="primary" onClick={() => void recorder.openAppSettings()}>Open settings</Button> : <Button kind="primary" icon="camera" disabled={busy} onClick={() => void phoneCamera()}>Use the phone&apos;s camera</Button>}
          </div>
        )}
      </div>
      <div className="camera-end">
        <Segmented<StampStyle> label="Stamp style" value={style} onChange={(stampStyle) => settings.set({ stampStyle })} options={[{ value: 'minimal', label: 'Minimal' }, { value: 'cockpit', label: 'Cockpit' }, { value: 'boarding', label: 'Boarding pass' }]} />
        <div className="shutter-row">
          <span className="last">{last && <img src={last} alt="Last photo" />}</span>
          <button type="button" className="shutter" aria-label="Take a photo" disabled={!ready || busy} onClick={() => void shoot()} />
          <IconButton icon="flip" label="Switch camera" onClick={() => setBack(!back)} />
        </div>
      </div>
      {options && (
        <Sheet title="Stamp" onClose={() => setOptions(false)}>
          <div className="card">{STAMP_FIELDS.map((f) => <Switch key={f} label={FIELD_LABELS[f]} checked={fields.includes(f)} onChange={(on) => settings.set({ stampFields: STAMP_FIELDS.filter((x) => (x === f ? on : fields.includes(x))) })} />)}</div>
          <p>What is not known is left out. A photo without stamp is saved as well.</p>
        </Sheet>
      )}
    </main>
  );
}
