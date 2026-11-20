/**
 * In-memory stand-in for react-native-mmkv under Jest.
 *
 * The real module ships an ES-module entry and a native TurboModule, neither
 * of which Jest's CommonJS/node runtime can load — a test that imports anything
 * reaching `createMMKV` (storage, the API cache) otherwise dies with
 * "Unexpected token 'export'". This mirrors the small slice of the v4 API the
 * app uses, backed by a Map per instance id, so those modules import and run.
 *
 * Jest picks this up automatically for the `react-native-mmkv` node module via
 * the root `__mocks__` directory — no `jest.mock()` call needed.
 */
const stores = new Map();

function createMMKV(config = {}) {
  const id = config.id || 'default';
  if (!stores.has(id)) {
    stores.set(id, new Map());
  }
  const data = stores.get(id);
  return {
    getString: (key) => (data.has(key) ? data.get(key) : undefined),
    getNumber: (key) => (data.has(key) ? Number(data.get(key)) : undefined),
    getBoolean: (key) => (data.has(key) ? data.get(key) === 'true' : undefined),
    set: (key, value) => data.set(key, String(value)),
    remove: (key) => data.delete(key),
    delete: (key) => data.delete(key),
    contains: (key) => data.has(key),
    getAllKeys: () => [...data.keys()],
    clearAll: () => data.clear(),
  };
}

module.exports = {
  createMMKV,
  // Some call sites use the class form; both resolve to the same stub.
  MMKV: function MMKV(config) {
    return createMMKV(config);
  },
};
