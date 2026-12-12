# Comparador de cotizaciones

Compara cotizaciones de un generador de al menos **1.200 kW COP** y prepara las consultas a los proveedores. Cada dato sale con su fuente: archivo, línea y texto. El flujo se detiene para que una persona apruebe los borradores, y nada se envía.

Todos los datos son ficticios.

## Cómo correrlo

Requiere Node 22.13 o superior.

```bash
npm install
npm start           # abre http://localhost:3000 en el navegador
npm test            # 22 tests
```

En la pantalla inicial, **Correr el flujo** funciona sin configurar nada: usa el modo de prueba, con respuestas grabadas, sin llamadas a ninguna API y con costo USD 0.

Para probarlo con un modelo real, se abre **Usar un modelo real con su API key (opcional)** y se pegan la clave y el modelo. El proveedor se deduce de la clave: las de Anthropic (`sk-ant-…`) van a la API Messages de Anthropic, y cualquier otra a una API compatible con Chat Completions de OpenAI. Con la URL base sirve también para Azure OpenAI, OpenRouter u Ollama.

La clave se usa solo en ese proceso local: no se guarda en disco, no se registra y no vuelve a mostrarse. El servidor escucha solo en `127.0.0.1`. También se puede dejar en `.env` (ver `.env.example`), que está en `.gitignore`.

El flujo corre, se detiene en la aprobación y desde la misma pantalla se aprueban o rechazan los borradores. Las dos llamadas a los modelos van por HTTP directo, sin SDK.

| Ruta | Qué es |
|---|---|
| `/` | Pantalla inicial: correr el flujo, con API key opcional |
| `/corrida` | Etapas del flujo, aprobación y borradores |
| `/informe.html` | Informe: comparación, registro de decisiones y borradores |

Cada corrida deja en `out/` el informe (`informe.html` y `informe.md`), `trace.json` con latencia, tokens y costo por etapa, y `runs.sqlite`.

Sin navegador: `npm run cli` corre el mismo flujo y pregunta la aprobación en la terminal (`--approve --actor=nombre` para no preguntar).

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
- Prompt injection: el documento va entre delimitadores y marcado como dato. El modelo no tiene herramientas para actuar. Su respuesta solo puede tener la forma del schema y cada cita se contrasta con el texto real.
- Todo texto de proveedor se escapa al generar HTML.
- La aprobación es un paso del grafo. No hay ruta de envío.
- El campo **Su nombre** de la aprobación no es autenticación: cualquiera puede escribir cualquier nombre. Sirve para que la demo registre quién decidió y cuándo. En producción la aprobación usaría el usuario logueado (por ejemplo, Supabase Auth o el SSO de la empresa) y un permiso por rol para aprobar, y el nombre saldría de la sesión, no de un campo de texto.

**Errores**
- Son tipos explícitos (`Result` y `ExtractionError`), no excepciones tragadas.
- Timeout de 20 s y hasta 3 intentos con backoff, solo para 408, 429 y 5xx.
- Un schema inválido, una cita que no aparece o un valor ilegible llevan la cotización a revisión humana. Queda fuera de la comparación, no se adivina.

**Costos**
- Los duplicados no se mandan al modelo.
- Cada documento se recorta a 8.000 caracteres y la salida tiene un máximo de 1.200 tokens.
- `trace.json` registra tokens y costo por etapa. El precio por token se configura en `.env`. Si no está, el costo figura como desconocido, no como cero.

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
src/extraction/   schema Zod, prompt, verificación de citas, mock y proveedores (openai, anthropic)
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
