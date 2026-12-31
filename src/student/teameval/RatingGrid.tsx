"use client";

// Rating the whole team on one screen: a row for each person, a column for
// each category, and 1 to 5 in every cell. What the five scores mean depends
// only on the category, so under the grid is the category in hand — the cell
// the pointer or the keyboard is on — with all five sentences, and the score
// given in that cell picked out.
//
// Where the columns don't fit (a phone, or a long list of categories) each
// person is a card with the categories down it. There the sentence for the
// score given sits under its row, and the category's name opens all five.

import { useLayoutEffect, useRef, useState } from "react";
import type { TeamEvalCategory, TeamEvalMember } from "@/teameval/types";

const SCORES = [1, 2, 3, 4, 5] as const;

/** The least room the grid needs, in px: the names, then each category's five buttons. */
const NAMES_WIDTH = 140;
const CATEGORY_WIDTH = 154;

/** One cell's id: for picking it out, and for sending someone to one they missed. */
export const ratingId = (person: TeamEvalMember, category: TeamEvalCategory) => `te-rate-${person.student_id}-${category.id}`;

const meaning = (category: TeamEvalCategory, score: number) => category.levels[score - 1] || "—";

export function RatingGrid({
  people,
  categories,
  ratings,
  readOnly,
  onScore,
}: {
  people: TeamEvalMember[];
  categories: TeamEvalCategory[];
  /** person → category → score */
  ratings: Record<string, Record<string, number>>;
  readOnly: boolean;
  onScore: (person: string, category: string, score: number) => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const [cards, setCards] = useState(false);
  const [active, setActive] = useState({ person: people[0]?.student_id, category: categories[0]?.id });

  useLayoutEffect(() => {
    const el = grid.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      setCards(entry.contentRect.width < NAMES_WIDTH + CATEGORY_WIDTH * categories.length);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [categories.length]);

  return (
    <>
      <div
        ref={grid}
        className={`te-grid${cards ? " cards" : ""}`}
        style={cards ? undefined : { gridTemplateColumns: `minmax(110px, 1fr) repeat(${categories.length}, minmax(0, 1.3fr))` }}
      >
        {cards ? null : (
          <div className="te-grow te-ghead">
            <span />
            {categories.map((c) => (
              <span key={c.id} className={c.id === active.category ? "on" : undefined}>
                {c.name}
              </span>
            ))}
          </div>
        )}
        {people.map((p) => (
          <section key={p.student_id} className="te-grow" aria-label={p.is_me ? "Yourself" : p.name}>
            <h3 className="te-gname">{p.is_me ? "Yourself" : p.name}</h3>
            {categories.map((c) => {
              const value = ratings[p.student_id]?.[c.id] ?? null;
              const id = ratingId(p, c);
              const takeUp = () => setActive({ person: p.student_id, category: c.id });
              return (
                <div key={c.id} className="te-gcell" onMouseEnter={takeUp} onFocus={takeUp}>
                  {cards ? (
                    <details className="te-gcat">
                      <summary>{c.name}</summary>
                      <Meanings category={c} value={value} />
                    </details>
                  ) : null}
                  <div className="te-picks" role="radiogroup" aria-label={`${c.name}: ${p.is_me ? "yourself" : p.name}`}>
                    {SCORES.map((n) => (
                      <label key={n} className="te-pick">
                        <input
                          type="radio"
                          // The one the keyboard lands on: the score given, or the first.
                          id={(value ?? 1) === n ? id : undefined}
                          name={id}
                          aria-label={`${n}: ${meaning(c, n)}`}
                          checked={value === n}
                          disabled={readOnly && value !== n}
                          onChange={() => {
                            if (!readOnly) onScore(p.student_id, c.id, n);
                          }}
                        />
                        <span aria-hidden="true">{n}</span>
                      </label>
                    ))}
                  </div>
                  {cards && value !== null ? <p className="te-gmeaning">{meaning(c, value)}</p> : null}
                </div>
              );
            })}
          </section>
        ))}
      </div>
      {cards ? null : (
        <div className="te-key">
          {/* All of them, one showing, so the key keeps the tallest one's height:
              if it changed size the grid would move under the pointer. */}
          {categories.map((c) => (
            <section key={c.id} aria-label={`What each score means: ${c.name}`} hidden={c.id !== active.category}>
              <h3 className="te-ratename">{c.name}</h3>
              <Meanings category={c} value={ratings[active.person ?? ""]?.[c.id] ?? null} />
            </section>
          ))}
        </div>
      )}
    </>
  );
}

/** What a 1 up to a 5 means in one category, the score given picked out. */
function Meanings({ category, value }: { category: TeamEvalCategory; value: number | null }) {
  return (
    <ul className="te-meanings">
      {SCORES.map((n) => (
        <li key={n} className={value === n ? "on" : undefined}>
          <b>{n}</b>
          <span>{meaning(category, n)}</span>
        </li>
      ))}
    </ul>
  );
}
