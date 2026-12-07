import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { admin, entrar, funcion, USUARIOS, zernioFalso, type Sesion } from './ayuda'
import { RESPUESTA_IA } from './zernio-falso'

/**
 * IA del chat y llaves secretas (PRD 5.3 y 13):
 *  - si la IA no está configurada o falla, la función responde con un aviso claro;
 *  - las llaves de Zernio y de la IA no aparecen en ningún archivo del navegador.
 */
let agente: Sesion

beforeAll(async () => {
  agente = await entrar(USUARIOS.agente1)
})

describe('función ia-conversacion', () => {
  it('estado y probar: dicen si la llave está guardada y si funciona, sin devolverla nunca', async () => {
    const estado = await funcion(agente, 'ia-conversacion', { accion: 'estado' })
    expect(estado.estado).toBe(200)
    expect(estado.cuerpo).toEqual({ llave_configurada: true, proveedor: 'anthropic', audios: true })

    // Probar consume saldo: solo quien administra el negocio (el Dueño)
    const dueno = await entrar(USUARIOS.dueno)
    expect((await funcion(agente, 'ia-conversacion', { accion: 'probar', negocio_id: agente.negocioId })).estado).toBe(403)
    const bien = await funcion(dueno, 'ia-conversacion', { accion: 'probar', negocio_id: dueno.negocioId })
    expect(bien.cuerpo).toEqual({ ok: true, proveedor: 'anthropic' })

    await zernioFalso.iaFalla(true)
    try {
      const mal = await funcion(dueno, 'ia-conversacion', { accion: 'probar', negocio_id: dueno.negocioId })
      expect(mal.cuerpo.ok).toBe(false)
      expect(mal.cuerpo.error).toMatch(/llave de la IA no es válida/)
      expect(JSON.stringify(mal.cuerpo)).not.toContain('clave-de-ia-de-prueba')
    } finally {
      await zernioFalso.iaFalla(false)
    }
  })

  it('sugerir y resumir devuelven el texto de la IA; si la IA falla, responde con un aviso claro', async () => {
    const { data: propia } = await admin.from('conversaciones').select('id').eq('agente_id', agente.usuarioId).eq('estado', 'abierta').limit(1).single()
    for (const accion of ['sugerir', 'resumir']) {
      const r = await funcion(agente, 'ia-conversacion', { accion, conversacion_id: propia!.id })
      expect(r.estado).toBe(200)
      expect(r.cuerpo.texto).toBe(RESPUESTA_IA)
    }
    // Llave inválida o IA caída: lo explica, no se rompe (el chat sigue funcionando)
    await zernioFalso.iaFalla(true)
    try {
      const r = await funcion(agente, 'ia-conversacion', { accion: 'sugerir', conversacion_id: propia!.id })
      expect(r.estado).toBe(502)
      expect(r.cuerpo.error).toBe('La llave de la IA no es válida. Revísala en los secrets de Supabase.')
    } finally {
      await zernioFalso.iaFalla(false)
    }
    // Sugerir y resumir nunca envían ni guardan nada
    const { count } = await admin.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', propia!.id).gt('creado_en', new Date(Date.now() - 5000).toISOString())
    expect(count).toBe(0)
  })

  it('rechaza una acción desconocida y a quien no tiene sesión', async () => {
    expect((await funcion(agente, 'ia-conversacion', { accion: 'enviar', conversacion_id: 1 })).estado).toBe(400)
    expect((await funcion({ ...agente, token: 'no-es-un-token' }, 'ia-conversacion', { accion: 'sugerir', conversacion_id: 1 })).estado).toBe(401)
    expect((await funcion({ ...agente, token: 'no-es-un-token' }, 'zernio-enviar', { accion: 'enviar', conversacion_id: 1, texto: 'x', clave: 'x' })).estado).toBe(401)
  })
})

describe('las llaves no llegan al navegador', () => {
  /** Todos los archivos de una carpeta (recorre las subcarpetas). */
  function archivos(carpeta: string): string[] {
    if (!existsSync(carpeta)) return []
    return readdirSync(carpeta).flatMap((nombre) => {
      const ruta = join(carpeta, nombre)
      return statSync(ruta).isDirectory() ? archivos(ruta) : [ruta]
    })
  }

  // Lo que se publica: el código de la app (src), los archivos públicos y la app ya compilada (dist)
  const publicados = [...archivos('src'), ...archivos('public'), ...archivos('dist'), 'index.html'].filter((a) => /\.(ts|tsx|js|css|html|json|svg|map)$/.test(a))

  it('el código del navegador solo lee las variables públicas de Supabase', () => {
    expect(publicados.length).toBeGreaterThan(20)
    const variables = new Set<string>()
    for (const archivo of archivos('src')) {
      for (const [, nombre] of readFileSync(archivo, 'utf8').matchAll(/import\.meta\.env\.([A-Z_0-9]+)/g)) variables.add(nombre)
    }
    expect([...variables].sort()).toEqual(['VITE_SUPABASE_ANON_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_URL'])
  })

  it('ningún archivo del navegador contiene una llave secreta ni llama directo a Zernio o a la IA', () => {
    const prohibido = [
      /sk_[0-9a-f]{20,}/i,          // llave de Zernio
      /sk-ant-[a-z0-9-]{10,}/i,     // llave de Anthropic
      /sk-(proj-)?[A-Za-z0-9]{20,}/, // llave de OpenAI
      /sb_secret_[A-Za-z0-9_-]{10,}/, // llave secreta de Supabase
      /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, // llaves antiguas de Supabase (anon o service_role)
      /zernio\.com\/api/,           // la API de Zernio solo se llama desde el servidor
      /api\.anthropic\.com|api\.openai\.com/,
      /sk_prueba_local|secreto-de-prueba|cron-de-prueba/,
    ]
    const hallazgos: string[] = []
    for (const archivo of publicados) {
      const contenido = readFileSync(archivo, 'utf8')
      for (const patron of prohibido) if (patron.test(contenido)) hallazgos.push(`${archivo}: ${patron}`)
    }
    expect(hallazgos).toEqual([])
  })

  it('el archivo .env no está en el repositorio y .env.example no trae valores', () => {
    const ignorados = readFileSync('.gitignore', 'utf8')
    expect(ignorados).toMatch(/^\.env$/m)
    for (const linea of readFileSync('.env.example', 'utf8').split('\n')) {
      if (linea.startsWith('#') || !linea.includes('=')) continue
      expect(linea.split('=')[1].trim(), linea).toBe('')
    }
  })
})
