"use client";

// The number a grader types for a measured category (0062): the run's time,
// in the unit the instructor set, which sits beside the box so nobody types
// it. Only a number goes in — digits, one decimal point (a comma is taken as
// one), a minus sign up front — and a keystroke that would make anything else
// is ignored. What's typed is kept as typed: "18." stays "18." while the next
// digit is on its way, and is 18 to everyone else meanwhile.

import { useEffect, useRef, useState } from "react";

/** The most the database keeps either side of zero (0062). */
const LIMIT = 1e12;
const SHAPE = /^-?\d*\.?\d*$/;

/** What's typed, as the number it is; null while there isn't one yet ("", "-", "."). */
export function parseMeasure(text: string): number | null {
  if (!/\d/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

const show = (value: number | null) => (value === null ? "" : String(value));

export function MeasureField({
  id,
  value,
  unit,
  label,
  invalid,
  onChange,
  onBlur,
}: {
  id: string;
  value: number | null;
  unit: string;
  label: string;
  invalid?: boolean;
  onChange: (value: number | null) => void;
  onBlur: () => void;
}) {
  const [text, setText] = useState(() => show(value));
  const textRef = useRef(text);
  textRef.current = text;

  // A number from elsewhere — another phone, or this one reloaded — replaces
  // what's typed, unless what's typed already says it.
  useEffect(() => {
    if (parseMeasure(textRef.current) !== value) setText(show(value));
  }, [value]);

  const type = (raw: string) => {
    const next = raw.replace(/\s+/g, "").replace(",", ".");
    if (!SHAPE.test(next)) return;
    const n = parseMeasure(next);
    if (n !== null && Math.abs(n) >= LIMIT) return;
    setText(next);
    if (n !== value) onChange(n);
  };

  return (
    <span className={`pj-measure${invalid ? " invalid" : ""}`}>
      <input
        id={id}
        className="pj-measurein"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        enterKeyHint="done"
        value={text}
        placeholder="Number"
        aria-label={label}
        aria-invalid={invalid}
        onChange={(e) => type(e.target.value)}
        onBlur={onBlur}
      />
      {unit.trim() ? <span className="pj-unit">{unit.trim()}</span> : null}
    </span>
  );
}
