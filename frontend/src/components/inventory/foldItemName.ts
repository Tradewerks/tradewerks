/** Case and spacing don't make two names different items. Mirrors the server's fold. */
export const foldItemName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
