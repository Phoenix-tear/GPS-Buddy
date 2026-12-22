// The Recorder the app uses: the Kotlin plugin on a phone, the mock in a browser.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { MockRecorder } from './mock';
import type { Recorder } from './types';

function native(): Recorder {
  const plugin = registerPlugin<Recorder>('Recorder');
  // Tiles come through the app's own web address, answered by TileClient.kt. That is much faster than the plugin bridge.
  const getTile: Recorder['getTile'] = async ({ source, z, x, y, network }) => {
    const res = await fetch(`/tiles/${source}/${z}/${x}/${y}${network ? '' : '?net=0'}`);
    return res.ok ? res.arrayBuffer() : null;
  };
  return new Proxy(plugin, { get: (target, name) => (name === 'getTile' ? getTile : Reflect.get(target, name)) });
}

export const recorder: Recorder = Capacitor.isNativePlatform() ? native() : new MockRecorder();
if (recorder instanceof MockRecorder) Object.assign(window, { mockRecorder: recorder });
