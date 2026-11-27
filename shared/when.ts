// When does a form field apply? A tiny condition language shared by the server and the kiosk,
// readable enough for the admin to edit:
//
//   request_type=update
//   purpose=enrolment OR update_items has address
//   basis=document AND purpose!=update
//
// "has" checks a multi-select answer (stored as "a,b,c"). AND binds tighter than OR.
// An empty or missing condition always applies.

type Values = Record<string, { value: string } | string | undefined>;

function valueOf(values: Values, field: string): string {
  const v = values[field];
  return typeof v === 'string' ? v : (v?.value ?? '');
}

function atom(expr: string, values: Values): boolean {
  let m = /^\s*([a-z0-9_]+)\s+has\s+([a-z0-9_]+)\s*$/i.exec(expr);
  if (m) return valueOf(values, m[1]!).split(',').map((s) => s.trim()).includes(m[2]!);
  m = /^\s*([a-z0-9_]+)\s*!=\s*([a-z0-9_]+)\s*$/i.exec(expr);
  if (m) return valueOf(values, m[1]!) !== m[2];
  m = /^\s*([a-z0-9_]+)\s*=\s*([a-z0-9_]+)\s*$/i.exec(expr);
  if (m) return valueOf(values, m[1]!) === m[2];
  return true; // unreadable condition: don't hide the field
}

export function evalWhen(when: string | undefined, values: Values): boolean {
  if (!when || !when.trim()) return true;
  return when.split(/\s+OR\s+/i).some((term) => term.split(/\s+AND\s+/i).every((a) => atom(a, values)));
}

/** Field ids a condition refers to (for checking a template). */
export function whenFields(when: string | undefined): string[] {
  if (!when) return [];
  return [...when.matchAll(/([a-z0-9_]+)\s*(?:!?=|\s+has\s+)/gi)].map((m) => m[1]!);
}

/** Syntax check for the admin editor. Returns an error message or null. */
export function checkWhen(when: string | undefined): string | null {
  if (!when || !when.trim()) return null;
  for (const term of when.split(/\s+OR\s+/i)) {
    for (const a of term.split(/\s+AND\s+/i)) {
      if (!/^\s*[a-z0-9_]+\s*(=|!=|\s+has\s+)\s*[a-z0-9_]+\s*$/i.test(a)) return `Can't read "${a.trim()}". Use field=value, field!=value or field has value, joined with AND / OR.`;
    }
  }
  return null;
}
