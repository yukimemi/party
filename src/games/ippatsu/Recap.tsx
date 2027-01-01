import type { ScreenProps } from "../screens.ts";

/** What everybody ended up holding, which the points below only hint at. */
export function IppatsuRecap({ view, table: { seats } }: Pick<ScreenProps<"ippatsu">, "view" | "table">) {
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? "抜けた人";
  return (
    <p className="recap-ippatsu">
      {seats.map(({ id, score }) => (
        <span key={id}>
          {nameOf(id)} <b>{score.toLocaleString()}点</b>
        </span>
      ))}
    </p>
  );
}
