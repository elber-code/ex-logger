# @elberpg/ex-logger

A `console` that also **sends your logs**. For Expo, React Native, web and Node.  
Set the URL and the headers, and use `L.info()` instead of `console.info()`. No dependencies and no native code: it works in Expo Go and in plain React Native, and no other library can break it by changing its version.

[![npm version](https://img.shields.io/npm/v/@elberpg/ex-logger.svg)](https://www.npmjs.com/package/@elberpg/ex-logger)
[![license](https://img.shields.io/npm/l/@elberpg/ex-logger.svg)](./LICENSE)
[![platform](https://img.shields.io/badge/platform-React%20Native%20%7C%20Expo%20%7C%20Web%20%7C%20Node-blue.svg)](https://reactnative.dev)

> **Spanish docs:** [README_ES.md](./README_ES.md)

## Contents

**Start with your project:** [Expo](#expo) · [React Native](#react-native) · [Web](#web) · [Node](#node)

- [Preview](#preview)
- [Quick start](#quick-start)
- [What you can pass](#what-you-can-pass)
- [Your own types](#your-own-types)
- [Sending: `http`](#sending-http)
- [Your own `send`](#your-own-send) · [Saving them to a file](#saving-them-to-a-file)
- [Where it prints and where it sends](#where-it-prints-and-where-it-sends)
- [Prepare what is sent](#prepare-what-is-sent)
- [Interceptors](#interceptors)
- [More data in every log](#more-data-in-every-log) · [One extra for a whole screen](#one-extra-for-a-whole-screen)
- [The rest of `createLogger`](#the-rest-of-createlogger)
- [Good to know](#good-to-know)

---

## Preview

What you see in your console:

![The app console](./screenshots/console.png)

What your server receives. The first attempt fails, it is tried again by itself, and the `token` arrives hidden:

![The server](./screenshots/server.png)

The demo on iPhone and Android. The list comes from the server, not from the app:

![iPhone and Android](./screenshots/apps.png)

---

## Quick start

```bash
npm install @elberpg/ex-logger
npx @elberpg/ex-logger
```

The second command creates `logger.ts` in your app (it never replaces a file). Set your URL and headers:

```ts
// logger.ts
import { createLogger, http } from '@elberpg/ex-logger';

export const L = createLogger({
  types: {
    payment: { icon: '💳' },
  },
  send: http({
    url: 'https://my-api.com/logs',
    headers: { Authorization: 'Bearer …' },
    retry: 3,
  }),
});
```

To read the URL from your `.env`, see [your platform](#on-each-platform).

And use it in the whole app:

```ts
import { L } from './logger';

L.log('Hello');
L.info('Signed in', { userId: 7 });
L.warn('Low battery', { level: 12 });
L.error('Could not load the profile', error);
L.payment('Paid', { id: 25 }); // yours
L.with({ screen: 'Cart' }).payment('Paid', { id: 25 }); // with extra data
```

Your server receives a `POST` with `{ "logs": [ … ] }`. Each log looks like this, as the last one:

```json
{
  "id": "mjk3x0a1f8c2d9e0",
  "type": "payment",
  "args": ["Paid", { "id": 25 }],
  "extra": { "screen": "Cart" },
  "level": "info",
  "time": "2026-12-25T18:30:00.000Z",
  "platform": "ios",
  "session": "mjk3wzy0b7a1c4d2"
}
```

- `type` is the method you used.
- `args` is what you passed, in the same order.
- `extra` is the data of [`L.with`](#more-data-in-every-log). It is only there if there is any.

## On each platform

The library is the same and knows where it is running. Only two things change: where you get the URL, and how you know you are in development.

### Expo

Works in Expo Go, with nothing to compile. In your `.env`: `EXPO_PUBLIC_LOGS_URL=https://my-api.com/logs`

```ts
export const L = createLogger({
  console: __DEV__,
  captureErrors: true,
  send: http({ url: process.env.EXPO_PUBLIC_LOGS_URL }),
});
```

### React Native

It also works without Expo, and there is no native code to touch. React Native does not read `.env` by itself, so put the URL as text or read it from your own config:

```ts
export const L = createLogger({
  console: __DEV__,
  captureErrors: true,
  send: http({ url: 'https://my-api.com/logs' }),
});
```

In Expo and React Native, add `storage: AsyncStorage` to `http` if you want the logs to survive closing the app.

### Web

It does not depend on any framework. With Vite, in your `.env`: `VITE_LOGS_URL=https://my-api.com/logs`

```ts
export const L = createLogger({
  console: import.meta.env.DEV,
  captureErrors: true,
  send: http({ url: import.meta.env.VITE_LOGS_URL, storage: localStorage }),
});
```

- Your server must allow CORS.
- Waiting logs are sent when the user closes or changes the tab.
- In Next.js use `process.env.NEXT_PUBLIC_LOGS_URL` and `storage: globalThis.localStorage`, because the code also runs on the server.

### Node

```ts
export const L = createLogger({
  console: process.env.NODE_ENV !== 'production',
  captureErrors: true,
  send: http({ url: process.env.LOGS_URL }),
});
```

- With `captureErrors`, an error that closes the program waits up to 2 seconds to be sent. Then Node prints it and closes as usual.
- Before `process.exit()`, use `await L.flush()`.
- With `"type": "module"` in your `package.json`, import it with its extension: `'./logger.js'`.

## What you can pass

The same as `console.log`: anything, as many as you want and in any order.

| What you write | `type` | `args` | `extra` |
|---|---|---|---|
| `L.log('Hello')` | `log` | `["Hello"]` | |
| `L.error(1, 2)` | `error` | `[1, 2]` | |
| `L.error(error)` | `error` | `[{ "name": "TypeError", "message": "…", "stack": "…" }]` | |
| `L.with({ screen: 'Cart' }).log(user, null)` | `log` | `[{ "id": 7 }, null]` | `{ "screen": "Cart" }` |

`Map`, dates, `FormData`, `Response`, functions and the rest arrive too, turned into something JSON understands.

Very large values are shortened so they do not slow the app down: up to 100 items per list and 6 levels, or fewer levels above 1000 objects, as in a React event. Files and bytes are not sent, only what they are.

---

## Your own types

```ts
types: {
  payment: { icon: '💳' },
  myError: { level: 'error' },
}
```

They become `L.payment()` and `L.myError()`, with autocomplete. `level` is `debug`, `info` (default), `warn` or `error`.

## Sending: `http`

| Option | Default | What it does |
|---|---|---|
| `url` | — | Where the logs go. If it is empty, nothing is sent |
| `headers` | — | An object, or a function (it can be async) if they change |
| `method` | `'POST'` | |
| `body` | `{ logs }` | `logs => …` to send the format your server expects |
| `timeout` | `10000` | Longest wait for an answer, in ms |
| `retry` | `3` | A number, or `{ times, delay, maxDelay }` |
| `size` | `20` | How many logs go together at most |
| `every` | `5000` | How long a log waits for others, in ms. Errors are sent at once |
| `maxQueue` | `500` | Logs kept without a connection; after that, the oldest are dropped |
| `storage` | memory | For example `AsyncStorage`: logs survive closing the app |
| `storageKey` | the URL | Needed if two destinations share a URL |
| `level`, `only` | all | Which logs are sent: `level: 'error'`, `only: ['payment']` |
| `onError` | — | `(error, logs, dropped) => …` |

```ts
http({
  url: 'https://my-api.com/logs',
  headers: async () => ({ Authorization: `Bearer ${await getToken()}` }),
  retry: { times: 5, delay: 1000, maxDelay: 30000 },
  storage: AsyncStorage,
})
```

**When it fails**

| What happened | What it does |
|---|---|
| No connection or no answer | Retries, and then keeps the logs until there is a connection |
| `408`, `425`, `429` or `5xx` | Retries, waiting longer every time (and respecting `Retry-After`). If all retries fail, that batch is dropped |
| Another `4xx`, such as `401` | Does not retry: it would fail again. That batch is dropped |

Waiting logs are also sent when the user leaves the app.

## Your own `send`

`http` is ready to use, but `send` can be anything you want: a function that receives each log, ready for JSON and with private data hidden.

```ts
createLogger({
  send: ({ type, args, extra }) => myApi.save({ type, args, extra }),
});
```

| You want… | Use |
|---|---|
| To receive the logs one by one | `send: log => …` |
| The same, but only some of them | `send: { level: 'error', send: log => … }`, or with `only: ['payment']` |
| To receive them in groups, with a queue and retries | `send: batch(logs => …)` |
| To send them to several places | `send: [http({ url }), log => …]` |

With `batch` you make one like `http`, your way, and use it wherever you want:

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

- **Return the response or the promise.** That is how `batch` knows it failed and tries again, with the same rules as `http`. It works with `fetch`, `axios` or any function that throws.
- `batch` takes the options of `http` for the queue, retries and filters, from `retry` to `onError`.
- A plain function does not retry. If it fails, it warns once in the console and your app goes on.

### Saving them to a file

React Native cannot write files by itself, and this library does not install any other. Use the one you already have. For example, with `expo-file-system`:

```ts
import { File, Paths } from 'expo-file-system'; // npx expo install expo-file-system
import { batch, createLogger } from '@elberpg/ex-logger';

const file = new File(Paths.document, 'logs.txt');

createLogger({
  send: batch(logs => file.write(logs.map(log => JSON.stringify(log) + '\n').join(''), { append: true })),
});
```

`batch` writes them in order, one log per line. The file grows without a limit: delete it now and then with `file.delete()`.

## Where it prints and where it sends

The console and the sending are separate, and each one can be turned off:

| You want… | Use |
|---|---|
| Only to send, with no console | `console: false` |
| The console only in development | `console: __DEV__` |
| The console only from warnings up | `console: 'warn'` |
| To print your way | `console: (type, args, extra) => …`. An empty function prints nothing |
| To send only in production | `send: !__DEV__ && http({ url })` |

`__DEV__` belongs to Expo and React Native. On the web and Node, see [your platform](#on-each-platform).

## Prepare what is sent

`prepare` receives each log and returns what you want to add to it: a name, the kind of error or anything you need. You keep writing a normal log and the console does not change.

```ts
createLogger({
  prepare: (log, args, extra) => ({
    name: extra.name ?? 'shop',
    errorType: args.some(arg => arg instanceof ApiError) ? 'api' : undefined,
  }),
  send: http({ url }),
});

L.error('Could not pay', error);
L.with({ name: 'payments' }).error('Could not pay', error); // name: 'payments'
```

Your server receives the usual log plus yours. The first one looks like this:

```json
{ "type": "error", "name": "shop", "errorType": "api", "args": ["Could not pay", { … }], … }
```

- `log` is the finished log. `args` and `extra` are the same ones it has inside, but untouched: an error is still an `Error`.
- If you return a field that already exists, such as `args`, it is replaced. Anything `undefined` is not added.
- It runs once, when the log is created, not on every retry. It cannot be async.
- If it fails, the log is sent without your fields. Private keys are hidden here too.

To change the format of the whole request, use `body`.

## Interceptors

They receive every log before it is sent. Return a log to change it, `false` to discard it, or nothing to let it through.

```ts
createLogger({
  intercept: log => {
    if (log.args[0] === 'ping') return false;
    return { ...log, version: '1.4.0' };
  },
  send: http({ url }),
});
```

## More data in every log

It goes in `extra`:

```ts
createLogger({ extra: () => ({ screen: currentScreen }), send });

L.setExtra({ userId: 7 });                // from now on, for example after signing in
L.with({ order: 25 }).info('Confirmed');  // only here
```

### One extra for a whole screen

`L.with()` returns another complete logger. Create it once at the top of the screen, and everything that comes from it has the same data, with no need to repeat it:

```tsx
import { L } from './logger';

const log = L.with({ screen: 'Card' });

export function CardScreen() {
  const pay = async () => {
    log.info('Paying');                      // extra: { screen: 'Card' }
    try {
      await sendPayment();
      log.with({ id: 25 }).payment('Paid');  // extra: { screen: 'Card', id: 25 }
    } catch (error) {
      log.error(error);                      // extra: { screen: 'Card' }
    }
  };
  // …
}
```

Each screen can have its own, and they do not mix. Export it if you use it in several files.

## The rest of `createLogger`

| Option | Default | What it does |
|---|---|---|
| `console` | `true` | [What it prints](#where-it-prints-and-where-it-sends): `false`, a level or your own function |
| `level` | `'debug'` | Ignores what is below, in the console and in what is sent |
| `redact` | the usual ones | More keys to hide: `['taxId']`. `false` hides nothing |
| `captureConsole` | `false` | Also sends what the app prints with `console` |
| `captureErrors` | `false` | Also sends errors nobody caught |

`L.flush()` sends now what is waiting. `L.stop()` stops sending and gives the console back.

---

## Good to know

- **The headers travel inside your app**, and anyone can read them. Use a key that can only write logs.
- **Private data**: keys such as `password`, `token`, `authorization` or `cardNumber` are sent as `[hidden]`. This looks at the names of the keys, not at the text of a message, and the console still shows everything.
- **Duplicates**: if the server saves the logs but its answer is lost, they are sent again with the same `id`. Use it to ignore repeated ones.
- **Crashes**: an error that closes the app may not have time to be sent. With `storage`, it is more likely to arrive the next time the app opens.
- **Line numbers**: the console shows the line of the logger, not yours.

## License

MIT
