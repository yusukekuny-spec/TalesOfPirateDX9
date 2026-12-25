import { CHARACTERS, STAT_KEYS } from '../engine/build.ts';
import { CLASSES, classLevel, isSecondClass, MAX_LEVEL, mayBecome, MYSTIC_POWER, needsRebirth, PARENT, REBIRTH_SKILL, STAT_MAX, STAT_MIN } from '../engine/rules.ts';
import { arrows, BONUS_NAMES, Choice, Section, Stepper, useStore } from './common.tsx';

const STAT_HINTS = {
  STR: 'Attack with swords and other close weapons',
  AGI: 'Dodge and attack speed',
  DEX: 'Hit rate, and attack with bows and guns',
  CON: 'HP, HP recovery and defense',
  STA: 'SP and the strength of magic',
} as const;

export function CharacterTab() {
  const store = useStore();
  const { engine } = store;
  const b = store.build.value;
  const names = engine.data.classNames;
  const hairs = engine.data.hairs.filter((h) => h.characters.includes(b.character));
  const hair = hairs.find((h) => h.item === b.hair);
  const styles = [...new Set(hairs.map((h) => h.name))];
  const style = hair?.name ?? '';
  const left = store.statsLeft.value;

  const classes = CLASSES.filter((j) => mayBecome(b.character, j));
  const setClass = (job: number) =>
    store.change((x) => {
      x.job = job;
      // Picking a class brings the level it needs with it.
      x.level = Math.max(x.level, classLevel(job));
    });

  return (
    <>
      <Section title="Character">
        <Choice
          label="Character" value={b.character} options={CHARACTERS.map((name, i) => ({ value: i + 1, name }))}
          onChange={(c) => store.change((x) => (x.character = c))}
        />
        <div class="field">
          <span>Level</span>
          <input
            type="range" min={1} max={MAX_LEVEL} value={b.level} aria-label="Level slider"
            onChange={(e) => store.change((x) => (x.level = e.currentTarget.valueAsNumber))}
          />
          <Stepper label="level" value={b.level} min={1} max={MAX_LEVEL} onChange={(v) => store.change((x) => (x.level = v))} />
        </div>
      </Section>

      <Section title="Class">
        {[0, 1, 2].map((tier) => {
          const row = classes.filter((j) => (j === 0 ? 0 : isSecondClass(j) ? 2 : 1) === tier);
          return (
            row.length > 0 && (
              <div class="field" key={tier}>
                <span>{['Start', `From ${classLevel(1)}`, `From ${classLevel(8)}`][tier]}</span>
                <Choice label={`Classes, step ${tier + 1}`} value={b.job} options={row.map((j) => ({ value: j, name: names[j] }))} onChange={setClass} />
              </div>
            )
          );
        })}
        {isSecondClass(b.job) && (
          <>
            <p class="note">
              {names[b.job]} follows {names[PARENT[b.job]]}.
            </p>
            <div class="field">
              <span>Rebirth</span>
              <Choice
                label="Rebirth" value={b.rebirth} options={[0, 1].map((r) => ({ value: r, name: r ? 'Phoenix Rebirth' : 'None', off: !r && needsRebirth(b.character, b.job) ? 'Only a rebirth makes Phyllis a Voyager' : undefined }))}
                onChange={(r) => store.change((x) => (x.rebirth = r))}
              />
            </div>
            {needsRebirth(b.character, b.job) && <p class="note">The Voyager quest refuses Phyllis. She gets this class only by rebirth.</p>}
            {b.rebirth > 0 && (
              <p class="note">
                Brings {[MYSTIC_POWER, REBIRTH_SKILL[b.job]].map((id) => engine.skills.get(id)?.name).join(' and ')} at level {b.rebirth}, and stronger attacks.
              </p>
            )}
          </>
        )}
      </Section>

      <Section
        title="Stat points"
        side={
          <span class={`left${left > 0 ? ' some' : ''}`} data-testid="stat-points">
            {left} left
          </span>
        }
      >
        {STAT_KEYS.map((k) => (
          <div class="field stat" key={k} title={STAT_HINTS[k]}>
            <span>{BONUS_NAMES[k]}</span>
            <Stepper
              label={BONUS_NAMES[k]} value={b.stats[k]} min={STAT_MIN} max={Math.min(STAT_MAX, b.stats[k] + left)}
              onChange={(v) => store.setStat(k, v)}
            />
            <button type="button" class="small" disabled={left < 1 || b.stats[k] >= STAT_MAX} onClick={() => store.setStat(k, STAT_MAX)}>
              Max
            </button>
            <small>{STAT_HINTS[k]}</small>
          </div>
        ))}
        <button type="button" class="small" onClick={() => store.change((x) => STAT_KEYS.forEach((k) => (x.stats[k] = STAT_MIN)))}>
          Take all points back
        </button>
      </Section>

      <Section title="Hair">
        <label class="field">
          <span>Style</span>
          <select
            value={style}
            onChange={(e) => {
              const same = hairs.filter((h) => h.name === e.currentTarget.value);
              const next = same.find((h) => h.colour === hair?.colour) ?? same[0];
              store.change((x) => (x.hair = next.item));
            }}
          >
            {!style && <option value="">Starting hair</option>}
            {styles.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        {style && hairs.filter((h) => h.name === style).length > 1 && (
          <div class="field">
            <span>Colour</span>
            <div class="swatches" role="radiogroup" aria-label="Hair colour">
              {hairs
                .filter((h) => h.name === style)
                .map((h) => (
                  <button
                    key={h.item} type="button" role="radio" aria-checked={h.item === b.hair} onKeyDown={arrows} aria-label={h.colour} title={h.colour}
                    style={{ background: COLOURS[h.colour] ?? '#777' }} onClick={() => store.change((x) => (x.hair = h.item))}
                  />
                ))}
            </div>
          </div>
        )}
        <p class="note">Faces are items: look in the Face slot under Equipment.</p>
      </Section>
    </>
  );
}

const COLOURS: Record<string, string> = {
  Red: '#b8322a', Orange: '#d97a26', Yellow: '#e4c34a', Cyan: '#4fb9c4', Green: '#4a9a4c', Blue: '#3f63b8', Purple: '#8350a8', White: '#e9e9ee', Black: '#26262c', Brown: '#7a5234',
};
