// Small state container for the screens, and the settings that are kept on the phone.
import { useSyncExternalStore } from 'react';
import type { ColorBy } from '../core/colors';
import type { Mode } from '../core/model';
import type { UnitSystem } from '../core/units';
import type { Region } from '../recorder/types';

export class Store<T extends object> {
  private readonly subs = new Set<() => void>();
  constructor(private value: T) {}
  get = (): T => this.value;
  set(change: Partial<T>): void {
    this.value = { ...this.value, ...change };
    this.subs.forEach((f) => f());
  }
  subscribe = (f: () => void): (() => void) => {
    this.subs.add(f);
    return () => this.subs.delete(f);
  };
}
export function useStore<T extends object, R>(store: Store<T>, pick: (v: T) => R): R {
  return useSyncExternalStore(store.subscribe, () => pick(store.get()));
}

export const NUMBERS = ['left', 'arrival', 'time', 'climb', 'ground', 'city', 'country', 'gps', 'cabin', 'travelled'] as const;
export type NumberId = (typeof NUMBERS)[number];
export const STAMP_FIELDS = ['altitude', 'speed', 'place', 'coordinates', 'heading', 'date', 'route', 'journey'] as const;
export type StampField = (typeof STAMP_FIELDS)[number];
export type StampStyle = 'minimal' | 'cockpit' | 'boarding';

export interface Settings {
  welcomed: boolean;
  theme: 'auto' | 'dark' | 'light' | 'cabin';
  units: UnitSystem;
  numbers: NumberId[];
  colorBy: ColorBy;
  battery: boolean;
  keepScreenOn: boolean;
  /** The map view may load tiles from the internet. */
  mapOnline: boolean;
  mode: Mode;
  stampStyle: StampStyle;
  stampFields: StampField[];
  hideEnds: boolean;
  /** Number of saved journeys at the last backup or reminder. */
  backupAt: number;
}
const DEFAULTS: Settings = {
  welcomed: false, theme: 'auto', units: 'metric', numbers: ['left', 'arrival', 'time', 'climb', 'ground', 'city', 'country', 'gps'], colorBy: 'altitude', battery: false, keepScreenOn: true,
  mapOnline: true, mode: 'plane', stampStyle: 'cockpit', stampFields: ['altitude', 'speed', 'place', 'date', 'route'], hideEnds: true, backupAt: 0,
};
const KEY = 'gps-buddy-settings';

function load(): Settings {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>) };
  } catch {
    return DEFAULTS;
  }
}
export const settings = new Store<Settings>(load());
/** From a backup: only keys this version knows, with the same kind of value. */
export function restoreSettings(text: string): void {
  const o = JSON.parse(text) as Record<string, unknown>;
  const same = Object.entries(DEFAULTS).filter(([k, v]) => k in o && typeof o[k] === typeof v && Array.isArray(o[k]) === Array.isArray(v));
  settings.set({ ...Object.fromEntries(same.map(([k]) => [k, o[k]])), welcomed: true });
}
settings.subscribe(() => localStorage.setItem(KEY, JSON.stringify(settings.get())));
export const useSettings = <R,>(pick: (s: Settings) => R): R => useStore(settings, pick);

export type Tab = 'map' | 'journeys' | 'maps' | 'settings';
export type Overlay = null | { kind: 'journey'; id: string } | { kind: 'planner' } | { kind: 'preview'; region: Region } | { kind: 'camera' } | { kind: 'help' } | { kind: 'about' } | { kind: 'report' };
export interface Ui {
  tab: Tab;
  overlay: Overlay;
  /** Counts up when a journey was changed, so lists load again. */
  changed: number;
  toast: { text: string; action?: { label: string; run: () => void } } | null;
}
export const ui = new Store<Ui>({ tab: 'map', overlay: null, changed: 0, toast: null });
let toastTimer = 0;
export function toast(text: string, action?: { label: string; run: () => void }): void {
  window.clearTimeout(toastTimer);
  ui.set({ toast: { text, ...(action && { action }) } });
  toastTimer = window.setTimeout(() => ui.set({ toast: null }), action ? 8000 : 4500);
}

/** The last problems of the web part, for Settings > Problem report. Never put positions in here. */
export const appErrors: string[] = [];
export function noteError(where: string, e: unknown): void {
  const text = `${new Date().toISOString().slice(0, 19)}Z ${where}: ${e instanceof Error ? e.message : String(e)}`.replace(/-?\d{1,3}\.\d{3,}/g, '#').replace(/[/\\][^\s'"),]+/g, '/#');
  appErrors.push(text);
  if (appErrors.length > 40) appErrors.shift();
}
export function failed(where: string, e: unknown): void {
  noteError(where, e);
  toast(e instanceof Error ? e.message : 'Something went wrong.');
}
