const DEFAULT_CAPACITY = 200;

export function createSummaryCache({ capacity = DEFAULT_CAPACITY } = {}) {
  const store = new Map();

  return {
    get(key) {
      if (!store.has(key)) {
        return undefined;
      }
      const value = store.get(key);
      store.delete(key);
      store.set(key, value);
      return value;
    },
    set(key, value) {
      if (store.has(key)) {
        store.delete(key);
      }
      store.set(key, value);
      while (store.size > capacity) {
        const oldestKey = store.keys().next().value;
        store.delete(oldestKey);
      }
    },
    size() {
      return store.size;
    },
  };
}

export const summaryCache = createSummaryCache();
