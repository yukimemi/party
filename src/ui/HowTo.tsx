import type { Options } from "../game/module.ts";
import { seatsLabel } from "../game/text.ts";
import { gameOf, type GameId } from "../games/registry.ts";
import { getPrefs, setPrefs } from "../prefs.ts";

/** One page of rules for any game; `skip` is what the close button says. Closing it counts as read on this phone. */
export function HowTo({
  game,
  options,
  skip,
  onClose,
}: {
  game: GameId;
  options: Options;
  skip: string;
  onClose: () => void;
}) {
  const { icon, name, howTo, seats, bots } = gameOf(game);
  return (
    <dialog
      className="settings howto"
      aria-label={`${name}のあそびかた`}
      ref={(el) => el?.showModal()}
      onClose={() => {
        const { seenHowTo } = getPrefs();
        if (!seenHowTo.includes(game)) setPrefs({ seenHowTo: [...seenHowTo, game] });
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      <div>
        <h2>
          <span>{icon}</span> {name}のあそびかた
        </h2>
        <h3>目的</h3>
        <p>{howTo.goal}</p>
        <h3>流れ</h3>
        <ol className="howto-flow">
          {howTo.flow.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <h3>人数</h3>
        <p>
          {seatsLabel(seats(options))}
          {bots && "(CPUも参加できます)"}
        </p>
      </div>
      <form method="dialog" className="buttons">
        <button type="submit" className="btn btn-go">
          {skip}
        </button>
      </form>
    </dialog>
  );
}
