# Changelog

## 1.1.0

- Your own `send` with `fetch`: an answer such as `500` now counts as a failure, so `batch` tries it again. Before, those logs were taken as sent.
- Your own `send` also receives what the call got, untouched, and what `L.with()` got: `(log, args, extra) => …`, the same as `prepare`.
- A wrong `send` now says so when the logger is created.
- The docs explain how to make your own `send`.
- `npx @elberpg/ex-logger` no longer writes an `EXPO_PUBLIC_` variable in projects without Expo, where it is always empty and nothing was sent.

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
