import { getRequestListener } from "@hono/node-server";
import { createServer } from "node:http";

const uri = new URL(process.env.DATABASE_URL ?? "");
if (process.env.NODE_ENV !== "test" || !process.send || uri.hostname !== "127.0.0.1" ||
    uri.pathname !== "/omino" || uri.username !== "omino" || uri.search)
  throw new Error("This replica fixture only runs with the disposable local PostgreSQL database.");

const { default: app } = await import("../index");
const listen = getRequestListener(app.fetch);
const server = createServer((req, res) => {
  if (req.method === "POST" && req.url === "/orders" && req.headers["x-omino-drop-test-response"] === "1") {
    const drop = getRequestListener(async request => {
      const response = await app.fetch(request);
      if (response.ok) res.destroy();
      return response;
    });
    void drop(req, res);
  } else {
    void listen(req, res);
  }
});
server.listen(0, "127.0.0.1", () => {
  const addr = server.address();
  if (addr && typeof addr === "object") process.send?.(addr.port);
});
