import AsyncStorage from "@react-native-async-storage/async-storage";

// Local trace of the phone (Challenge II, spec §18.3): the last 50 events
// (connections, outages, commands, errors), kept in AsyncStorage so they survive
// a restart of the app. Shown on the /journal screen.

export type LocalEvent = {
  ts: string;                                             // ISO time
  categorie: "CONNEXION" | "COUPURE" | "TENTATIVE" | "ERREUR";
  message: string;
};

const KEY = "smart-parking-local-log";
const MAX = 50;
let events: LocalEvent[] = [];
let loaded = false;
const listeners = new Set<(events: LocalEvent[]) => void>();

async function load() {
  if (loaded) return;
  loaded = true;
  try {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved) events = [...events, ...JSON.parse(saved)].slice(0, MAX);
  } catch {
    // storage not available: keep the trace in memory only
  }
}

export async function addLocalEvent(categorie: LocalEvent["categorie"], message: string) {
  await load();
  events = [{ ts: new Date().toISOString(), categorie, message }, ...events].slice(0, MAX);   // newest first
  console.log(`[local] ${categorie} ${message}`);
  listeners.forEach((fn) => fn(events));
  AsyncStorage.setItem(KEY, JSON.stringify(events)).catch(() => {});
}

export async function clearLocalEvents() {
  events = [];
  listeners.forEach((fn) => fn(events));
  await AsyncStorage.removeItem(KEY).catch(() => {});
}

// Subscribe to the trace; returns the unsubscribe function.
export function watchLocalEvents(fn: (events: LocalEvent[]) => void) {
  listeners.add(fn);
  load().then(() => fn(events));
  return () => {
    listeners.delete(fn);
  };
}
