# Indoor Heat Monitoring: Unit 4

Static dashboard (plain HTML, CSS and JavaScript, no build step) for indoor temperature, relative humidity and Extended Heat Index (EHI) in one textile unit. It follows the "Indoor Heat Monitoring Final Dashboard Guide" deck, with the look of the India Sustainable Mobility Dashboard and the deck's colours.

**Data:** real sensor readings, averaged over 10 minutes, up to the `refreshed` time in `docs/data/manifest.json`. They update by themselves: see "Automatic updates". The outdoor reference is the Surat Airport (VASU) METAR. `pipeline/build_data.mjs` turns raw exports into the files in `docs/data/`. With `"mode": "demo"` in the manifest the site shows invented data under a banner.

## Automatic updates

- **GitHub (on now):** `.github/workflows/deploy.yml` runs `pipeline/refresh.mjs` on a 10-minute schedule and publishes the result. In practice GitHub has started it only every 5 hours or so. Once a week it also saves the readings in this repository.
- **Every minute (optional):** GitHub Pages can't do this alone, because Oizom refuses calls from other websites. Paste `worker/dist/oizom-live.js` into a Cloudflare Worker and set its address as `liveUrl` in `docs/config/unit.js`. One Worker serves both units.
- Open pages check for new data every minute and redraw, except while a menu or field is in use.
- The sensors report about every 2 minutes. Readings come from Oizom's public viewer, not an official API, so a change there can stop the updates.

## Tabs

1. **Overview**: six averages (indoor and outdoor reference), floor-wise heat matrix, six key observations.
2. **Temporal Analysis**: three linked line charts, typical 24-hour day, date and hour heat map.
3. **Heat Distribution & Severity**: box plot (min to max whiskers), time in EHI bands, summary table.
4. **Sensors, Methodology & Export**: register, method, downloads, and loading a CSV in the browser.

## Run and test

```
cd docs && python3 -m http.server 8000     # open http://localhost:8000
npm test                                   # calculations and EHI, needs Node 22, no packages
```

Pushing to `main` runs the tests and publishes `docs/` to GitHub Pages (Settings, Pages, Source: GitHub Actions).

## Connect real readings

1. Put one or more CSV files in `docs/data/`. Columns: sensor ID, timestamp, temperature (°C), humidity (%), and optionally status. Sensor IDs work with or without `AIROWL_`. Times without a zone are read as IST.
2. Optional: add a Surat weather station CSV with timestamp, temperature and humidity.
3. Replace `docs/data/manifest.json`:

```json
{
  "mode": "live",
  "source": "Airowl sensor export",
  "refreshed": "2026-12-29 12:00",
  "readings": ["readings-2026-12.csv"],
  "surat": { "file": "surat.csv", "station": "Station name and source" }
}
```

Leave out `surat` and the outdoor tiles show N/A. The repository and the site are public, so anything placed here is public.

## Settings to approve

`docs/config/unit.js` holds the sensor register and the values the deck lists under "To check": EHI band limits (35, 45, 55 °C), threshold (45 °C), minimum coverage (50%), temperature limits and the offline rule. All are proposals. The limits are not NOAA warning categories and not safety limits.

## EHI

Lu, Y.-C. and Romps, D. M. (2022), [Extending the Heat Index](https://journals.ametsoc.org/view/journals/apme/61/10/JAMC-D-22-0021.1.xml). `docs/js/ehi.js` is a port of the same authors' later [heatindex](https://heatindex.org) 0.0.2 package (MIT licence), which they state matches the 2022 values for air above 27 °C with minor differences in cooler air. `tests/` checks the port against that package.
