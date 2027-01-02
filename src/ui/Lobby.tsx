import { useMemo, useState } from "react";
import { renderSVG } from "uqr";
import type { OptionInfo } from "../game/module.ts";
import { type BgmMode, MAX_PLAYERS, type RoomView } from "../game/protocol.ts";
import { seatsLabel } from "../game/text.ts";
import { GAME_IDS, gameOf } from "../games/registry.ts";
import { setPrefs, usePrefs } from "../prefs.ts";
import { HowTo } from "./HowTo.tsx";
import type { RoomClient } from "../net/roomClient.ts";
import { SyncTools } from "./SyncTools.tsx";

const BGM_LABELS: Record<BgmMode, [string, string]> = {
  ensemble: ["合奏", "1台ずつ違う楽器を担当。集まると1曲になる"],
  unison: ["全員で", "全部のスマホから同じ曲を流す"],
  host: ["親だけ", "ホストのスマホだけでBGMを流す"],
};

export function Lobby({
  client,
  view,
  tuning,
}: {
  client: RoomClient;
  view: RoomView;
  tuning: boolean;
}) {
  const url = `${location.origin}/r/${view.code}`;
  const qr = useMemo(() => renderSVG(url, { border: 1 }), [url]);
  const isHost = view.host === view.you;
  const game = gameOf(view.game);
  const { min, max } = game.seats(view.options);
  const people = view.players.filter((p) => !p.bot).length;
  const missing = game.bots ? 0 : min - people;
  const { seenHowTo } = usePrefs();
  const [asked, setAsked] = useState(false);
  const showHowTo = asked || !seenHowTo.includes(view.game);

  return (
    <div className="lobby">
      <section className="invite">
        <div className="qr" role="img" aria-label="参加用QRコード" dangerouslySetInnerHTML={{ __html: qr }} />
        <div>
          <p className="label">部屋番号</p>
          <p className="room-code">{view.code}</p>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              if (navigator.share) navigator.share({ title: "yukimemi.party", url }).catch(() => {});
              else void navigator.clipboard?.writeText(url);
            }}
          >
            招待リンクを送る
          </button>
        </div>
      </section>

      <section>
        <h2>
          メンバー{" "}
          <small>
            {view.players.length}/{MAX_PLAYERS}
          </small>
        </h2>
        <ul className="members">
          {view.players.map((p) => (
            <li key={p.id} data-offline={!p.bot && !p.connected}>
              <span className="member-face">{p.avatar}</span>
              <span className="member-name">{p.name}</span>
              {p.id === view.host && <span className="tag">親</span>}
              {p.bot && <span className="tag tag-cpu">CPU</span>}
              {isHost && p.id !== view.you && (
                <button
                  type="button"
                  className="remove"
                  aria-label={`${p.name}を外す`}
                  onClick={() => client.send({ t: "remove", id: p.id })}
                >
                  ×
                </button>
              )}
            </li>
          ))}
          {isHost && game.bots && view.players.length < MAX_PLAYERS && (
            <li className="add">
              <button type="button" onClick={() => client.send({ t: "addBot" })}>
                ＋ CPU
              </button>
            </li>
          )}
        </ul>
      </section>

      <section>
        <h2>ゲーム {!isHost && <small>親が選びます</small>}</h2>
        <div className="shelf" role="radiogroup" aria-label="ゲーム">
          {GAME_IDS.map((id) => {
            const { icon, name } = gameOf(id);
            return (
              <button
                type="button"
                key={id}
                role="radio"
                aria-checked={id === view.game}
                disabled={!isHost}
                onClick={() => client.send({ t: "settings", game: id })}
              >
                <span>{icon}</span>
                <b>{name}</b>
              </button>
            );
          })}
        </div>
        <p className="shelf-about" aria-live="polite">
          {game.summary}
        </p>
        <button type="button" className="btn btn-small" onClick={() => setAsked(true)}>
          あそびかた
        </button>
        <p className="hint">
          {seatsLabel({ min, max })}
          {people > max && "。多いぶんは交代で休みます"}
        </p>
        <OptionsPanel client={client} view={view} infos={game.options} editable={isHost} />
        {showHowTo && (
          <HowTo
            key={view.game}
            game={view.game}
            options={view.options}
            skip="スキップ"
            onClose={() => {
              setAsked(false);
              if (!seenHowTo.includes(view.game)) setPrefs({ seenHowTo: [...seenHowTo, view.game] });
            }}
          />
        )}
      </section>

      <section>
        <h2>BGM の鳴らし方</h2>
        <div className="segments">
          {(Object.keys(BGM_LABELS) as BgmMode[]).map((mode) => (
            <button
              type="button"
              key={mode}
              aria-pressed={view.bgmMode === mode}
              disabled={!isHost}
              onClick={() => client.send({ t: "settings", bgmMode: mode })}
            >
              {BGM_LABELS[mode][0]}
            </button>
          ))}
        </div>
        <p className="hint">{BGM_LABELS[view.bgmMode][1]}</p>
        <SyncTools client={client} busy={tuning} />
      </section>

      <div className="dock">
        {isHost ? (
          <button
            type="button"
            className="btn btn-go btn-wide"
            disabled={missing > 0}
            onClick={() => client.send({ t: "start" })}
          >
            {missing > 0 ? `あと${missing}人待っています` : "はじめる!"}
          </button>
        ) : (
          <p className="prompt">親が始めるのを待っています…</p>
        )}
      </div>
    </div>
  );
}

function OptionsPanel({
  client,
  view: { game, options },
  infos,
  editable,
}: {
  client: RoomClient;
  view: RoomView;
  infos: readonly OptionInfo[];
  editable: boolean;
}) {
  const set = (key: string, value: number) => client.send({ t: "settings", game, options: { [key]: value } });
  const groups = [...new Set(infos.map((info) => info.group))];
  return groups.map((group) => (
    <fieldset key={group ?? ""} className="rules" disabled={!editable}>
      {group && <legend>{group}</legend>}
      {infos
        .filter((info) => info.group === group)
        .map(({ key, name, hint, choices, needs }) => {
          const available = needs?.(options) ?? true;
          const words = (
            <span>
              <b>{name}</b>
              {hint && <small>{hint}</small>}
            </span>
          );
          return choices ? (
            <div key={key} className="rule rule-choice" data-available={available}>
              {words}
              <div className="segments" role="group" aria-label={name}>
                {choices.map(([value, label]) => (
                  <button type="button" key={value} disabled={!available} aria-pressed={options[key] === value} onClick={() => set(key, value)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <label key={key} className="rule" data-available={available}>
              {words}
              <input
                type="checkbox"
                role="switch"
                className="switch"
                checked={options[key] === 1 && available}
                disabled={!available}
                onChange={(e) => set(key, Number(e.target.checked))}
              />
            </label>
          );
        })}
    </fieldset>
  ));
}
