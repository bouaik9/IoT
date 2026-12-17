import { useEffect, useRef, useState } from "react";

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
  global: { total: number; libres: number; occupees: number; horsLigne: number; complet: boolean };
  barrier: { etat: "OUVERTE" | "FERMEE"; source: string } | null;
  devices: { pc1: string; pc2: string };
};

export type Ack = { ok: boolean; error?: string };

// SP-18 — Connects to the Fog server with a WebSocket and returns the latest state.
// No polling: the server sends the state when we connect, then again on every change.
// SP-26/29 — sendCommand("OUVRIR") sends a barrier command and waits for the server's ack.
export function useParkingSocket() {
  const [state, setState] = useState<ParkingState | null>(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const waiting = useRef(new Map<string, (ack: Ack) => void>());   // reqId → who waits for the ack

  useEffect(() => {
    let retryTimer: ReturnType<typeof setTimeout>;
    let screenClosed = false;
    const pending = waiting.current;

    function connect() {
      const ws = new WebSocket(FOG_WS_URL);
      wsRef.current = ws;

      ws.onopen = () => setConnected(true);

      // {"type":"state","data":{...}}  or  {"type":"ack","reqId":"a1b2","ok":true}
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === "state") setState(msg.data);
        if (msg.type === "ack") {
          pending.get(msg.reqId)?.({ ok: msg.ok, error: msg.error });
          pending.delete(msg.reqId);
        }
      };

      // Connection failed or lost: forget the old data and try again in 2 s (auto-reconnect).
      ws.onclose = () => {
        setConnected(false);
        setState(null);
        pending.forEach((resolve) => resolve({ ok: false, error: "connexion perdue" }));
        pending.clear();
        if (!screenClosed) retryTimer = setTimeout(connect, 2000);
      };
    }

    connect();

    // When the screen is closed: stop everything.
    return () => {
      screenClosed = true;
      clearTimeout(retryTimer);
      wsRef.current?.close();
    };
  }, []);

  function sendCommand(action: "OUVRIR" | "FERMER"): Promise<Ack> {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.resolve({ ok: false, error: "non connecté" });

    const reqId = Math.random().toString(36).slice(2, 8);
    return new Promise((resolve) => {
      waiting.current.set(reqId, resolve);
      ws.send(JSON.stringify({ type: "command", target: "barrier", action, reqId }));
    });
  }

  return { state, connected, sendCommand };   // state = null while not connected
}
