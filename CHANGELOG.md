# Changelog

## 2.0.1

- `npx @elberpg/ex-logger` now suggests `'./logger.js'` in projects with `"type": "module"`, where Node needs the extension.

## 2.0.0

What is sent is simpler. **Your server receives a different format**, so update it before you upgrade.

- Each log has `type`, `args` and `extra`. `args` is what the call received, in the same order, and replaces `message`, `data` and `error`.
- `context` is now `extra`, and `L.setContext()` is now `L.setExtra()`.
- In `prepare`, `extra` also includes the data of all the logs, not only that of `L.with()`.
- `console` also accepts your own function: `(type, args, extra) => …`. An empty one prints nothing.
- `send` can be `false`, to send only in some environments: `!__DEV__ && http({ url })`.
- Your own `send` with `fetch`: an answer such as `500` now counts as a failure, so `batch` tries it again. Before, those logs were taken as sent.
- `npx @elberpg/ex-logger` no longer writes an `EXPO_PUBLIC_` variable in projects without Expo, where it is always empty and nothing was sent.
- Node: `captureErrors` now works there too, and sends the error before the program closes.
- Web: an element of the page is sent as `[button#id]`, without the internal data of React.
- A wrong `send` now says so when the logger is created.

## 1.0.0

- First release.
- `createLogger`: works like `console` and also sends the logs. Your own types with level and icon, typed and autocompleted.
- `http`: ready-made sender with URL, headers (fixed or from a function), batches, timeout and configurable retries.
- `batch`: the same queue and retries for your own function.
- `prepare` adds your own fields, such as a name or the kind of error, to what is sent.
- Accepts anything `console.log` does, of any type and in any order, without slowing the app down with huge objects.
- Interceptors to look at, change or discard each log.
- Works offline: logs wait in memory, or in `storage` to survive closing the app.
- Private data is hidden in what is sent.
- Optional capture of `console` and of errors nobody caught.
- `npx @elberpg/ex-logger` creates your `logger.ts`.
- No dependencies and no native code. Works in Expo Go, iOS, Android and web.
