// Crea la cuenta de Auth (si no existe) y la asigna a una organización.
// La clave secreta la provee Supabase en el entorno de la función; nunca llega al navegador.
import { createSupabaseContext } from 'npm:@supabase/server@1';

const ALLOWED_ORIGINS = ['https://fihnec.vercel.app', 'http://localhost:4200'];

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Vary': 'Origin'
  };
  if (origin && ALLOWED_ORIGINS.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default {
  async fetch(req: Request): Promise<Response> {
    const headers = corsHeaders(req.headers.get('origin'));
    const reply = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers });

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'POST') return reply(405, { message: 'Método no permitido.' });

    const { data: ctx, error: authError } = await createSupabaseContext(req, { auth: 'user' });
    if (authError || !ctx) return reply(401, { message: 'Inicia sesión de nuevo.' });

    // Se consulta con la sesión de quien llama, antes de usar privilegios.
    const { data: isGlobalAdmin, error: roleError } = await ctx.supabase.rpc('fihnec_es_admin_global');
    if (roleError) {
      console.error('No se pudo comprobar el rol', roleError.message);
      return reply(500, { message: 'No se pudo comprobar tu permiso.' });
    }
    if (isGlobalAdmin !== true) return reply(403, { message: 'Solo el administrador global puede crear usuarios.' });

    const body = await req.json().catch(() => null);
    const orgId = typeof body?.orgId === 'string' ? body.orgId : '';
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!UUID.test(orgId) || !EMAIL.test(email) || email.length > 254 || !name || name.length > 180) {
      return reply(400, { message: 'Revisa la organización, el correo y el nombre.' });
    }

    // Sin contraseña: la persona la define con "Recuperar contraseña".
    const { error: createError } = await ctx.supabaseAdmin.auth.admin.createUser({ email, email_confirm: true });
    const alreadyExists = createError?.code === 'email_exists';
    if (createError && !alreadyExists) {
      console.error('No se pudo crear la cuenta', createError.code);
      return reply(500, { message: 'No se pudo crear la cuenta.' });
    }

    // La función de base de datos vuelve a validar el permiso. Si falla, se puede reintentar.
    const { error: assignError } = await ctx.supabase.rpc('fihnec_asignar_usuario', {
      p_org_id: orgId,
      p_correo: email,
      p_nombre: name,
      p_activo: body.active !== false,
      p_es_admin: body.isAdmin === true,
      p_gestiona_membresia: body.manageMembers === true,
      p_gestiona_eventos: body.manageEvents === true
    });
    if (assignError) {
      console.error('No se pudo asignar la cuenta', assignError.message);
      return reply(500, { message: 'La cuenta existe, pero no se pudo asignar. Vuelve a intentarlo.' });
    }

    console.log('Usuario asignado', { orgId, created: !alreadyExists, by: ctx.userClaims?.id });
    return reply(200, { created: !alreadyExists });
  }
};
