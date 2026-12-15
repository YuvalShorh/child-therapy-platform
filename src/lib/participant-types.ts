// Shared between server and browser (no secrets here).
export type Credential = { sessionId: string } | { joinToken: string };
