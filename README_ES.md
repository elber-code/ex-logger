# @elberpg/ex-logger

Una `console` que además **envía tus logs**. Para Expo, React Native y web.  
Pones la URL y los headers, y usas `L.info()` en vez de `console.info()`. Sin dependencias ni código nativo, así que funciona en Expo Go.

[![npm version](https://img.shields.io/npm/v/@elberpg/ex-logger.svg)](https://www.npmjs.com/package/@elberpg/ex-logger)
[![license](https://img.shields.io/npm/l/@elberpg/ex-logger.svg)](./LICENSE)
[![platform](https://img.shields.io/badge/platform-React%20Native%20%7C%20Expo%20%7C%20Web-blue.svg)](https://reactnative.dev)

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
```

Tu servidor recibe un `POST` con `{ "logs": [ … ] }`. Cada log es así:

```json
{
  "id": "mjk3x0a1f8c2d9e0",
  "time": "2026-12-24T18:30:00.000Z",
  "type": "payment",
  "level": "info",
  "message": "Pago hecho",
  "data": { "id": 25 },
  "platform": "ios",
  "session": "mjk3wzy0b7a1c4d2"
}
```

Si los hay, se agregan `error` (nombre, mensaje y stack) y `context`.

## Qué puedes pasarle

Lo mismo que a `console.log`: cualquier cosa, cuantas quieras y en cualquier orden.

```ts
L.log(user);
L.info('Total', 5, [1, 2], { id: 25 });
L.error(error);
L.with({ screen: 'Pago' }).log(response, null, items);
```

| Lo que pasas | A dónde va |
|---|---|
| Textos, números, booleanos, `null`, `undefined` | `message`, juntos. Queda vacío si no hay ninguno |
| Objetos, listas, `Map`, fechas, `FormData`, `Response`, funciones… | `data`: el valor si es uno, una lista si son varios |
| El primer error | `error`. Si hay más, van en `data` |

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

`http` ya viene hecho, pero `send` puede ser lo que tú quieras: una función que recibe cada log.

```ts
createLogger({
  send: (log, args, extra) => myApi.save({ type: log.type, args, extra }),
});

L.error(error);                           // type: 'error', args: [error], extra: {}
L.error(1, 2);                            // type: 'error', args: [1, 2],  extra: {}
L.with({ screen: 'Pago' }).error(error);  // type: 'error', args: [error], extra: { screen: 'Pago' }
```

- `log` es el log ya armado, listo para enviarse como JSON.
- `args` es la lista de lo que recibió la llamada, de cualquier tipo y sin tocar.
- `extra` es lo que recibió `L.with`, o `{}`.

**Cuidado con `args` y `extra`**: van tal cual, así que ahí no se ocultan los datos privados, y un error convertido a JSON queda como `{}`. En `log` ya está resuelto.

| Quieres… | Usa |
|---|---|
| Recibir los logs uno por uno | `send: log => …` |
| Lo mismo, pero solo algunos | `send: { level: 'error', send: log => … }`, o con `only: ['payment']` |
| Recibirlos en grupo, con cola y reintentos | `send: batch(logs => …)` |
| Enviarlos a varios lugares | `send: [http({ url }), log => …]` |

`log` ya trae todo, también los datos extra:

```ts
send: log => {
  log.type;     // 'payment', el método que usaste
  log.message;  // el texto
  log.data;     // los objetos que pasaste
  log.error;    // { name, message, stack }, si hubo un error
  log.context;  // los datos extra: L.with(), L.setContext() y context
  log.name;     // lo que agregue tu prepare, como un nombre
}
```

En `batch`, `logs` es una lista de esos mismos logs. No recibe `args` ni `extra`, porque los logs se guardan para reintentar.

Con `batch` haces uno como `http`, a tu manera, y lo usas donde quieras:

```ts
import { batch, createLogger, type LogEntry } from '@elberpg/ex-logger';

const discord = (url: string) =>
  batch((logs: LogEntry[]) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: logs.map(log => `${log.type}: ${log.message}`).join('\n') }),
  }), { level: 'error', retry: 3 });

createLogger({ send: discord('https://…') });
```

- **Regresa la respuesta o la promesa.** Así `batch` sabe si falló y lo vuelve a intentar, con las mismas reglas que `http`. Funciona con `fetch`, `axios` o cualquier función que lance un error.
- `batch` acepta las opciones de `http` para la cola, los reintentos y los filtros, desde `retry` hasta `onError`.
- Una función sola no reintenta. Si falla, avisa una vez en la consola y tu app sigue.

## Preparar lo que se envía

`prepare` recibe cada log y devuelve lo que quieres agregarle: un nombre, el tipo de error o lo que necesites. Tú sigues escribiendo un log normal y la consola no cambia.

```ts
createLogger({
  prepare: (log, args, extra) => ({
    name: extra.name ?? 'tienda',
    errorType: args.some(arg => arg instanceof ApiError) ? 'api' : log.error?.name,
  }),
  send: http({ url }),
});

L.error('No se pudo pagar', error);
L.with({ name: 'pagos' }).error('No se pudo pagar', error); // name: 'pagos'
```

Tu servidor recibe el log de siempre más lo tuyo. El primero queda así:

```json
{ "type": "error", "message": "No se pudo pagar", "name": "tienda", "errorType": "api", … }
```

- `log` es el log ya armado. `args` es la lista de lo que recibió la llamada, de cualquier tipo y sin tocar. `extra` es lo que recibió [`L.with`](#más-datos-en-cada-log), o `{}`.
- Si devuelves un campo que ya existe, como `message`, lo reemplaza. Lo que sea `undefined` no se agrega.
- Se ejecuta una vez, al crear el log, y no en cada reintento. No puede ser async.
- Si falla, el log se envía sin lo agregado. Las claves privadas también se ocultan aquí.

Para cambiar el formato del envío completo, usa `body`.

## Interceptores

Reciben cada log ya preparado, antes de enviarlo. Regresa un log para cambiarlo, `false` para descartarlo, o nada para dejarlo pasar.

```ts
createLogger({
  intercept: log => {
    if (log.message.includes('ping')) return false;
    return { ...log, message: `[tienda] ${log.message}` };
  },
  send: http({ url }),
});
```

## Más datos en cada log

```ts
createLogger({ context: () => ({ screen: currentScreen }), send });

L.setContext({ userId: 7 });               // de aquí en adelante, por ejemplo al iniciar sesión
L.with({ order: 25 }).info('Confirmado');  // solo aquí
```

## Lo demás de `createLogger`

| Opción | Por defecto | Qué hace |
|---|---|---|
| `console` | `true` | `false` no imprime nada; `'warn'` imprime de ahí para arriba. `console: __DEV__` imprime solo en desarrollo |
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
- **Web**: tu servidor debe permitir CORS. `localStorage` sirve como `storage`.

## Licencia

MIT
