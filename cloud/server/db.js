// MongoDB (Challenge III §A): two collections, both indexed by time for fast period queries.
//   events = IoT history: space / barrier / device changes, with the global occupancy at that moment
//   audit  = the audit log of the Fog (Challenge II): CONNEXION / COUPURE / TENTATIVE / ERREUR
//
// _id = the id given by the Fog ("ev-12", "au-34", or "seed-…" for demo data): a message
// received twice (MQTT QoS 1) is stored only once.

import mongoose from "mongoose";

const Global = new mongoose.Schema(
  { total: Number, libres: Number, occupees: Number, horsLigne: Number, complet: Boolean },
  { _id: false });

const eventSchema = new mongoose.Schema({
  _id: String,
  ts: { type: Date, required: true },
  kind: { type: String, enum: ["place", "barrier", "device"] },   // what changed
  subject: String,          // P01 / P02 / barrier / pc1 / pc2
  value: String,            // LIBRE / OCCUPEE / OUVERTE / FERMEE / online / offline
  source: String,           // PC1 / mobile / admin / auto / PC2…
  distance: Number,
  global: Global,           // occupancy of the whole car park after this change
}, { versionKey: false });
eventSchema.index({ ts: -1 });
eventSchema.index({ subject: 1, ts: -1 });

const auditSchema = new mongoose.Schema({
  _id: String,
  ts: { type: Date, required: true },
  categorie: { type: String, enum: ["CONNEXION", "COUPURE", "TENTATIVE", "ERREUR"] },
  resultat: String,         // OK / DENIED / RATE_LIMITED / ANOMALIE / ""
  source: String,           // PC1 / PC2 / FOG / MOBILE / CLOUD / INCONNU
  objet: String,
  typeObjet: String,
  message: String,
}, { versionKey: false });
auditSchema.index({ ts: -1 });
auditSchema.index({ categorie: 1, ts: -1 });

export const Event = mongoose.model("Event", eventSchema, "events");
export const Audit = mongoose.model("Audit", auditSchema, "audit");

export async function connectMongo(url) {
  mongoose.connection.on("disconnected", () => console.log("[mongo] disconnected — retrying"));
  mongoose.connection.on("reconnected", () => console.log("[mongo] reconnected"));
  await mongoose.connect(url, { serverSelectionTimeoutMS: 5000 });
  await Promise.all([Event.syncIndexes(), Audit.syncIndexes()]);
  console.log(`[mongo] connected to ${url}`);
}

// Insert once: if the _id already exists (duplicate delivery), nothing changes.
export async function saveOnce(Model, doc) {
  const { _id, ...rest } = doc;
  await Model.updateOne({ _id }, { $setOnInsert: rest }, { upsert: true });
}
