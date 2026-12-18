import type { WebSocket } from "ws";

/** Socket open precedes join. Wait for the fixture's message handler to set
 * the room id (or report a rejected join) before exposing the phone. */
export function waitForJoin<T extends { ws: WebSocket; roomId: string; errors: string[] }>(phone: T): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("phone join timeout")), 5000);
    phone.ws.on("error", reject);
    const received = () => {
      if (!phone.roomId && !phone.errors.length) return;
      phone.ws.off("message", received);
      clearTimeout(timer);
      resolve(phone);
    };
    phone.ws.on("message", received);
  });
}
