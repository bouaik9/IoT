// Consolidated state of the car park (spec §7.2).
//
// The MQTT bridge calls updatePlace / updateBarrier / updateDevice for every message.
// getState() returns the full state, ready to be sent to the phone (SP-17).
// onChange(fn) calls fn(state) every time something changes.
// The update functions return true when the state really changed (used for the SQLite log).

const state = {
  places: { P01: null, P02: null },          // null = nothing received yet
  barrier: null,                             // { etat, source, updatedAt }
  devices: { pc1: "unknown", pc2: "unknown" },
};

const listeners = [];

export function onChange(fn) {
  listeners.push(fn);
}

// parking/spaces/P01/state  →  {"place":"P01","etat":"OCCUPEE","distance":23.4,"seuil":50}
export function updatePlace(id, msg) {
  const old = state.places[id];
  if (!(id in state.places)) return false;                                      // unknown space
  if (old && old.etat === msg.etat && old.distance === msg.distance) return false;   // same message twice (QoS 1)
  state.places[id] = { etat: msg.etat, distance: msg.distance, updatedAt: new Date().toISOString() };
  notify();
  return !old || old.etat !== msg.etat;                                         // log state changes only
}

// parking/barrier/state  →  {"etat":"OUVERTE","source":"mobile"}
export function updateBarrier(msg) {
  if (state.barrier && state.barrier.etat === msg.etat && state.barrier.source === msg.source) return false;
  state.barrier = { etat: msg.etat, source: msg.source, updatedAt: new Date().toISOString() };
  notify();
  return true;
}

// parking/devices/pc1/status  →  online | offline (offline is published by the broker = Last Will)
export function updateDevice(name, status) {
  if (!(name in state.devices) || state.devices[name] === status) return false;
  state.devices[name] = status;
  notify();
  return true;
}

export function getState() {
  // The spaces are measured by PC 1: if PC 1 is offline, their last value cannot be trusted.
  const pc1Online = state.devices.pc1 !== "offline";

  const places = Object.entries(state.places).map(([id, p]) => ({
    id,
    etat: p ? p.etat : null,
    distance: p ? p.distance : null,
    online: pc1Online && p !== null,         // false ⇒ the app shows "Hors ligne"
    updatedAt: p ? p.updatedAt : null,
  }));

  const libres = places.filter(p => p.online && p.etat === "LIBRE").length;
  const occupees = places.filter(p => p.online && p.etat === "OCCUPEE").length;
  const horsLigne = places.length - libres - occupees;

  return {
    places,
    global: {
      total: places.length,
      libres,
      occupees,
      horsLigne,
      complet: libres === 0 && horsLigne === 0,
    },
    barrier: state.barrier,
    devices: state.devices,
    serverTime: new Date().toISOString(),
  };
}

function notify() {
  const s = getState();
  listeners.forEach(fn => fn(s));
}
