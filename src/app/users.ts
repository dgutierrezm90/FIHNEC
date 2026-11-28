import { Component, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Access, Database, errorText, Organization } from './data';

interface Profile { usuario: string; nombre: string; correo: string }

function emptyForm() {
  return { email: '', name: '', active: true, isAdmin: false, manageMembers: false, manageEvents: false, create: false };
}

@Component({
  selector: 'fihnec-users',
  imports: [FormsModule, ButtonDirective, InputText],
  template: `
    @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
    @if (notice()) { <p class="alert success" role="status">{{notice()}}</p> }
    @if (loading()) {
      <p class="alert" role="status">Cargando usuarios…</p>
    } @else if (!loaded()) {
      <button pButton type="button" (click)="load()">Reintentar</button>
    } @else {
      @if (canManage()) {
        <form class="surface form-grid" (ngSubmit)="save()" #userForm="ngForm">
          <h2 class="full">{{editing() ? 'Editar permisos' : 'Asignar usuario'}}</h2>
          <label>Correo electrónico
            <input pInputText type="email" name="email" [(ngModel)]="form.email" [readonly]="editing()" maxlength="254" email required autocomplete="off">
          </label>
          <label>Nombre
            <input pInputText name="fullName" [(ngModel)]="form.name" maxlength="180" [required]="form.create" autocomplete="off">
          </label>
          <label class="check"><input type="checkbox" name="active" [(ngModel)]="form.active"> Acceso activo</label>
          <label class="check"><input type="checkbox" name="isAdmin" [(ngModel)]="form.isAdmin"> Administrador de la organización</label>
          <label class="check"><input type="checkbox" name="manageMembers" [(ngModel)]="form.manageMembers"> Membresía (incluye eventos)</label>
          <label class="check"><input type="checkbox" name="manageEvents" [(ngModel)]="form.manageEvents"> Eventos especiales</label>
          @if (!editing()) {
            <label class="check full"><input type="checkbox" name="create" [(ngModel)]="form.create"> Crear la cuenta si no existe</label>
          }
          <p class="muted full">Una cuenta nueva no tiene contraseña: la persona la define con «Recuperar contraseña».</p>
          <div class="actions full">
            <button pButton type="submit" [disabled]="busy() || userForm.invalid">{{busy() ? 'Guardando…' : 'Guardar usuario'}}</button>
            @if (editing()) { <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="reset()">Cancelar</button> }
          </div>
        </form>
      } @else {
        <div class="surface"><h2>Usuarios asignados</h2>
          <p class="muted">Las altas y cambios de permisos los realiza el administrador global.</p>
        </div>
      }
      <ul class="mobile-rows admin-list">
        @for (row of accounts(); track row.usuario) {
          <li><div><strong>{{profile(row.usuario)?.nombre || 'Usuario'}}</strong><p class="muted">{{profile(row.usuario)?.correo}}</p></div>
            <div class="actions">
              <span class="status" [class.good]="row.activo">{{row.activo ? 'Activo' : 'Inactivo'}}</span>
              @if (row.es_admin) { <span class="status">Administrador</span> }
              @if (row.gestiona_membresia) { <span class="status">Membresía</span> }
              @if (row.gestiona_eventos || row.gestiona_membresia) { <span class="status">Eventos</span> }
              @if (canManage() && profile(row.usuario)) {
                <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="edit(row)">Editar</button>
              }
            </div>
          </li>
        } @empty { <li class="muted">No hay usuarios asignados.</li> }
      </ul>
    }
  `
})
export class Users implements OnInit {
  private readonly db = inject(Database);
  readonly org = input.required<Organization>();
  readonly accounts = signal<Access[]>([]);
  readonly profiles = signal<Profile[]>([]);
  readonly canManage = signal(false);
  readonly editing = signal(false);
  readonly busy = signal(false);
  readonly loading = signal(true);
  readonly loaded = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  form = emptyForm();

  ngOnInit() { void this.load(); }

  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [global] = await Promise.all([this.db.isGlobalAdmin(), this.refresh()]);
      this.canManage.set(global);
      this.loaded.set(true);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }

  profile(id: string) { return this.profiles().find(profile => profile.usuario === id); }

  edit(row: Access) {
    const profile = this.profile(row.usuario);
    if (!profile) return;
    this.form = {
      email: profile.correo, name: profile.nombre, active: row.activo, isAdmin: row.es_admin,
      manageMembers: row.gestiona_membresia, manageEvents: row.gestiona_eventos, create: false
    };
    this.editing.set(true);
    this.error.set('');
    this.notice.set('');
  }

  reset() {
    this.editing.set(false);
    this.form = emptyForm();
  }

  async save() {
    if (this.busy() || !this.canManage()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const { create, ...values } = this.form;
      const assignment = { orgId: this.org().org_id, ...values, email: values.email.trim(), name: values.name.trim() };
      let message = 'Usuario guardado.';
      if (create) {
        if (!assignment.name) throw new Error('Indica el nombre de la persona.');
        const { created } = await this.db.createUser(assignment);
        message = created
          ? 'Cuenta creada y asignada. Pide a la persona que use «Recuperar contraseña».'
          : 'La cuenta ya existía y quedó asignada.';
      } else {
        await this.db.assignUser(assignment);
      }
      this.reset();
      this.notice.set(message);
      await this.refresh();
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.busy.set(false); }
  }

  private async refresh() {
    const [accounts, profiles] = await Promise.all([
      this.db.rows<Access>('sys_usuario_org', { org_id: this.org().org_id }, ['usuario']),
      this.db.rows<Profile>('sys_usuario', {}, ['usuario'])
    ]);
    this.accounts.set(accounts);
    this.profiles.set(profiles);
  }
}
