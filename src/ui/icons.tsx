// One icon set, drawn for this app. 24 x 24, 2 px lines.
import type { ReactNode } from 'react';

const filled = (d: string) => <path d={d} fill="currentColor" stroke="none" />;
const ICONS = {
  plane: filled('M21.5 15.2v-1.9l-7.6-4.8V3.6a1.9 1.9 0 0 0-3.8 0v4.9l-7.6 4.8v1.9l7.6-2.4v4.9l-2 1.5v1.6l3.9-1 3.9 1v-1.6l-2-1.5v-4.9z'),
  car: <><path d="M4 16.5V12l2-5.2A2 2 0 0 1 7.9 5.5h8.2A2 2 0 0 1 18 6.8L20 12v4.5" /><path d="M3.5 12h17v5.5h-17z" /><path d="M6 17.5v2M18 17.5v2M6.8 14.8h1.4M15.8 14.8h1.4" /></>,
  train: <><rect x="5.5" y="3.5" width="13" height="13.5" rx="3" /><path d="M5.5 11.5h13M12 3.5v8M8.7 14.3h.01M15.3 14.3h.01M8.5 17 6 20.5M15.5 17l2.5 3.5M7.5 18.8h9" /></>,
  ship: <><path d="M3.5 13.5h17l-2.3 5H6z" /><path d="M6.5 13.5V9h11v4.5M9.5 9V5.5h5V9M3 21c1.5 0 1.5-.8 3-.8s1.5.8 3 .8 1.5-.8 3-.8 1.5.8 3 .8 1.5-.8 3-.8 1.5.8 3 .8" /></>,
  bike: <><circle cx="5.8" cy="16" r="3.7" /><circle cx="18.2" cy="16" r="3.7" /><path d="M5.8 16 9.5 8.5h6l2.7 7.5M9.5 8.5l3 7.5h-6.7M12.5 16l3-7.5M8 8.5h3M15 5.5h2.2" /></>,
  walk: <><circle cx="13" cy="4.3" r="1.8" /><path d="m13.5 8.5-3 1.5-1.5 3.5M12.5 8.5l-1 6 3 2.5 1 4.5M11.5 14.5 10 18l-2.5 3M13.5 9l1.5 3 3 1" /></>,
  map: <><path d="m3.5 6.5 5.5-2.5 6 2.5 5.5-2.5v13.5L15 20l-6-2.5L3.5 20z" /><path d="M9 4v13.5M15 6.5V20" /></>,
  journeys: <><circle cx="6" cy="18.5" r="2" /><circle cx="18" cy="5.5" r="2" /><path d="M8 18.5h7.5a3.2 3.2 0 0 0 0-6.5h-7a3.2 3.2 0 0 1 0-6.5H16" /></>,
  download: <><path d="M12 4v11M7.5 11 12 15.5 16.5 11M4.5 19.5h15" /></>,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  camera: <><path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4z" /><circle cx="12" cy="13.2" r="3.3" /></>,
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" strokeWidth="3" />,
  play: filled('M7 4.8v14.4c0 .8.9 1.3 1.6.8l11-7.2a1 1 0 0 0 0-1.6l-11-7.2c-.7-.5-1.6 0-1.6.8z'),
  stop: filled('M6.5 5h11A1.5 1.5 0 0 1 19 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 17.5v-11A1.5 1.5 0 0 1 6.5 5z'),
  star: <path d="m12 3.8 2.5 5.3 5.7.7-4.2 4 1.1 5.7-5.1-2.8-5.1 2.8 1.1-5.7-4.2-4 5.7-.7z" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  back: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  next: <path d="M9.5 5.5 16 12l-6.5 6.5" />,
  up: <path d="m5.5 14.5 6.5-6.5 6.5 6.5" />,
  down: <path d="m5.5 9.5 6.5 6.5 6.5-6.5" />,
  search: <><circle cx="10.8" cy="10.8" r="6" /><path d="m15.3 15.3 4.7 4.7" /></>,
  pin: <><path d="M12 21c4.5-4.7 6.7-8.2 6.7-11a6.7 6.7 0 0 0-13.4 0c0 2.8 2.2 6.3 6.7 11z" /><circle cx="12" cy="10" r="2.3" /></>,
  target: <><circle cx="12" cy="12" r="6.5" /><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4" /></>,
  view: <><path d="M12 3.5 19.5 7.8v8.4L12 20.5l-7.5-4.3V7.8z" /><path d="M4.8 8 12 12l7.2-4M12 12v8.3" /></>,
  trash: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.2 10.5v6M13.8 10.5v6" />,
  edit: <path d="m5 19 .8-4L16 4.8a1.8 1.8 0 0 1 2.5 0l.7.7a1.8 1.8 0 0 1 0 2.5L9 18.2zM14 7l3 3" />,
  share: <><circle cx="6" cy="12" r="2.3" /><circle cx="17.5" cy="5.5" r="2.3" /><circle cx="17.5" cy="18.5" r="2.3" /><path d="m8 10.9 7.5-4.3M8 13.1l7.5 4.3" /></>,
  file: <path d="M6 3.5h8l4.5 4.5v12.5H6zM14 3.5V8h4.5M9 12.5h6.5M9 16h6.5" />,
  help: <><circle cx="12" cy="12" r="8.5" /><path d="M9.6 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.8M12 16.7h.01" /></>,
  warn: <path d="M12 4 2.8 19.5h18.4zM12 10v4.5M12 17h.01" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  satellite: <><path d="m9.5 6.5 8 8-3 3-8-8zM12.5 9.5l3-3 3 3-3 3M4 13.5l3.5 3.5M15 4.5 19.5 9" /><path d="M4 17.5A6 6 0 0 0 9 20" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  swap: <path d="M8 4.5v15M8 19.5 4.5 16M8 19.5l3.5-3.5M16 19.5v-15M16 4.5 12.5 8M16 4.5 19.5 8" />,
  flip: <path d="M4.5 9.5A8 8 0 0 1 19 8M19.5 4v4.5H15M19.5 14.5A8 8 0 0 1 5 16M4.5 20v-4.5H9" />,
  offline: <path d="M3 9.5a13 13 0 0 1 5-3M12 5.5a13 13 0 0 1 9 4M6.5 13a8 8 0 0 1 4-2.2M15 11.5a8 8 0 0 1 2.5 1.5M12 17.5h.01M4 4l16 16" />,
  moon: <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" />,
  more: <path d="M5.5 12h.01M12 12h.01M18.5 12h.01" strokeWidth="3" />,
} satisfies Record<string, ReactNode>;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}
