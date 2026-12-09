"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import type { SettingDefinition } from "@/lib/settings/registry";
import type { EffectiveSetting } from "@/lib/settings/store";

import { GuardedDialog, useGuardedPost } from "./useGuardedPost";

interface Props {
  definitions: SettingDefinition[];
  effective: EffectiveSetting[];
  models: Array<{ identifier: string; name: string; provider: string }>;
  providers: string[];
}

const SOURCE_LABEL = { console: "Console", env: "Env", default: "Default" } as const;
const field =
  "w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[11px] text-[var(--color-foreground)]";
const btn =
  "rounded-full border border-[var(--color-border)] px-3 py-1.5 text-[10px] font-medium text-[var(--color-foreground)] hover:bg-[var(--color-surface-soft)] disabled:opacity-40";

export default function SettingsForm({ definitions, effective, models, providers }: Props) {
  const groups = useMemo(() => {
    const map = new Map<string, SettingDefinition[]>();
    for (const d of definitions) map.set(d.group, [...(map.get(d.group) ?? []), d]);
    return [...map.entries()];
  }, [definitions]);
  const byKey = new Map(effective.map((e) => [e.key, e]));

  return (
    <div className="space-y-5">
      {groups.map(([group, defs]) => (
        <section key={group} className="overflow-hidden rounded-[22px] border border-[var(--color-border)] bg-[var(--color-surface)]">
          <h2 className="border-b border-[var(--color-border)] px-4 py-3 font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--color-foreground-muted)]">
            {group}
          </h2>
          <ul>
            {defs.map((def) => (
              <SettingRow key={def.key} def={def} current={byKey.get(def.key)!} models={models} providers={providers} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function SettingRow({
  def,
  current,
  models,
  providers,
}: {
  def: SettingDefinition;
  current: EffectiveSetting;
  models: Props["models"];
  providers: string[];
}) {
  const router = useRouter();
  const initial = current.source === "default" ? "" : current.value;
  const [value, setValue] = useState(initial);
  const guarded = useGuardedPost("/admin/api/settings", () => router.refresh());
  const inputId = `setting-${def.key}`;

  let control: React.ReactNode;
  if (def.type === "enum") {
    control = (
      <select id={inputId} className={field} value={value} onChange={(e) => setValue(e.target.value)}>
        {value === "" && <option value="">Default ({def.defaultLabel})</option>}
        {def.options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    );
  } else if (def.type === "number") {
    control = (
      <input id={inputId} type="number" className={field} min={def.min} max={def.max} step={def.step} value={value} placeholder={def.defaultLabel} onChange={(e) => setValue(e.target.value)} />
    );
  } else if (def.type === "model") {
    control = (
      <select id={inputId} className={field} value={value} onChange={(e) => setValue(e.target.value)}>
        {value === "" && <option value="">Not set</option>}
        {models.map((m) => (
          <option key={m.identifier} value={m.identifier}>{m.name} ({m.provider})</option>
        ))}
      </select>
    );
  } else {
    const hint = def.type === "providers" ? providers.join(", ") : "provider/model or model, comma-separated";
    control = <input id={inputId} className={`${field} font-mono`} value={value} placeholder={hint} onChange={(e) => setValue(e.target.value)} />;
  }

  const dirty = value !== initial && value !== "";
  const levelClass =
    def.sensitivity === "dangerous" ? "bg-red-500/15 text-red-600" : def.sensitivity === "sensitive" ? "bg-amber-500/15 text-amber-700" : "";

  return (
    <li className="grid gap-3 border-t border-[var(--color-border)] px-4 py-4 first:border-t-0 md:grid-cols-[1fr_260px]">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={inputId} className="text-[12px] font-medium">{def.label}</label>
          <code className="font-mono text-[9px] text-[var(--color-foreground-muted)]">{def.key}</code>
          {def.sensitivity !== "normal" && (
            <span className={`rounded-full px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.1em] ${levelClass}`}>{def.sensitivity}</span>
          )}
        </div>
        <p className="mt-1 text-[10px] leading-5 text-[var(--color-foreground-secondary)]">{def.description}</p>
        <p className="mt-1 text-[10px] text-[var(--color-foreground-muted)]">
          Now: <strong className="text-[var(--color-foreground)]">{current.value}</strong> · from {SOURCE_LABEL[current.source]}
          {current.source === "console" && current.envValue !== null ? ` (env: ${current.envValue})` : ""}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        {control}
        <div className="flex gap-2">
          <button type="button" className={btn} disabled={!dirty || guarded.phase.kind === "busy"} onClick={() => void guarded.send({ key: def.key, value })}>
            Save
          </button>
          <button
            type="button"
            className={btn}
            disabled={current.source !== "console" || guarded.phase.kind === "busy"}
            onClick={() => void guarded.send({ key: def.key, reset: true })}
          >
            Reset to env/default
          </button>
        </div>
        {guarded.phase.kind === "done" && <p role="status" className="text-[10px] text-[var(--color-success)]">Saved.</p>}
        <GuardedDialog guarded={guarded} title={`Change ${def.label}?`} />
      </div>
    </li>
  );
}
