import { createCloudApiApp } from "./app.ts";

export { createCloudApiApp } from "./app.ts";
export { WanRelayRoom } from "./durable-objects/wan-relay-room.ts";

const app = createCloudApiApp();

export default app;
