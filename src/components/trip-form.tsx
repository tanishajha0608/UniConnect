"use client";

import { useState } from "react";
import { createTrip } from "@/app/actions";
import { ActionForm, SubmitButton } from "./forms";
import { PlacePicker } from "./place-picker";
import { Field, inputClass } from "./ui";

type Preset = { id: string; name: string; group: string };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function TripForm({ presets, groups, today, searchEnabled }: { presets: Preset[]; groups: readonly string[]; today: string; searchEnabled: boolean }) {
  const [role, setRole] = useState<"rider" | "driver">("rider");
  const [repeat, setRepeat] = useState(false);
  const picker = { presets, groups, searchEnabled };

  return (
    <ActionForm action={createTrip}>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-800 dark:text-slate-200">How are you getting there?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["rider", "I need a ride", "Split an Uber or Lyft with others."],
              ["driver", "I'm driving", "Offer empty seats. Riders chip in for gas and tolls."],
            ] as const
          ).map(([value, title, hint]) => (
            <label key={value} className={`cursor-pointer rounded-lg border p-3 text-sm ${role === value ? "border-blue-600 bg-blue-50 dark:bg-blue-950" : "border-slate-300 dark:border-slate-600"}`}>
              <input type="radio" name="role" value={value} checked={role === value} onChange={() => setRole(value)} className="sr-only" />
              <span className="block font-medium">{title}</span>
              <span className="block text-xs text-slate-600 dark:text-slate-300">{hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Leaving from"><PlacePicker name="origin" defaultValue="ucr-bell-tower" {...picker} /></Field>
        <Field label="Going to"><PlacePicker name="destination" defaultValue="ont" {...picker} /></Field>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="repeat" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
        Repeat every week
      </label>

      {repeat ? (
        <div className="space-y-3">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1 text-sm font-medium text-slate-800 dark:text-slate-200">On these days</legend>
            {DAYS.map((d, i) => (
              <label key={d} className="flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-sm dark:border-slate-600">
                <input type="checkbox" name="weekday" value={i} defaultChecked={i === 5} /> {d}
              </label>
            ))}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Earliest leave time"><input type="time" name="from" required defaultValue="15:00" className={inputClass} /></Field>
            <Field label="Latest leave time"><input type="time" name="to" required defaultValue="17:00" className={inputClass} /></Field>
            <Field label="Until (optional)" hint="Up to 4 months if left empty."><input type="date" name="until" min={today} className={inputClass} /></Field>
          </div>
          <p className="text-xs text-slate-500">We post each trip a week ahead so others can match with it. Cancel a single week from its trip page.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Date"><input type="date" name="date" min={today} defaultValue={today} required className={inputClass} /></Field>
          <Field label="Earliest leave time"><input type="time" name="from" required defaultValue="09:00" className={inputClass} /></Field>
          <Field label="Latest leave time" hint="A wider window finds more matches."><input type="time" name="to" required defaultValue="11:00" className={inputClass} /></Field>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={role === "driver" ? "People already in your car, including you" : "People in your group"}>
          <select name="riders" defaultValue="1" className={inputClass}>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n === 1 ? "Just me" : `${n} people`}</option>)}
          </select>
        </Field>
        {role === "driver" ? (
          <Field label="Open seats" hint="Seats you can offer other students.">
            <select name="seats" defaultValue="3" className={inputClass}>
              {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
        ) : (
          <Field label="Luggage">
            <select name="luggage" defaultValue="none" className={inputClass}>
              <option value="none">None or a backpack</option>
              <option value="carry-on">Carry-on</option>
              <option value="checked">Checked bag</option>
            </select>
          </Field>
        )}
      </div>
      {role === "driver" && <input type="hidden" name="luggage" value="none" />}
      <Field label="Note (optional)" hint="For example your flight time or terminal. Don't include your room number.">
        <textarea name="note" maxLength={280} rows={2} className={inputClass} />
      </Field>
      <SubmitButton>Post and find matches</SubmitButton>
    </ActionForm>
  );
}
