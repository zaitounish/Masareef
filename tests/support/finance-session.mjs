import { AsyncLocalStorage } from "node:async_hooks";

const owners = new AsyncLocalStorage();
export const asOwner = (id, run) => owners.run(id, run);
export const auth = async () =>
  owners.getStore() ? { user: { id: owners.getStore() } } : null;
