import { useEffect, useRef, useState } from "react";

import { FOG_WS_URL } from "../config";
import { addLocalEvent } from "../lib/localLog";
import type { Ack, ConnectionStatus } from "../lib/messages";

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

// One line of the global audit log (spec §17.1) — admin only
export type AuditEntry = {
  id: number;
  ts: string;
  categorie: "CONNEXION" | "COUPURE" | "TENTATIVE" | "ERREUR";
  resultat: string;
  source: string;
  objet: string;
  typeObjet: string;
  message: string;
};

export type Motif = "ENTREE" | "SORTIE" | "URGENCE";

// SP-18 — Connects to the Fog server with a WebSocket and returns the latest state.
// No polling: the server sends the state when we connect, then again on every change.
// SP-26/29 — sendCommand() sends a barrier command and waits for the server's ack.
// Challenge II — the token gives the role (client / admin); a wrong token is refused
// (close code 4001) and we stop retrying; the admin also receives the audit log.
export function useParkingSocket(token: string | null) {
  const [state, setState] = useState<ParkingState | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [role, setRole] = useState<"client" | "admin" | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const waiting = useRef(new Map<string, (ack: Ack) => void>());   // reqId → who waits for the ack

  useEffect(() => {
    if (!token) {
      setStatus("no-token");
      return;
    }

    setStatus("connecting");
    let retryTimer: ReturnType<typeof setTimeout>;
    let screenClosed = false;
    let wasLive = false;      // to log "connexion perdue" once, not at every retry
    let unreachableLogged = false;
    const pending = waiting.current;

    function connect() {
      const ws = new WebSocket(`${FOG_WS_URL}?token=${encodeURIComponent(token!)}`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === "hello") {
          wasLive = true;
          unreachableLogged = false;
          setRole(msg.role);
          setStatus("live");
          addLocalEvent("CONNEXION", `connecté au serveur Fog (rôle ${msg.role})`);
        }
        if (msg.type === "state") setState(msg.data);
        if (msg.type === "audit") setAudit(msg.entries);
        if (msg.type === "audit-entry") setAudit((list) => [msg.entry, ...list].slice(0, 500));
        if (msg.type === "ack") {
          pending.get(msg.reqId)?.({ ok: msg.ok, code: msg.code, error: msg.error });
          pending.delete(msg.reqId);
        }
        if (msg.type === "error") addLocalEvent("ERREUR", `refusé par le Fog : ${msg.error}`);
      };

      ws.onclose = (event) => {
        setState(null);
        setRole(null);

        // Clean resume: a command still waiting for its ack is cancelled, not left hanging.
        pending.forEach((resolve) => resolve({ ok: false, code: "DISCONNECTED" }));
        pending.clear();

        if (screenClosed) return;

        // 4001 = token refused by the Fog: retrying would not help.
        if (event.code === 4001) {
          setStatus("denied");
          addLocalEvent("ERREUR", "jeton refusé par le serveur Fog (code 4001)");
          return;
        }

        if (wasLive) {
          wasLive = false;
          addLocalEvent("COUPURE", `connexion au serveur Fog perdue (code ${event.code})`);
        } else if (!unreachableLogged) {
          unreachableLogged = true;
          addLocalEvent("ERREUR", `serveur Fog injoignable (${FOG_WS_URL})`);
        }
        setStatus("lost");
        retryTimer = setTimeout(connect, 2000);   // auto-reconnect every 2 s
      };
    }

    connect();

    // When the screen is closed (or the token changes): stop everything.
    return () => {
      screenClosed = true;
      clearTimeout(retryTimer);
      wsRef.current?.close(1000);
    };
  }, [token]);

  function send(message: object) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(message));
    return true;
  }

  // {"type":"command","target":"barrier","action":"OUVRIR","motif":"ENTREE","reqId":"a1b2"}
  function sendCommand(action: "OUVRIR" | "FERMER", motif: Motif): Promise<Ack> {
    const reqId = Math.random().toString(36).slice(2, 8);
    return new Promise((resolve) => {
      waiting.current.set(reqId, resolve);
      if (!send({ type: "command", target: "barrier", action, motif, reqId })) {
        waiting.current.delete(reqId);
        resolve({ ok: false, code: "DISCONNECTED" });
      }
    });
  }

  const connected = status === "live";
  return { state, status, connected, role, audit, sendCommand };   // state = null while not connected
}
