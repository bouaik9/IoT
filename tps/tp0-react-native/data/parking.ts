// Données simulées du parking (TP0) : aucune connexion réseau à ce stade.
export type SpotState = "Libre" | "Occupée";

export type ParkingSpot = {
  id: string;
  state: SpotState;
  distance: string;
};

export const PARKING_DATA: ParkingSpot[] = [
  { id: "P01", state: "Libre", distance: "120m" },
  { id: "P02", state: "Occupée", distance: "180m" },
  { id: "P03", state: "Libre", distance: "250m" },
  { id: "P04", state: "Libre", distance: "320m" },
  { id: "P05", state: "Occupée", distance: "400m" },
];
