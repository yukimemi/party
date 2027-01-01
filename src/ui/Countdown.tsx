import { useEffect, useState } from "react";
import type { RoomClient } from "../net/roomClient.ts";

/** Minutes and seconds left until `deadline`, in server time. */
export function Countdown({ client, deadline }: { client: RoomClient; deadline: number }) {
  const [now, setNow] = useState(() => client.clock.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(client.clock.now()), 200);
    return () => clearInterval(timer);
  }, [client]);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return (
    <p className="countdown" role="timer" data-urgent={seconds <= 10}>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </p>
  );
}
