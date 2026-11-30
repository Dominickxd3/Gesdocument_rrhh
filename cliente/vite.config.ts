import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// Datos públicos para el despliegue: el paquete privado puede aportar este JSON sin trasladar archivos .env.
const configPublica=fileURLToPath(new URL('./configuracion-publica.local.json',import.meta.url));
const configEnv=fileURLToPath(new URL('./.env.local',import.meta.url));
if(!existsSync(configEnv)&&existsSync(configPublica)) {
  const valores=JSON.parse(readFileSync(configPublica,'utf8')) as Record<string,unknown>;
  const permitidas=['VITE_REPRESENTANTE_LEGAL','VITE_DNI_REPRESENTANTE_LEGAL','VITE_GERENTE_ADMINISTRATIVO','VITE_DNI_GERENTE_ADMINISTRATIVO','VITE_PIE_DOCUMENTOS','VITE_GERENTE_GENERAL','VITE_DNI_GERENTE_GENERAL','VITE_RUC_EMPRESA','VITE_FIRMA_GERENTE_GENERAL','VITE_WHATSAPP_SISTEMAS','VITE_GOOGLE_CLIENT_ID'];
  for(const clave of permitidas)if(typeof valores[clave]==='string'&&process.env[clave]===undefined)process.env[clave]=String(valores[clave]);
}

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    // 127.0.0.1 (no "localhost"): el servidor escucha solo en IPv4 local.
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
});
