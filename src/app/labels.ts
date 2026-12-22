import type { Mode } from '../core/model';
import type { Shown } from '../core/units';
import { altitude, clock, distanceText, NO_VALUE, verticalRate, type UnitSystem } from '../core/units';
import { localTime } from '../core/time';
import { QUALITY_TEXT } from '../core/numbers';
import type { IconName } from '../ui/icons';
import type { Live } from './live';
import type { NumberId } from './store';

export const MODE_INFO: Record<Mode, { label: string; icon: IconName }> = {
  plane: { label: 'Plane', icon: 'plane' }, car: { label: 'Car', icon: 'car' }, train: { label: 'Train', icon: 'train' },
  ship: { label: 'Ship', icon: 'ship' }, bike: { label: 'Bike', icon: 'bike' }, walk: { label: 'Walk', icon: 'walk' },
};

export const NUMBER_LABELS: Record<NumberId, string> = {
  left: 'Distance left', arrival: 'Est. arrival', time: 'Time', climb: 'Climb', ground: 'Above ground', city: 'Nearest city', country: 'Country below', gps: 'GPS', cabin: 'Cabin feels like', travelled: 'Travelled',
};

const text = (value: string | null | undefined, unit = ''): Shown => ({ value: value ?? NO_VALUE, unit });

export function numberFor(id: NumberId, l: Live, u: UnitSystem): Shown {
  switch (id) {
    case 'left': return distanceText(l.left, u);
    case 'arrival': return text(l.arrival === null ? null : localTime(l.arrival, Intl.DateTimeFormat().resolvedOptions().timeZone));
    case 'time': return text(clock(l.elapsedMs));
    case 'climb': return verticalRate(l.climb, u);
    case 'ground': return altitude(l.aboveGround, u);
    case 'city': return text(l.city?.name);
    case 'country': return text(l.country);
    case 'gps': return text(QUALITY_TEXT[l.quality], l.point?.sats ? `${l.point.sats} sat.` : '');
    case 'cabin': return altitude(l.cabinM, u);
    case 'travelled': return distanceText(l.travelledM, u);
  }
}

/** Numbers without a meaning for this journey are left out. */
export function useful(id: NumberId, l: Live): boolean {
  if (id === 'left' || id === 'arrival') return !!l.journey?.destination;
  if (id === 'cabin') return l.journey?.mode === 'plane' && l.cabinM !== null;
  if (id === 'ground') return l.journey?.mode === 'plane';
  if (id === 'climb') return l.journey?.mode !== 'ship';
  return true;
}
