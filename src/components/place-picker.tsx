"use client";

import { useEffect, useRef, useState } from "react";
import { inputClass } from "./ui";

type Preset = { id: string; name: string; group: string };
type Suggestion = { placeId: string; main: string; secondary: string };

const SEARCH = "__search";
const newToken = () => crypto.randomUUID().replace(/-/g, "");

/**
 * Pick a preset campus spot or destination, or (when Google Places is set up)
 * search any Southern California address. Submits `name` as a preset id or
 * "g:<place id>", plus `${name}Label` and `${name}Session` for the server lookup.
 */
export function PlacePicker({
  name,
  defaultValue,
  presets,
  groups,
  searchEnabled,
}: {
  name: string;
  defaultValue: string;
  presets: Preset[];
  groups: readonly string[];
  searchEnabled: boolean;
}) {
  const [mode, setMode] = useState<"preset" | "search">("preset");
  const [preset, setPreset] = useState(defaultValue);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Suggestion[]>([]);
  const [picked, setPicked] = useState<Suggestion | null>(null);
  const [error, setError] = useState("");
  const [session, setSession] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (mode !== "search" || picked || query.trim().length < 3) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const res = await fetch(`/api/places/autocomplete?q=${encodeURIComponent(query)}&session=${session}`);
      if (!res.ok) {
        setError(res.status === 429 ? "Too many searches. Wait a moment." : "Search isn't working right now. Pick from the list instead.");
        return;
      }
      setError("");
      setResults((await res.json()).suggestions ?? []);
    }, 300);
    return () => clearTimeout(timer.current);
  }, [query, mode, picked, session]);

  const value = mode === "preset" ? preset : picked ? `g:${picked.placeId}` : "";

  return (
    <div className="space-y-2">
      <input type="hidden" name={name} value={value} />
      <input type="hidden" name={`${name}Label`} value={picked?.main ?? ""} />
      <input type="hidden" name={`${name}Session`} value={mode === "search" ? session : ""} />
      <select
        value={mode === "search" ? SEARCH : preset}
        onChange={(e) => {
          if (e.target.value === SEARCH) {
            setMode("search");
            setSession(newToken());
          } else {
            setMode("preset");
            setPreset(e.target.value);
          }
        }}
        className={inputClass}
        aria-label={`${name === "origin" ? "Pickup" : "Destination"} place`}
      >
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {presets.filter((p) => p.group === g).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </optgroup>
        ))}
        {searchEnabled && <option value={SEARCH}>Search another address…</option>}
      </select>
      {mode === "search" && (
        <div className="relative">
          {picked ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-sm dark:border-blue-800 dark:bg-blue-950">
              <span>
                <strong>{picked.main}</strong> <span className="text-slate-500">{picked.secondary}</span>
              </span>
              <button
                type="button"
                className="text-xs text-blue-700 underline dark:text-blue-300"
                onClick={() => {
                  setPicked(null);
                  setQuery("");
                  setSession(newToken());
                }}
              >
                Change
              </button>
            </div>
          ) : (
            <>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type an address or place"
                className={inputClass}
                autoComplete="off"
                required
                aria-label="Search for an address"
              />
              {results.length > 0 && query.trim().length >= 3 && (
                <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  {results.map((r) => (
                    <li key={r.placeId}>
                      <button
                        type="button"
                        onClick={() => {
                          setPicked(r);
                          setResults([]);
                        }}
                        className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <span className="font-medium">{r.main}</span> <span className="text-slate-500">{r.secondary}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <p className="mt-1 text-xs text-slate-500">Others only see the area for home addresses, never the street address, until you&apos;re matched.</p>
          {error && <p className="text-xs text-red-700">{error}</p>}
        </div>
      )}
    </div>
  );
}
