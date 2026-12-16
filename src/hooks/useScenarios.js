import { useSyncExternalStore } from "react";
import { STORAGE_KEY, addScenario, createSnapshot, loadScenarios, removeScenario, saveScenarios } from "../lib/scenarios.js";

// Both modules stay mounted. Share one in-memory list even when storage is blocked.
const listeners = new Set();
let state = { items: loadScenarios(), persistent: true };
const snapshot = () => state;
function publish(items, persistent) {
  state = { items, persistent };
  listeners.forEach(notify => notify());
}
function reload(event) {
  if (event.key === STORAGE_KEY || event.key === null) publish(loadScenarios(), true);
}
function subscribe(notify) {
  listeners.add(notify);
  window.addEventListener("storage", reload);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) window.removeEventListener("storage", reload);
  };
}
function commit(items) {
  publish(items, saveScenarios(items));
}

// Called from App.jsx when a share link (#scenario=…) is opened. It must go
// through publish() — the module-level `state` above is initialised before
// App's module body runs, so writing localStorage directly would leave every
// already-subscribed ScenarioBar showing the old list.
export function importScenario(snap) {
  if (snap) commit(addScenario(state.items, snap));
}

export function useScenarios(module) {
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  return {
    ...current,
    save({ label, metrics, inputs }) {
      const item = createSnapshot({ label, module, metrics, inputs });
      commit(addScenario(state.items, item));
      return item;
    },
    remove: id => commit(removeScenario(state.items, id)),
    clear: () => commit([]),
  };
}

export default useScenarios;
