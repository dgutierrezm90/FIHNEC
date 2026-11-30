// Copia local (IndexedDB) y cola de cambios para trabajar sin conexión.

export type Row = Record<string, unknown>;
export type Match = Record<string, string | number | boolean>;
export interface Marks { asiste: boolean; cena: boolean; primera_vez: boolean }

// Solo estas tablas se guardan en el equipo, con su llave.
export const KEYS: Record<string, string[]> = {
  sys_usuario_org: ['usuario', 'org_id'],
  organizacion: ['org_id'],
  persona: ['org_id', 'persona_id'],
  miembro_org: ['org_id', 'miembro_id'],
  evento: ['org_id', 'id_evento'],
  miembro_asistencia: ['org_id', 'id_evento', 'persona_id'],
  evento_inscrito: ['org_id', 'id_evento', 'inscrito_id'],
  evento_participante: ['org_id', 'id_evento', 'funcion'],
  visita_servicio: ['org_id', 'id_evento'],
  visita_persona: ['org_id', 'id_evento', 'numero_persona'],
  visita_funcion: ['org_id', 'id_evento', 'funcion']
};

export type NewChange = { label: string } & (
  | { kind: 'persona'; row: { org_id: string; persona_id: string; nombre: string; celular: string | null } }
  | { kind: 'asistencia'; key: { org_id: string; id_evento: string; persona_id: string }; before: Marks | null; values: Marks }
  | { kind: 'ingreso'; key: { org_id: string; id_evento: string; inscrito_id: string }; before: string | null; value: string | null }
);
export type Change = NewChange & { id: number; user: string; error?: string };

export const TABLE_OF = { persona: 'persona', asistencia: 'miembro_asistencia', ingreso: 'evento_inscrito' } as const;

// El servidor aceptaría el cambio solo si una persona decide qué hacer.
export class ReviewError extends Error {}

export function isTransient(error: unknown) {
  const { message = '', code } = (error ?? {}) as { message?: string; code?: unknown };
  return /failed to fetch|networkerror|load failed|abort|timeout|sin conexión|jwt/i.test(message) ||
    (typeof code === 'string' && /^PGRST00/.test(code));
}

export function isRejected(error: unknown) {
  if (error instanceof ReviewError) return true;
  const code = (error as { code?: unknown } | null)?.code;
  return !isTransient(error) && typeof code === 'string' && /^(22|23|42|P0)/.test(code);
}

export function withTimeout<T>(work: PromiseLike<T>, ms = 8000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    work.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
}

// Mezcla de tres vías: solo se aplica lo que este equipo cambió; lo demás queda como está en el servidor.
export function mergeMarks(before: Marks | null, mine: Marks, current: Marks): Marks {
  const merged = { asiste: current.asiste, cena: current.cena, primera_vez: current.primera_vez };
  const changed = (field: keyof Marks) => mine[field] !== (before?.[field] ?? false);
  for (const field of ['asiste', 'cena', 'primera_vez'] as const) if (changed(field)) merged[field] = mine[field];
  if ((changed('cena') && mine.cena) || (changed('primera_vez') && mine.primera_vez)) merged.asiste = true;
  if (!merged.asiste) { merged.cena = false; merged.primera_vez = false; }
  return merged;
}

const matches = (row: Row, filters: Match) => Object.entries(filters).every(([key, value]) => row[key] === value);
const sameRow = (table: string, a: Row, b: Row) => KEYS[table].every(key => a[key] === b[key]);

// Muestra lo que está en la cola como si ya estuviera guardado.
export function overlay(table: string, rows: Row[], changes: Change[], filters: Match, order: string[], ascending: boolean): Row[] {
  const list = [...rows];
  let touched = false;
  for (const change of changes) {
    if (change.error || TABLE_OF[change.kind] !== table) continue;
    const target: Row = change.kind === 'persona' ? change.row : change.key;
    const index = list.findIndex(row => sameRow(table, row, target));
    if (change.kind === 'persona') {
      if (index < 0) list.push({ ...change.row });
    } else if (change.kind === 'asistencia') {
      if (index < 0) list.push({ ...change.key, ...change.values });
      else list[index] = { ...list[index], ...mergeMarks(change.before, change.values, list[index] as unknown as Marks) };
    } else if (index >= 0) {
      list[index] = { ...list[index], ingreso_at: change.value, asiste: !!change.value };
    }
    touched = true;
  }
  if (!touched) return list;
  const compare = (a: unknown, b: unknown) => typeof a === 'number' && typeof b === 'number'
    ? a - b : String(a ?? '').localeCompare(String(b ?? ''), 'es');
  return list.filter(row => matches(row, filters)).sort((a, b) => {
    for (const key of order) {
      const difference = compare(a[key], b[key]);
      if (difference) return ascending ? difference : -difference;
    }
    return 0;
  });
}

/* ---------- IndexedDB ---------- */

let opening: Promise<IDBDatabase> | undefined;

function open() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('fihnec', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('datos');
      request.result.createObjectStore('cola', { keyPath: 'id', autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opening = undefined; reject(request.error); };
  });
}

// Se resuelve cuando la transacción terminó, es decir, cuando ya quedó escrito.
async function transaction<T>(store: 'datos' | 'cola', mode: IDBTransactionMode,
  work: (target: IDBObjectStore) => IDBRequest | void): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const current = db.transaction(store, mode);
    const request = work(current.objectStore(store));
    current.oncomplete = () => resolve((request ? request.result : undefined) as T);
    current.onerror = current.onabort = () => reject(current.error ?? new Error('No se pudo guardar en este equipo.'));
  });
}

export const readValue = <T>(key: string) => transaction<T | undefined>('datos', 'readonly', store => store.get(key));
export const writeValue = (key: string, value: unknown) => transaction<void>('datos', 'readwrite', store => { store.put(value, key); });

interface Cached { rows: Row[]; scopes: Match[] }

function modify(key: string, change: (saved: Cached | undefined) => Cached | undefined) {
  return transaction<void>('datos', 'readwrite', store => {
    const request = store.get(key);
    request.onsuccess = () => {
      const next = change(request.result as Cached | undefined);
      if (next) store.put(next, key);
    };
  });
}

// Reemplaza lo guardado para esos filtros por la respuesta del servidor.
export function remember(user: string, table: string, filters: Match, rows: Row[]) {
  return modify(user + '|' + table, saved => ({
    rows: [...(saved?.rows ?? []).filter(row => !matches(row, filters) && !rows.some(item => sameRow(table, item, row))), ...rows],
    scopes: [...(saved?.scopes ?? []).filter(scope => !matches(scope, filters)), filters]
  }));
}

// undefined: esa consulta nunca se descargó (distinto de "no hay filas").
export async function recall(user: string, table: string, filters: Match, order: string[], ascending: boolean) {
  const saved = await readValue<Cached>(user + '|' + table);
  if (!saved?.scopes.some(scope => Object.entries(scope).every(([key, value]) => filters[key] === value))) return undefined;
  const rows = saved.rows.filter(row => matches(row, filters));
  return rows.sort((a, b) => {
    for (const key of order) {
      const x = a[key], y = b[key];
      const difference = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), 'es');
      if (difference) return ascending ? difference : -difference;
    }
    return 0;
  });
}

export function keepRow(user: string, table: string, row: Row) {
  return modify(user + '|' + table, saved => saved && ({
    ...saved, rows: [...saved.rows.filter(item => !sameRow(table, item, row)), row]
  }));
}

export async function queued(user: string) {
  const all = await transaction<Change[]>('cola', 'readonly', store => store.getAll());
  return all.filter(change => change.user === user);
}
export const enqueue = (change: NewChange & { user: string }) => transaction<number>('cola', 'readwrite', store => store.add(change));
export const putChange = (change: Change) => transaction<void>('cola', 'readwrite', store => { store.put(change); });
export const dropChange = (id: number) => transaction<void>('cola', 'readwrite', store => { store.delete(id); });

// Al salir se borra la copia de datos; la cola se conserva para no perder cambios.
export function forget(user: string) {
  return transaction<void>('datos', 'readwrite', store => { store.delete(IDBKeyRange.bound(user + '|', user + '|￿')); });
}
