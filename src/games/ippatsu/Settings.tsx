import { setPrefs, usePrefs } from "../../prefs.ts";

const SWITCHES = [
  ["assist", "おたすけ表示", "待ち牌や「あと何枚」を出し、手牌に数字をつける"],
  ["showYaku", "今の役", "手牌についている役を出す。「?」はまだ決まっていない役"],
] as const;

/** What this phone shows beside its hand. */
export function IppatsuSettings() {
  const prefs = usePrefs();
  return SWITCHES.map(([key, name, hint]) => (
    <label key={key} className="rule">
      <span>
        <b>{name}</b>
        <small>{hint}</small>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={prefs[key]}
        onChange={(e) => setPrefs({ [key]: e.target.checked })}
      />
    </label>
  ));
}
