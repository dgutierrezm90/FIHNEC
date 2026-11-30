import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { Database, errorText, result } from './data';
import { Change, dropChange, enqueue, forget, isRejected, keepRow, Marks, mergeMarks, NewChange, putChange, queued,
  readValue, ReviewError, Row, TABLE_OF, withTimeout, writeValue } from './local';

@Injectable({ providedIn: 'root' })
export class Sync {
  private readonly db = inject(Database);
  readonly online = signal(navigator.onLine);
  readonly queue = signal<Change[]>([]);
  readonly pending = computed(() => this.queue().filter(change => !change.error));
  readonly review = computed(() => this.queue().filter(change => change.error));
  readonly sending = signal(false);
  // Sube cuando el servidor rechaza algo, para que la pantalla vuelva a leer los datos.
  readonly rejections = signal(0);
  private readonly userId = computed(() => this.db.session()?.user.id ?? '');

  constructor() {
    const connection = () => { this.online.set(navigator.onLine); void this.flush(); };
    window.addEventListener('online', connection);
    window.addEventListener('offline', connection);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) connection(); });
    // La señal puede volver sin que el navegador avise.
    setInterval(() => { if (this.pending().length) void this.flush(); }, 20_000);
    effect(() => { this.userId(); void this.refresh().then(() => this.flush()); });
  }

  // Con conexión se guarda de inmediato; si no, queda en la cola de este equipo.
  async record(change: NewChange): Promise<Row> {
    const user = this.userId();
    if (!user) throw new Error('Vuelve a iniciar sesión.');
    await this.refresh();
    if (navigator.onLine && !this.pending().length && !this.db.waiting()) {
      try {
        const saved = await withTimeout(this.send(change));
        await keepRow(user, TABLE_OF[change.kind], saved).catch(() => undefined);
        return saved;
      } catch (error) {
        if (isRejected(error)) throw error;
        this.db.missed();
      }
    }
    await enqueue({ ...change, user });
    await this.refresh();
    void this.flush();
    if (change.kind === 'persona') return change.row;
    if (change.kind === 'asistencia') return { ...change.key, ...change.values };
    return { ...change.key, ingreso_at: change.value, asiste: !!change.value };
  }

  async flush() {
    const user = this.userId();
    if (!user || !navigator.onLine || this.sending()) return;
    this.sending.set(true);
    try {
      const run = async () => {
        const waiting = (await queued(user)).filter(change => !change.error);
        if (!waiting.length) return;
        // Sin sesión vigente el servidor respondería "sin permiso" y el cambio parecería rechazado.
        const { data } = await withTimeout(this.db.client.auth.getSession());
        if (data.session?.user.id !== user) return;
        for (const change of waiting) {
          try {
            const saved = await withTimeout(this.send(change), 20_000);
            await keepRow(user, TABLE_OF[change.kind], saved);
            await dropChange(change.id);
            this.db.reached();
          } catch (error) {
            if (!isRejected(error)) { this.db.missed(); break; }
            await putChange({ ...change, error: errorText(error) });
            this.rejections.update(count => count + 1);
          }
          await this.refresh();
        }
      };
      // Evita que dos pestañas envíen a la vez.
      if (navigator.locks) await navigator.locks.request('fihnec-sync', run);
      else await run();
    } catch { /* Se intenta de nuevo más tarde; los cambios siguen en la cola. */ }
    finally {
      this.sending.set(false);
      await this.refresh();
    }
  }

  async retry(change: Change) {
    const { error: _, ...rest } = change;
    await putChange(rest as Change);
    await this.refresh();
    await this.flush();
  }

  async discard(change: Change) {
    await dropChange(change.id);
    await this.refresh();
    this.rejections.update(count => count + 1);
  }

  // Descarga lo necesario para usar asistencia e ingreso sin conexión.
  async prepare(orgId: string, includeEvents: boolean) {
    const user = this.userId();
    if (!navigator.onLine) throw new Error('Necesitas internet para preparar el equipo.');
    const org = { org_id: orgId };
    const tables: [string, string[]][] = [
      ['persona', ['persona_id']], ['miembro_org', ['miembro_id']], ['evento', ['id_evento']],
      ['miembro_asistencia', ['id_evento', 'persona_id']], ['visita_servicio', ['id_evento']],
      ['visita_persona', ['id_evento', 'numero_persona']], ['visita_funcion', ['id_evento', 'funcion']],
      ...(includeEvents ? [['evento_inscrito', ['id_evento', 'inscrito_id']], ['evento_participante', ['id_evento', 'funcion']]] as [string, string[]][] : [])
    ];
    await this.db.organizations(undefined, true);
    await this.db.organizationCatalog();
    for (const [table, order] of tables) await this.db.rows(table, org, order, true, true);
    const when = new Date().toISOString();
    await writeValue(user + '|preparado|' + orgId, when);
    // Pide al navegador que no borre estos datos para liberar espacio.
    await navigator.storage?.persist?.().catch(() => false);
    return when;
  }

  preparedAt(orgId: string) {
    return readValue<string>(this.userId() + '|preparado|' + orgId).catch(() => undefined);
  }

  // Devuelve false si la persona prefiere no salir.
  async logout(): Promise<boolean> {
    const user = this.userId();
    await this.refresh();
    const waiting = this.queue().length;
    if (waiting && !window.confirm(`Hay ${waiting} cambios sin enviar. Se conservan en este equipo y se envían cuando vuelvas a entrar con tu cuenta. ¿Salir?`)) return false;
    const { error } = await this.db.client.auth.signOut({ scope: 'local' });
    if (error) throw error;
    await forget(user).catch(() => undefined);
    return true;
  }

  private async refresh() {
    const user = this.userId();
    this.queue.set(user ? await queued(user).catch(() => []) : []);
  }

  // Cada envío puede repetirse sin duplicar nada.
  private async send(change: NewChange): Promise<Row> {
    const client = this.db.client;
    if (change.kind === 'persona') {
      const { error } = await client.from('fihnec_persona').insert(change.row);
      if (error && error.code !== '23505') throw error;
      return change.row;
    }
    const table = 'fihnec_' + TABLE_OF[change.kind];
    const read = () => result<Row | null>(client.from(table).select('*').match(change.key).maybeSingle());
    if (change.kind === 'ingreso') {
      const current = await read();
      if (!current) throw new ReviewError('La inscripción ya no existe.');
      const saved = current['ingreso_at'] as string | null;
      // Si ya figura como ingresada, se respeta la primera hora registrada.
      if (!saved === !change.value) return current;
      if (!change.value && Date.parse(saved!) !== Date.parse(change.before ?? '')) {
        throw new ReviewError('Otro equipo cambió este ingreso.');
      }
      return result<Row>(client.from(table).update({ ingreso_at: change.value }).match(change.key).select().single());
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await read();
      if (!current) {
        const { data, error } = await client.from(table).insert({ ...change.key, ...change.values }).select().single();
        if (!error) return data as Row;
        if (error.code !== '23505') throw error;
        continue;
      }
      const now = current as unknown as Marks;
      const merged = mergeMarks(change.before, change.values, now);
      if (merged.asiste === now.asiste && merged.cena === now.cena && merged.primera_vez === now.primera_vez) return current;
      const updated = await result<Row | null>(client.from(table).update(merged)
        .match({ ...change.key, asiste: now.asiste, cena: now.cena, primera_vez: now.primera_vez }).select().maybeSingle());
      if (updated) return updated;
    }
    throw new ReviewError('Otro equipo está cambiando esta asistencia. Revísala y vuelve a intentar.');
  }
}
