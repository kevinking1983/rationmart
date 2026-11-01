/**
 * People's names never go to a model with figures (CLAUDE.md, privacy): a table column of riders'
 * (or other people's) names is marked (Table.names), and before a report or facts are sent its
 * names become neutral labels, "Rider A", "Rider B", the same name always the same label within one
 * request. The labels and the names they stand for stay here, in the request's memory; what is
 * shown to the person gets the names back (show). Labels have no digits, so the figures checks
 * (figures.ts) are not affected.
 */
import type { Table } from "./admin_rules.ts";

const letters = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letters(Math.floor(i / 26) - 1) + letters(i % 26));
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export class NameLabels {
  private readonly labels = new Map<string, string>();
  private readonly names = new Map<string, string>();
  private readonly counts = new Map<string, number>();

  /** The label of a person's name: "Rider A" for the first rider, and so on. */
  label(kind: string, name: string): string {
    const key = `${kind}\u0000${name}`;
    let label = this.labels.get(key);
    if (!label) {
      const n = this.counts.get(kind) ?? 0;
      this.counts.set(kind, n + 1);
      label = `${kind} ${letters(n)}`;
      this.labels.set(key, label);
      this.names.set(label, name);
    }
    return label;
  }

  /** Tables as sent to a model: each marked column's names replaced by labels, and the marks left out. */
  tables(tables: Table[]): Table[] {
    return tables.map(({ names, ...t }) => ({
      ...t,
      rows: t.rows.map((row) => row.map((cell, i) => {
        const kind = names?.find((n) => n.column === i)?.as;
        return kind && typeof cell === "string" && cell.trim() ? this.label(kind, cell) : cell;
      })),
    }));
  }

  /** Any name already labelled, in the strings of a value (sentences, figures, a question), replaced by its label. */
  hide<T>(value: T): T {
    const known = [...this.labels.entries()].map(([key, label]) => [key.split("\u0000")[1], label]).filter(([name]) => name.trim().length > 1)
      .sort((a, b) => b[0].length - a[0].length);
    if (!known.length) return value;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(${known.map(([n]) => escape(n)).join("|")})(?![\\p{L}\\p{N}])`, "giu");
    const byName = new Map(known.map(([n, l]) => [n.toLowerCase(), l]));
    return mapStrings(value, (s) => s.replace(re, (m) => byName.get(m.toLowerCase()) ?? m));
  }

  /** What is shown to the person: every label in the strings of a value replaced by the name it stands for. */
  show<T>(value: T): T {
    if (!this.names.size) return value;
    const kinds = [...new Set([...this.names.keys()].map((l) => l.replace(/ [A-Z]+$/, "")))];
    const re = new RegExp(`\\b(${kinds.map(escape).join("|")}) ([A-Z]{1,3})\\b`, "g");
    return mapStrings(value, (s) => s.replace(re, (m) => this.names.get(m) ?? m));
  }
}

const mapStrings = <T>(value: T, f: (s: string) => string): T => {
  if (typeof value === "string") return f(value) as T;
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, f)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, f)])) as T;
  return value;
};
