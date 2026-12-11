import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, defaultSettings } from '../config.js';

/**
 * Tiny JSON-file persistence layer. Zero native dependencies so the app
 * installs anywhere. Writes are debounced and atomic (tmp file + rename).
 */
class JsonStore {
  constructor(file, defaults) {
    this.file = file;
    this.timer = null;
    this.data = structuredClone(defaults);
    if (fs.existsSync(file)) {
      try {
        Object.assign(this.data, JSON.parse(fs.readFileSync(file, 'utf8')));
      } catch (e) {
        console.error(`[store] could not parse ${file}, starting fresh:`, e.message);
      }
    }
  }
  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 250);
  }
  flush() {
    clearTimeout(this.timer);
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }
}

export const db = new JsonStore(path.join(config.dataDir, 'db.json'), {
  users: [],
  conversations: [],
  messages: [],
  documents: [],
  sources: [],
  settings: {},
});

export const id = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

export function getSettings() {
  const s = db.data.settings || {};
  return {
    ...defaultSettings,
    ...s,
    guardrails: { ...defaultSettings.guardrails, ...(s.guardrails || {}) },
  };
}

export function updateSettings(patch) {
  const cur = getSettings();
  db.data.settings = {
    ...cur,
    ...patch,
    guardrails: { ...cur.guardrails, ...(patch.guardrails || {}) },
  };
  db.save();
  return getSettings();
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    try { db.flush(); } catch {}
    process.exit(0);
  });
}
