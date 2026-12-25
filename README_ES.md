# @elberpg/ex-logger

Una `console` que además **envía tus logs**. Para Expo, React Native, web y Node.  
Pones la URL y los headers, y usas `L.info()` en vez de `console.info()`. Sin dependencias ni código nativo: funciona en Expo Go y en React Native puro, y no se rompe porque otra librería cambie de versión.

[![npm version](https://img.shields.io/npm/v/@elberpg/ex-logger.svg)](https://www.npmjs.com/package/@elberpg/ex-logger)
[![license](https://img.shields.io/npm/l/@elberpg/ex-logger.svg)](./LICENSE)
[![platform](https://img.shields.io/badge/platform-React%20Native%20%7C%20Expo%20%7C%20Web%20%7C%20Node-blue.svg)](https://reactnative.dev)

> **English docs:** [README.md](./README.md)

---

## Vista previa

Lo que ves en tu consola:

![La consola de la app](./screenshots/console-es.png)

Lo que recibe tu servidor. El primer intento falla, se vuelve a intentar solo, y el `token` llega oculto:

![El servidor](./screenshots/server-es.png)

La demo en iPhone y Android. La lista viene del servidor, no de la app:

![iPhone y Android](./screenshots/apps.png)

---

## Inicio rápido

```bash
npm install @elberpg/ex-logger
npx @elberpg/ex-logger
```

El segundo comando crea `logger.ts` en tu app (nunca reemplaza un archivo). Pon tu URL y tus headers:

```ts
// logger.ts
import { createLogger, http } from '@elberpg/ex-logger';

export const L = createLogger({
  types: {
    payment: { icon: '💳' },
  },
  send: http({
    url: process.env.EXPO_PUBLIC_LOGS_URL,
    headers: { Authorization: 'Bearer …' },
    retry: 3,
  }),
});
```

`EXPO_PUBLIC_…` es solo de Expo. En React Native puro, pon ahí la URL como texto o léela de tu propia configuración: `url: 'https://mi-api.com/logs'`. El comando ya crea el archivo correcto para cada uno.

Y úsalo en toda la app:

```ts
import { L } from './logger';

L.log('Hola');
L.info('Sesión iniciada', { userId: 7 });
L.warn('Poca batería', { level: 12 });
L.error('No cargó el perfil', error);
L.payment('Pago hecho', { id: 25 }); // tuyo
L.with({ screen: 'Carrito' }).payment('Pago hecho', { id: 25 }); // con datos extra
```

Tu servidor recibe un `POST` con `{ "logs": [ … ] }`. Cada log es así, como el último:

```json
{
  "id": "mjk3x0a1f8c2d9e0",
  "type": "payment",
  "args": ["Pago hecho", { "id": 25 }],
  "extra": { "screen": "Carrito" },
  "level": "info",
  "time": "2026-12-25T18:30:00.000Z",
  "platform": "ios",
  "session": "mjk3wzy0b7a1c4d2"
}
```

- `type` es el método que usaste.
- `args` es lo que le pasaste, en el mismo orden.
- `extra` son los datos de [`L.with`](#más-datos-en-cada-log). Solo aparece si hay.

## Qué puedes pasarle

Lo mismo que a `console.log`: cualquier cosa, cuantas quieras y en cualquier orden.

| Lo que escribes | `type` | `args` | `extra` |
|---|---|---|---|
| `L.log('Hola')` | `log` | `["Hola"]` | |
| `L.error(1, 2)` | `error` | `[1, 2]` | |
| `L.error(error)` | `error` | `[{ "name": "TypeError", "message": "…", "stack": "…" }]` | |
| `L.with({ screen: 'Pago' }).log(user, null)` | `log` | `[{ "id": 7 }, null]` | `{ "screen": "Pago" }` |

`Map`, fechas, `FormData`, `Response`, funciones y demás también llegan, convertidos a algo que JSON entiende.

Lo muy grande se resume para no frenar la app: hasta 100 elementos por lista y 6 niveles, o menos niveles si hay más de 1000 objetos, como en un evento de React. Los archivos y bytes no se envían, solo qué son.

---

## Tus propios tipos

```ts
types: {
  payment: { icon: '💳' },
  myError: { level: 'error' },
}
```

Se vuelven `L.payment()` y `L.myError()`, con autocompletado. `level` es `debug`, `info` (por defecto), `warn` o `error`.

## Enviar: `http`

| Opción | Por defecto | Qué hace |
|---|---|---|
| `url` | — | A dónde van los logs. Si está vacía, no envía nada |
| `headers` | — | Un objeto, o una función (puede ser async) si cambian |
| `method` | `'POST'` | |
| `body` | `{ logs }` | `logs => …` para enviar el formato que espera tu servidor |
| `timeout` | `10000` | Lo máximo que espera una respuesta, en ms |
| `retry` | `3` | Un número, o `{ times, delay, maxDelay }` |
| `size` | `20` | Cuántos logs van juntos como máximo |
| `every` | `5000` | Cuánto espera un log a que se junten otros, en ms. Los errores se envían de inmediato |
| `maxQueue` | `500` | Logs que guarda sin conexión; después se descartan los más viejos |
| `storage` | memoria | Por ejemplo `AsyncStorage`: los logs sobreviven al cierre de la app |
| `storageKey` | la URL | Hace falta si dos destinos usan la misma URL |
| `level`, `only` | todos | Qué logs se envían: `level: 'error'`, `only: ['payment']` |
| `onError` | — | `(error, logs, dropped) => …` |

```ts
http({
  url: 'https://mi-api.com/logs',
  headers: async () => ({ Authorization: `Bearer ${await getToken()}` }),
  retry: { times: 5, delay: 1000, maxDelay: 30000 },
  storage: AsyncStorage,
})
```

**Cuando falla**

| Qué pasó | Qué hace |
|---|---|
| Sin conexión o sin respuesta | Reintenta, y después guarda los logs hasta que haya conexión |
| `408`, `425`, `429` o `5xx` | Reintenta, esperando más cada vez (y respeta `Retry-After`). Si fallan todos los intentos, descarta ese envío |
| Otro `4xx`, como `401` | No reintenta: volvería a fallar. Descarta ese envío |

Lo que esté esperando también se envía cuando el usuario sale de la app.

## Tu propio `send`

`http` ya viene hecho, pero `send` puede ser lo que tú quieras: una función que recibe cada log, listo para JSON y con lo privado oculto.

```ts
createLogger({
  send: ({ type, args, extra }) => myApi.save({ type, args, extra }),
});
```

| Quieres… | Usa |
|---|---|
| Recibir los logs uno por uno | `send: log => …` |
| Lo mismo, pero solo algunos | `send: { level: 'error', send: log => … }`, o con `only: ['payment']` |
| Recibirlos en grupo, con cola y reintentos | `send: batch(logs => …)` |
| Enviarlos a varios lugares | `send: [http({ url }), log => …]` |

Con `batch` haces uno como `http`, a tu manera, y lo usas donde quieras:

```ts
import { batch, createLogger, type LogEntry } from '@elberpg/ex-logger';

const discord = (url: string) =>
  batch((logs: LogEntry[]) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: logs.map(log => `${log.type}: ${JSON.stringify(log.args)}`).join('\n') }),
  }), { level: 'error', retry: 3 });

createLogger({ send: discord('https://…') });
```

- **Regresa la respuesta o la promesa.** Así `batch` sabe si falló y lo vuelve a intentar, con las mismas reglas que `http`. Funciona con `fetch`, `axios` o cualquier función que lance un error.
- `batch` acepta las opciones de `http` para la cola, los reintentos y los filtros, desde `retry` hasta `onError`.
- Una función sola no reintenta. Si falla, avisa una vez en la consola y tu app sigue.

### Guardarlos en un archivo

React Native no trae cómo escribir archivos, y esta librería no instala ninguna otra. Usa la que ya tengas. Por ejemplo, con `expo-file-system`:

```ts
import { File, Paths } from 'expo-file-system'; // npx expo install expo-file-system
import { batch, createLogger } from '@elberpg/ex-logger';

const file = new File(Paths.document, 'logs.txt');

createLogger({
  send: batch(logs => file.write(logs.map(log => JSON.stringify(log) + '\n').join(''), { append: true })),
});
```

`batch` los escribe en orden, un log por línea. El archivo crece sin límite: bórralo de vez en cuando con `file.delete()`.

## Dónde imprime y dónde envía

La consola y el envío van por separado, y cada uno se puede apagar:

| Quieres… | Usa |
|---|---|
| Solo enviar, sin consola | `console: false` |
| Consola solo en desarrollo | `console: __DEV__` |
| Consola solo desde advertencias | `console: 'warn'` |
| Imprimir a tu manera | `console: (type, args, extra) => …`. Una función vacía no imprime nada |
| Enviar solo en producción | `send: !__DEV__ && http({ url })` |

`__DEV__` es de React Native. En web con Vite usa `import.meta.env.DEV`, y en Node o Next.js, `process.env.NODE_ENV !== 'production'`.

## Preparar lo que se envía

`prepare` recibe cada log y devuelve lo que quieres agregarle: un nombre, el tipo de error o lo que necesites. Tú sigues escribiendo un log normal y la consola no cambia.

```ts
createLogger({
  prepare: (log, args, extra) => ({
    name: extra.name ?? 'tienda',
    errorType: args.some(arg => arg instanceof ApiError) ? 'api' : undefined,
  }),
  send: http({ url }),
});

L.error('No se pudo pagar', error);
L.with({ name: 'pagos' }).error('No se pudo pagar', error); // name: 'pagos'
```

Tu servidor recibe el log de siempre más lo tuyo. El primero queda así:

```json
{ "type": "error", "name": "tienda", "errorType": "api", "args": ["No se pudo pagar", { … }], … }
```

- `log` es el log ya armado. `args` y `extra` son los mismos que lleva dentro, pero sin tocar: un error sigue siendo un `Error`.
- Si devuelves un campo que ya existe, como `args`, lo reemplaza. Lo que sea `undefined` no se agrega.
- Se ejecuta una vez, al crear el log, y no en cada reintento. No puede ser async.
- Si falla, el log se envía sin lo agregado. Las claves privadas también se ocultan aquí.

Para cambiar el formato del envío completo, usa `body`.

## Interceptores

Reciben cada log ya preparado, antes de enviarlo. Regresa un log para cambiarlo, `false` para descartarlo, o nada para dejarlo pasar.

```ts
createLogger({
  intercept: log => {
    if (log.args[0] === 'ping') return false;
    return { ...log, version: '1.4.0' };
  },
  send: http({ url }),
});
```

## Más datos en cada log

Van en `extra`:

```ts
createLogger({ extra: () => ({ screen: currentScreen }), send });

L.setExtra({ userId: 7 });                 // de aquí en adelante, por ejemplo al iniciar sesión
L.with({ order: 25 }).info('Confirmado');  // solo aquí
```

### Un extra para toda una vista

`L.with()` regresa otro logger completo. Créalo una vez al inicio de la vista y todo lo que salga de él lleva los mismos datos, sin repetirlos:

```tsx
import { L } from './logger';

const log = L.with({ screen: 'Card' });

export function CardScreen() {
  const pay = async () => {
    log.info('Pagando');                       // extra: { screen: 'Card' }
    try {
      await sendPayment();
      log.with({ id: 25 }).payment('Pagado');  // extra: { screen: 'Card', id: 25 }
    } catch (error) {
      log.error(error);                        // extra: { screen: 'Card' }
    }
  };
  // …
}
```

Cada vista puede tener el suyo y no se mezclan. Expórtalo si lo usas en varios archivos.

## Lo demás de `createLogger`

| Opción | Por defecto | Qué hace |
|---|---|---|
| `console` | `true` | [Qué imprime](#dónde-imprime-y-dónde-envía): `false`, un nivel o tu propia función |
| `level` | `'debug'` | Ignora lo que esté por debajo, en la consola y en lo que se envía |
| `redact` | las comunes | Más claves para ocultar: `['curp']`. `false` no oculta nada |
| `captureConsole` | `false` | También envía lo que la app imprime con `console` |
| `captureErrors` | `false` | También envía los errores que nadie atrapó |

`L.flush()` envía ya lo que está esperando. `L.stop()` deja de enviar y devuelve la consola.

---

## Conviene saber

- **Los headers viajan dentro de tu app** y cualquiera puede leerlos. Usa una clave que solo permita escribir logs.
- **Datos privados**: claves como `password`, `token`, `authorization` o `cardNumber` se envían como `[hidden]`. Se fija en el nombre de la clave, no en el texto de un mensaje, y la consola sigue mostrando todo.
- **Repetidos**: si el servidor guarda los logs pero su respuesta se pierde, se envían otra vez con el mismo `id`. Úsalo para ignorar los repetidos.
- **Cierres por error**: un error que cierra la app puede no alcanzar a enviarse. Con `storage` es más probable que llegue la próxima vez que se abra.
- **Número de línea**: la consola muestra la línea del logger, no la tuya.
- **Web**: funciona con React, Vue o sin framework. Tu servidor debe permitir CORS, y `localStorage` sirve como `storage`.
- **Node**: con `captureErrors`, un error que cierra el programa espera hasta 2 segundos para enviarse, y después Node lo imprime y se cierra como siempre. Antes de `process.exit()`, usa `await L.flush()`.

## Licencia

MIT
