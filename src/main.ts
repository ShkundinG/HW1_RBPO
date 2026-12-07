import { startNotesServer } from "./http.js";
import { AddressInfo } from "node:net";

const portText = process.env.PORT ?? "4300";
const port = Number(portText);
const host = process.env.HOST ?? "127.0.0.1";
const token = process.env.NOTES_API_TOKEN;

if (!token) {
  throw new Error("NOTES_API_TOKEN environment variable is required");
}
if (!/^\d+$/.test(portText) || port > 65535) {
  throw new Error("PORT must be an integer between 0 and 65535");
}

const server = await startNotesServer({ port, host, token });

process.on("SIGTERM", () => {
  server.close();
});

const address = server.address() as AddressInfo;
console.log(`Notes service listening on ${address.address}, port ${address.port}`);
