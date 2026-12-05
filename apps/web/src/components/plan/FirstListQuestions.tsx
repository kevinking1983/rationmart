"use client";

import { answersProblem, FIRST_LIST_WORDS as W, FOOD_CHOICES, GRAIN_CHOICES, PEOPLE_CHIPS, peopleChipFor, peopleChipLabel, peopleFromTyped, type FirstListAnswers } from "@ration/api";
import { useState } from "react";

import { Button, TextField } from "@/components/ui";
import { word } from "@ration/shared/src/words";

/** Two-line choice cards: "Rice / mostly rice", "Veg / no eggs". */
function ChoiceCards<T extends string>({ choices, value, onChange, label }: {
  choices: readonly { value: T; label: string; sub: string }[];
  value: T | null;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label={label}>
      {choices.map((ch) => {
        const on = value === ch.value;
        return (
          <button key={ch.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(ch.value)}
            className={`flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-btn border-[1.5px] px-2 py-2 ${on ? "border-primary-ink bg-mint" : "border-line bg-card hover:bg-sunken"}`}>
            <span className={`text-body font-extrabold ${on ? "text-primary-ink" : "text-ink"}`}>{ch.label}</span>
            <span className="text-small text-muted">{ch.sub}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * firstlist build (0149): a first monthly list in one minute, the questions (FirstList-Web). Shown on Account >
 * Your monthly list while no list is saved, and to visitors (no login needed to answer: Make my list asks for one,
 * and the answers wait). Theme tokens only, so the website's dark theme follows.
 */
export function FirstListQuestions({ initial, onMake }: { initial: FirstListAnswers; onMake: (a: FirstListAnswers) => void }) {
  const [answers, setAnswersState] = useState<FirstListAnswers>(initial);
  const [typed, setTyped] = useState(initial.people != null && initial.people >= 6 ? String(initial.people) : "");
  const [message, setMessage] = useState<string | null>(null);
  const set = (a: Partial<FirstListAnswers>) => { setAnswersState({ ...answers, ...a }); setMessage(null); };
  const chip = peopleChipFor(answers.people);
  const make = () => {
    const problem = answersProblem(answers);
    if (problem) setMessage(problem);
    else onMake(answers);
  };
  const box = "rounded-[20px] border border-line bg-card p-4";
  return (
    <div className="mx-auto max-w-2xl space-y-3.5 py-6">
      <div>
        <h1 className="text-display font-black leading-tight">{W.questionsLead}</h1>
        <p className="mt-1 text-caption text-muted">{W.questionsSub}</p>
      </div>

      <section className={box}>
        <h2 className="text-body font-extrabold">{W.people}</h2>
        <div className="mt-2 grid grid-cols-6 gap-2" role="radiogroup" aria-label={W.people}>
          {PEOPLE_CHIPS.map((n) => {
            const on = chip === n;
            return (
              <button key={n} type="button" role="radio" aria-checked={on} aria-label={n >= 6 ? word("plan.n6OrMorePeople") : `${n} ${n === 1 ? word("common.person") : word("common.people2")}`}
                onClick={() => set({ people: n >= 6 ? (peopleFromTyped(typed) ?? 6) : n })}
                className={`h-11 cursor-pointer rounded-btn border-[1.5px] text-body font-extrabold ${on ? "border-primary-ink bg-mint text-primary-ink" : "border-line bg-card text-ink hover:bg-sunken"}`}>
                {peopleChipLabel(n)}
              </button>
            );
          })}
        </div>
        {chip === 6 ? (
          <div className="mt-2 max-w-[14rem]">
            <TextField label={W.peopleMore} inputMode="numeric" value={typed} placeholder="6"
              onChange={(e) => { const d = e.target.value.replace(/[^\d]/g, "").slice(0, 2); setTyped(d); set({ people: Math.max(6, peopleFromTyped(d) ?? 6) }); }} />
          </div>
        ) : null}
      </section>

      <section className={box}>
        <h2 className="text-body font-extrabold">{W.grain}</h2>
        <ChoiceCards label={W.grain} choices={GRAIN_CHOICES} value={answers.grain} onChange={(grain) => set({ grain })} />
      </section>

      <section className={box}>
        <h2 className="text-body font-extrabold">{W.food}</h2>
        <ChoiceCards label={W.food} choices={FOOD_CHOICES} value={answers.food} onChange={(food) => set({ food })} />
      </section>

      <section className={box}>
        <h2 className="text-body font-extrabold">{W.budget} <span className="text-small font-bold text-muted">{W.budgetOptional}</span></h2>
        <p className="text-caption text-muted">{W.budgetHint}</p>
        <div className="mt-2 max-w-xs">
          <TextField label={W.budgetLabel} inputMode="numeric" value={answers.budget} placeholder="4500" onChange={(e) => set({ budget: e.target.value.replace(/[^\d]/g, "").slice(0, 7) })} />
        </div>
      </section>

      <p className="rounded-[20px] bg-mint p-4 text-caption"><span className="font-extrabold text-primary-ink">{W.twoDayTitle}</span> · {W.twoDaySub}</p>
      {message ? <p className="text-caption font-semibold text-danger-ink" role="alert">{message}</p> : null}
      <Button onClick={make}>{W.make}</Button>
    </div>
  );
}
