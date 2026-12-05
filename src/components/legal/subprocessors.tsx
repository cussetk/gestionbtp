import { SUBPROCESSORS } from "@/lib/legal";

export function SubprocessorList() {
  return (
    <ul className="!list-none !pl-0 !space-y-3">
      {SUBPROCESSORS.map((s) => (
        <li key={s.name} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
          <p className="!mb-1 font-bold text-ink">
            {s.name} <span className="font-normal text-slate-600">: {s.role}</span>
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
            <dt className="text-slate-500">Lieu</dt>
            <dd>{s.where}</dd>
            <dt className="text-slate-500">Données</dt>
            <dd>{s.data}</dd>
            <dt className="text-slate-500">Garanties</dt>
            <dd>{s.safeguard}</dd>
          </dl>
        </li>
      ))}
    </ul>
  );
}
