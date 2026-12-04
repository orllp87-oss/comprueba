import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Configuración de Vite (el servidor de desarrollo y el empaquetador).
// No necesitas cambiar nada aquí.
export default defineConfig({
  plugins: [react(), tailwindcss()],
})
