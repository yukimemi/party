import type { RoomView } from "../../game/protocol.ts";
import type { Truth } from "./rules.ts";
import { tell } from "./story.ts";

export function Chronicle({ view, truth }: { view: RoomView; truth: Truth }) {
  return (
    <ol className="chronicle">
      {tell(view, truth)
        .filter(({ lines }) => lines.length > 0)
        .map(({ title, lines }) => (
          <li key={title}>
            <h3>{title}</h3>
            {lines.map(({ icon, text }) => (
              <p key={text}>
                <span>{icon}</span>
                {text}
              </p>
            ))}
          </li>
        ))}
    </ol>
  );
}
