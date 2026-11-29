const { AsyncLocalStorage } = process.getBuiltinModule("node:async_hooks");
const context = new AsyncLocalStorage();
exports.run = (id, callback) => context.run({ id, jar: new Map() }, callback);
exports.getUserId = async () => context.getStore()?.id ?? null;
exports.requireUserId = async () => {
  const id = await exports.getUserId();
  if (!id) throw new Error("Unauthorized");
  return id;
};
exports.cookies = async () => ({
  get: (key) => ({ value: context.getStore()?.jar.get(key) }),
  set: (key, value) => context.getStore()?.jar.set(key, value),
});
exports.headers = async () => new Headers();
