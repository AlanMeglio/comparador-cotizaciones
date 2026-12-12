# Comparador de cotizaciones

Compara cotizaciones de un generador de al menos **1.200 kW COP** y prepara las consultas a los proveedores. Cada dato sale con su fuente: archivo, línea y texto. El flujo se detiene para que una persona apruebe los borradores, y nada se envía.

Todos los datos son ficticios.

## Cómo correrlo

Requiere Node 22.13 o superior.

```bash
npm install
npm start           # abre http://localhost:3000 en el navegador
npm test
```

En la pantalla inicial, **Correr el flujo** funciona sin configurar nada: usa el modo de prueba, con respuestas grabadas, sin llamadas a ninguna API y con costo USD 0.

Para probarlo con un modelo real, se abre **Probar con un modelo real (opcional)** y se pega la API key. Nada más:

| Proveedor | Cómo se reconoce | Modelo por defecto |
|---|---|---|
| OpenAI | `sk-proj-`, `sk-svcacct-`, `sk-admin-` | `gpt-5.4-mini` |
| Anthropic | `sk-ant-` | `claude-haiku-5-5` |
| Google Gemini | `AIza` | `gemini-3.5-flash-lite` |
| OpenRouter | `sk-or-` | `google/gemini-3.5-flash-lite` |
| Groq | `gsk_` | `openai/gpt-oss-20b` |
| xAI | `xai-` | `grok-4.20-0309-non-reasoning` |
| DeepSeek | se elige en la lista | `deepseek-flash` |
| Mistral | se elige en la lista | `mistral-small-latest` |

Antes de correr, el sistema comprueba la clave con el listado de modelos del proveedor, que no gasta tokens. Si falla, explica el motivo: clave rechazada, sin saldo o límite de uso, modelo no habilitado o sin conexión. Los modelos son chicos y baratos porque la IA solo ubica texto. Se verificaron contra la documentación de cada proveedor el 12/12/2026.

| Ruta | Qué es |
|---|---|
| `/` | Pantalla inicial: correr el flujo, con API key opcional |
| `/corrida` | Etapas del flujo, aprobación y borradores |
| `/informe.html` | Informe: comparación, registro de decisiones y borradores |

Cada corrida deja en `out/` el informe (`informe.html` e `informe.md`), `trace.json` con latencia, tokens y costo por etapa, y `runs.sqlite`.

Sin navegador: `npm run cli` corre el mismo flujo y pregunta la aprobación en la terminal (`--approve --actor=nombre` para no preguntar). Toma el modelo de `.env` (ver `.env.example`).

## Cómo funciona

```
ingesta → duplicados → extracción (IA) → validación → reglas → borradores → ⏸ aprobación humana
                         │                   │            │
                         solo ubica texto    la cita      funciones puras:
                         y cita la línea     tiene que    potencia, moneda,
                                             estar en     faltantes, orden
                                             esa línea
```

1. **Ingesta**: lee `data/quotes/*.txt` y numera las líneas.
2. **Duplicados**: compara el hash del texto normalizado. A2 es copia de A, así que no se cuenta ni se manda al modelo, y no cuesta nada.
3. **Extracción**: la IA devuelve, por cada campo, si está, en qué línea y el texto exacto. **No devuelve números**.
4. **Validación**: Zod valida la forma. Además, cada cita tiene que estar en la línea que dice. Si no está, la cotización va a revisión humana. Los números los lee el código (`1.200 kW COP` → `{ value: 1200, unit: "kW", rating: "COP" }`).
5. **Reglas**: funciones puras, sin IA ni I/O.
6. **Borradores**: plantilla fija, sin IA, con lo que falta preguntar a cada proveedor.
7. **Aprobación humana**: `interrupt()` de LangGraph. Aprobar no envía: deja el borrador como `approved_not_sent`. No existe código que envíe correos.

## Reglas

| Regla | Decisión |
|---|---|
| `R-POT` | Comparable solo si la potencia está en **kW** y en régimen **COP**. kVA no es kW (falta el factor de potencia) y PRP no es COP (depende del fabricante). B (1.500 kVA PRP) queda **no comparable**: no se aprueba ni se descarta, se le pregunta. |
| `R-DUP` | Un hash igual del texto normalizado marca un duplicado exacto. |
| `R-FX` | Conversión con enteros (centavos y puntos básicos). C: EUR 170.000 × 1,10 = USD 187.000. Se guardan el monto original y el tipo de cambio. |
| `R-MISSING` | Distingue "no indicada" (lo dice el documento) de "no mencionada". Nunca completa datos. |
| `R-RANK` | Ordena solo las ofertas que cumplen, por precio y después por plazo. Sin puntajes inventados. |

Cada decisión queda en el registro con su origen (**Regla**, **IA** o **Persona**), la regla que la tomó y la cita de la fuente.

## Decisiones

**Seguridad**
- No hay credenciales en el repo: `.env` está en `.gitignore` y `.env.example` va sin valores.
- La API key pegada en la pantalla vive solo en la memoria del proceso. No se escribe en `out/`, no aparece en ninguna respuesta HTML ni en los logs. Los tests lo verifican sobre el HTML, `informe.*`, `trace.json` y `runs.sqlite`.
- Cada clave se envía **solo** al proveedor al que pertenece. Si el formato no alcanza para saberlo, no se prueba en varios proveedores: se pide elegirlo.
- Los errores de los proveedores se guardan solo como código HTTP. El texto se descarta, porque algunos proveedores repiten parte de la clave.
- El servidor escucha solo en `127.0.0.1` y rechaza pedidos con otro `Host` (DNS rebinding) y formularios de otro sitio (CSRF: primero `Sec-Fetch-Site`, después `Origin`). Las páginas no tienen JavaScript; la CSP es `default-src 'none'` y prohíbe iframes. Envía `nosniff` y `Referrer-Policy: same-origin`, y los formularios están limitados a 10 KB.
- Prompt injection: el documento va entre delimitadores y marcado como dato. El modelo no tiene herramientas para actuar. Su respuesta solo puede tener la forma del schema y cada cita se contrasta con el texto real.
- Todo texto de proveedor se escapa al generar HTML.
- La aprobación es un paso del grafo. No hay ruta de envío.
- Una sola corrida o aprobación a la vez: un segundo pedido recibe 409. Cada corrida tiene un ID con milisegundos y un sufijo aleatorio, así dos corridas nunca se pisan.
- Aprobar exige un token aleatorio por corrida que viene en la pantalla y se compara en tiempo constante. Eso bloquea los formularios de otros sitios, pero no a otro proceso de la misma máquina que lea la pantalla primero: por eso el servidor escucha solo en `127.0.0.1` y en producción la aprobación iría con usuario logueado. Una corrida sin cotizaciones leídas no se puede aprobar.
- **La IA no puede cambiar un número**: la cita tiene que estar en la línea indicada y no puede cortar un número. `USD 1` sacado de `USD 185.000` se rechaza. La línea citada tiene que ser la de ese dato (una línea de flete no sirve como precio), y un dato solo cuenta como "no indicado" si la línea lo dice ("no indicada", "a confirmar"…). Lo que el modelo informa como "no mencionado" no se puede verificar contra el texto; si un documento esconde un dato, el sistema lo trata como faltante y se lo pregunta al proveedor, nunca lo completa.
- El texto de los proveedores se trata como no confiable: se descartan los caracteres de control al leerlo, se escapa en HTML y en Markdown, y no puede cerrar el delimitador `<document>` del prompt.
- La URL de cada proveedor está fija en el código. No hay una URL configurable que permita mandar la clave a otro lado.
- El campo **Su nombre** de la aprobación no es autenticación: cualquiera puede escribir cualquier nombre. Sirve para que la demo registre quién decidió y cuándo. En producción la aprobación usaría el usuario logueado (por ejemplo, Supabase Auth o el SSO de la empresa) y un permiso por rol para aprobar, y el nombre saldría de la sesión, no de un campo de texto.

**Errores**
- Son tipos explícitos (`Result` y `ExtractionError`), no excepciones tragadas.
- Timeout de 20 s y hasta 3 intentos con backoff, solo para 408, 429 y 5xx. Si un proveedor rechaza `json_schema`, se reintenta una vez en modo JSON y Zod valida igual.
- Si ninguna cotización se puede leer (clave revocada, sin saldo), la pantalla lo explica y ofrece correr sin clave en vez de mostrar una aprobación vacía.
- Un schema inválido, una cita que no aparece o un valor ilegible llevan la cotización a revisión humana. Queda fuera de la comparación, no se adivina.

**Costos**
- Los duplicados no se mandan al modelo.
- Cada documento se recorta a 8.000 caracteres y la salida tiene un máximo de 1.200 tokens.
- `trace.json` registra tokens y costo por etapa, con los precios publicados de los modelos por defecto cuando se conocen. Si no hay precio, el costo figura como desconocido, no como cero.
- Comprobar la clave usa el listado de modelos: no consume tokens.

## Herramientas

| Herramienta | Por qué |
|---|---|
| LangGraph | El flujo tiene estado y un punto de aprobación humana (`interrupt`). |
| Zod | Valida la respuesta de la IA. El JSON Schema que se le manda al modelo sale del mismo schema. |
| `node:sqlite` | Viene incluido en Node, así que no hay que compilar nada nativo. En producción: Postgres. |
| Vitest y Biome | Tests, lint y formato con poca configuración. Los proveedores se prueban contra una API falsa local, sin clave ni red. |
| **No** LangChain | La llamada al modelo es un `fetch`; una capa más no aporta nada acá. |
| **No** framework web | Tres pantallas server-rendered con `node:http`. Sin build, sin JavaScript en el navegador. |

## Estructura

```
src/domain/       tipos, Result y reglas puras (power, fx, duplicates, missing, rank, parse) + analyze
src/extraction/   schema Zod, prompt, verificación de citas, mock y proveedores (tabla, chequeo de clave, compatible con OpenAI, Anthropic)
src/graph/        grafo de LangGraph
src/app/          una corrida (compartida por la web y la CLI) y el servidor local
src/web.ts        entrada web · src/cli.ts entrada de terminal
src/report/       pantallas, informe y borradores
src/infra/        configuración, ingesta, SQLite y trace
data/quotes/      las 4 cotizaciones ficticias
fixtures/         respuestas grabadas del modo mock
```

## Con más tiempo

- Postgres con RLS por área y una UI de aprobación con usuarios reales.
- Lectura de PDF (con OCR si viene escaneado).
- Evals con un dataset de cotizaciones reales anonimizadas, para medir la extracción por campo.
- Langfuse para trazas compartidas.
- Detectar como "posible duplicado" las cotizaciones con los mismos datos clave aunque el texto cambie.
