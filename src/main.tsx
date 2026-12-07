import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import { aplicarMarca } from './lib/tema'

// Colores, título e ícono del negocio (desde src/config.ts)
aplicarMarca()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
