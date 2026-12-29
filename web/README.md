# Redline website

Next.js and TypeScript, exported as static pages, plus one server function for the optional live analyst.

```bash
npm ci
../scripts/fetch_site_data.sh   # data, search model and runtime, about 100 MB
npm run dev     # http://localhost:3000
npm run lint
npm run build   # writes out/, including the analyst function
```

| Folder | Contents |
|---|---|
| `app/`, `components/` | Pages and interactive parts |
| `lib/` | Search, redline and backtest code that runs in the browser |
| `server/` | The live analyst: tools, checks and spending limits |
| `data/` | Results written by the Python pipeline |

See the [main README](../README.md) for how it works and what was found.
