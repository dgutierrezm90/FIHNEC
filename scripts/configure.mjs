import { writeFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

for (const file of ['.env.local', '.env']) {
  try {
    loadEnvFile(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

const supabaseUrl = process.env.SUPABASE_URL || 'https://flcirvwrxgywgrjxfhqo.supabase.co';
const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_SPd107Swq1Kaqd-ceojZMQ_hyn4sGDY';
if (!supabaseKey.startsWith('sb_publishable_')) {
  throw new Error('Configura únicamente una clave publicable de Supabase (sb_publishable_).');
}
if (new URL(supabaseUrl).protocol !== 'https:') {
  throw new Error('SUPABASE_URL debe usar HTTPS.');
}

const primeLicense = process.env.PRIMEUI_LICENSE_KEY || '';
if (process.env.VERCEL === '1' && !primeLicense) {
  throw new Error('Configura PRIMEUI_LICENSE_KEY en Vercel para publicar con PrimeNG 22.');
}
const config = { supabaseUrl, supabaseKey, primeLicense };
writeFileSync(new URL('../src/app/runtime-config.ts', import.meta.url),
  'export const runtimeConfig = ' + JSON.stringify(config, null, 2) + ' as const;\n');
