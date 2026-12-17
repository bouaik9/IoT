import { useEffect, useState } from "react";

import { FOG_WS_URL } from "../config";

// What the Fog server sends (spec §7.2)
export type Place = {
  id: string;
  etat: "LIBRE" | "OCCUPEE" | null;
  distance: number | null;
  online: boolean;            // false ⇒ show "Hors ligne"
};

export type ParkingState = {
  places: Place[];
  global: { total: number; libres: number; occupees: number; complet: boolean };
  barrier: { etat: "OUVERTE" | "FERMEE"; source: string } | null;
};

// SP-18 — Connects to the Fog server with a WebSocket and returns the latest state.
// No polling: the server sends the state when we connect, then again on every change.
export function useParkingSocket() {
  const [state, setState] = useState<ParkingState | null>(null);

  useEffect(() => {
    let ws: WebSocket;
    let retryTimer: ReturnType<typeof setTimeout>;
    let screenClosed = false;

    function connect() {
      ws = new WebSocket(FOG_WS_URL);

      // A message from the server: {"type":"state","data":{...}}
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === "state") setState(msg.data);
      };

      // Connection failed or lost: forget the old data and try again in 2 s (auto-reconnect).
      ws.onclose = () => {
        setState(null);
        if (!screenClosed) retryTimer = setTimeout(connect, 2000);
      };
    }

    connect();

    // When the screen is closed: stop everything.
    return () => {
      screenClosed = true;
      clearTimeout(retryTimer);
      ws.close();
    };
  }, []);

  return state;   // null while not connected
}
