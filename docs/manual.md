# Manual de uso

Este manual recorre el sistema pantalla por pantalla. Para saber cómo está construido y por qué, vea el [README](../README.md).

## 1. Instalar y abrir

Hace falta Node 22.13 o superior.

```bash
npm install
npm start
```

`npm start` abre `http://localhost:3000` en el navegador. Si no se abre solo, copie esa dirección. Para cerrar el sistema, presione `Ctrl+C` en la terminal.

## 2. Pantalla inicial: elegir cómo correr

![Pantalla inicial](img/1-inicio.png)

Hay dos formas de correr el mismo flujo:

| Tarjeta | Qué hace | Cuándo usarla |
|---|---|---|
| **Sin clave de API** | Usa respuestas grabadas del modelo. No llama a ninguna API y cuesta USD 0. | Para ver el flujo completo y las reglas en un segundo. |
| **Con su clave de API** | Manda las cotizaciones a un modelo real. | Para comprobar que la extracción funciona de verdad. |

Para usar un modelo real, pegue la clave en **Clave de API** y presione **Correr con mi clave**. No hace falta elegir el modelo ni ninguna dirección.

- El proveedor se reconoce por el formato de la clave. DeepSeek y Mistral no tienen un formato propio: para ellos, elíjalo en **Proveedor**.
- Antes de correr, la clave se comprueba sin gastar tokens.
- La clave se envía solo a ese proveedor. No se guarda en ningún archivo y no vuelve a la página.

Más abajo aparecen las **Corridas recientes**. Cada una tiene su propia dirección, así que se puede volver a cualquiera.

## 3. Mientras corre

![Pantalla de progreso](img/2-progreso.png)

La pantalla se actualiza sola cada segundo y pasa al resultado cuando termina. Con un modelo real tarda unos segundos.

- A la izquierda se ve en qué etapa está el flujo.
- A la derecha se ve el estado de cada cotización. Las tres van al modelo a la vez. A2 no se manda porque es una copia exacta de A.

## 4. Revisar y decidir

![Pantalla de la corrida](img/3-corrida.png)

El flujo se detiene antes de cualquier envío. En esta pantalla se ve:

- **Etapas**: qué hizo cada paso. Por ejemplo: "A2 es copia de A", "C a USD con el cambio del caso" y "B no comparable".
- **Costo de esta corrida**: tokens y USD. Sin clave es USD 0.
- **Los borradores de consulta**, uno por proveedor, con lo que falta preguntarle. B va primero porque su potencia no se puede comparar.

Para decidir, escriba su nombre y presione **Aprobar borradores** o **Rechazar**. Ninguna de las dos opciones envía nada: aprobar deja los borradores listos para que una persona los mande.

El nombre admite letras, números, espacios, puntos, apóstrofos y guiones, hasta 60 caracteres. Si no cumple, el aviso dice qué corregir:

![Aviso de nombre no permitido](img/4-aviso-nombre.png)

Después de decidir, la pantalla muestra quién decidió:

![Corrida aprobada](img/5-aprobada.png)

## 5. El informe

Desde la corrida, **Ver el informe completo** abre el informe de esa corrida (`/informe/<id>`).

![Informe](img/6-informe.png)

- **El título** resume el resultado: A cumple y es la más barata entre las comparables, y B todavía no se puede comparar.
- **Comparación**: potencia, precio en USD (C muestra el monto original en EUR y el cambio usado), entrega, garantía y resultado.
- **Costo**: tokens y USD por cotización y en total.
- **Registro de decisiones**: cada decisión dice si la tomó una **Regla**, la **IA** o una **Persona**, con la línea exacta del documento de donde sale.
- **Borradores**: con su estado: BORRADOR · NO ENVIADO, APROBADO · NO ENVIADO o RECHAZADO.

Cada corrida guarda sus archivos en `out/<id>/`: `informe.html`, `informe.md` y `trace.json`, este último con la latencia, los tokens y el costo de cada etapa. El registro de todas las corridas queda en `out/runs.sqlite`. Si el servidor se reinicia, el informe de una corrida anterior se sigue pudiendo abrir.

## 6. Si algo sale mal

![Clave rechazada](img/7-clave-rechazada.png)

| Aviso | Qué significa | Qué hacer |
|---|---|---|
| "X rechazó la clave de API" | La clave está incompleta, vencida o revocada. | Revise que esté completa y sin espacios, o corra sin clave. |
| "Elija de qué proveedor es la clave" | El formato no alcanza para saber de quién es. | Elija el proveedor en la lista. |
| "La clave parece de X, pero eligió Y" | El proveedor elegido no coincide con la clave. Por seguridad, no se envió a ninguno. | Elija el correcto o deje "Reconocerlo por la clave". |
| "X no puede atender el pedido ahora" | Sin saldo o con límite de uso. | Pruebe más tarde o con otra clave. |
| "La clave no tiene acceso al modelo…" | La cuenta no tiene habilitado el modelo por defecto. | Use otra cuenta o corra sin clave. |
| "El modelo no respondió como se esperaba" | Ninguna cotización se pudo leer. | La pantalla ofrece correr sin clave o probar otra. |
| "1 cotización quedó fuera de la comparación" | Esa respuesta no pasó la verificación, por ejemplo porque la cita no estaba en el documento. | Las demás siguen. Esa pasa a revisión humana. |
| "Hay 3 corridas en curso" | Es un tope para cuidar el costo. | Espere a que alguna termine. |

Con un error de clave no se crea ninguna corrida ni se gasta nada.

## 7. Sin navegador

```bash
npm run cli
npm run cli -- --approve --actor="Nombre"
```

Corre el mismo flujo y pregunta la aprobación en la terminal. Al terminar, muestra el modelo, el costo y la carpeta de la corrida. Para usar un modelo real desde la terminal, copie `.env.example` a `.env` y complete el proveedor y la clave.

## 8. Comprobar el código

```bash
npm test        # tests: reglas, flujo, proveedores (contra una API falsa local), servidor, seguridad e inyección
npm run lint
npm run typecheck
```

Los tests no necesitan clave ni red, y no tocan una instancia que esté abierta: levantan su propio servidor en un puerto al azar, con una carpeta temporal.
