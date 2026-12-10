import { defineConfig, loadEnv } from 'vite';

// Environment values used by the browser are PUBLIC by design (Supabase URL + anon key, address of the Vercel API).
// Real secrets (service_role key, Anthropic / OpenAI / Zadarma / WhatsApp keys) are never read here: they live only in
// Vercel "Environment Variables" and Supabase "Secrets" and are used by api/ and edge-functions/.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    build: { outDir: 'dist', target: 'es2019', sourcemap: false, chunkSizeWarningLimit: 1500 },
    server: { port: 5173, open: false },
    // index.html uses %VITE_WA_API_BASE%
    define: {},
    envPrefix: 'VITE_',
  };
});
