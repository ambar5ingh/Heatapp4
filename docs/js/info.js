// Text behind the "i" buttons and the methodology section.
export const INFO = {
  dates: ['Date range', 'Applies to every tab and every figure. Dates are inclusive and in India Standard Time. You can only pick dates that have readings.'],
  hours: ['Hours', 'Limits every figure to part of the day, for example 08:00 to 20:00. A window such as 22:00 to 06:00 runs past midnight. Shift names can be added once the factory shares its schedule.'],
  ref: ['Outdoor reference', 'The outdoor figures come from a Surat weather station. If the unit has its own outdoor sensor, you can switch to it here. The two are never mixed.'],
  coverage: ['Valid coverage', 'Share of the expected sampling intervals in this period that have a valid temperature and humidity pair, across all indoor sensors with a device ID. Gaps are left out, never filled or set to zero.'],
  indoor: ['Indoor averages', 'In each time interval the valid indoor sensors are averaged with equal weight. Those values are then averaged over the period. Outdoor sensors are excluded.'],
  outdoor: ['Outdoor reference averages', 'Averages over only those intervals where both the reference and the indoor mean are valid, so the two sides can be compared. Shows N/A when there is no reference.'],
  matrix: ['Floor-wise heat matrix', 'One tile per indoor sensor, highest floor first. Colour shows EHI only, on a fixed scale that does not change with dates or floors. Grey means no data or too little data. Click a tile for details.'],
  matstat: ['Value shown on the tiles', 'Temperature, humidity and EHI are each summarised on their own. With Maximum, for example, the three numbers may come from different moments.'],
  obs: ['Key observations', 'Worked out from the selected dates and hours. An item shows N/A when there is not enough data for a fair comparison.'],
  thr: ['EHI threshold', 'The EHI value used for “longest time above” and the exceedance columns. It is a number for exploring the data. It is not a safety limit.'],
  loc: ['Monitoring locations', 'Tick single sensors, a whole floor or a whole process, in any mix. The same choice is used on the Temporal and Distribution tabs.'],
  res: ['Time interval', 'How readings are grouped along the time axis. Auto uses hourly for up to 2 days, daily for up to 120 days and weekly beyond that.'],
  stat: ['Value type', 'The figure calculated inside each time interval. It is switched off for raw readings because there is nothing to summarise.'],
  view: ['Timeline or typical day', 'Timeline follows the selected dates. Typical 24-hour day groups all selected dates by hour, 00 to 23. The shaded area is the lowest to highest reading at that hour.'],
  lines: ['Line charts', 'The three charts share one time axis and the same colours. Drag to zoom, or switch to Pan and drag to move. Click a legend item to hide it. A break in a line is missing data.'],
  heat: ['Date and hour heat map', 'Each column is a date and each row an hour. Colour is the hourly mean on a fixed scale. Grey cells have no valid data. Click a cell to open that day in the line charts.'],
  box: ['Box-and-whisker plot', 'The box covers the middle half of the values (Q1 to Q3) and the dark line is the median. The whiskers go to the true minimum and maximum.'],
  group: ['Group by', 'Process or floor groups average their sensors with equal weight in each time interval before any statistic is calculated.'],
  bands: ['Time in EHI bands', 'Share or hours of valid monitored time in each band. These are hours of monitoring at a location, not hours of worker exposure. Band limits are proposals until approved.'],
  table: ['Statistical summary', 'Exact values behind the charts above. Click a column heading to sort. Use Columns to add the exceedance figures.'],
  register: ['Sensor register', 'Read-only list of the sensors in this unit. Start date is the first valid reading unless an installation date is supplied. Status is Unknown until the feed supplies one or an offline rule is agreed.'],
  export: ['Export data', 'Starts from the dates at the top of the page. You can change dates here for the download only. Every file includes units, time zone, coverage and settings.'],
  import: ['Load your own file', 'Opens a CSV in this browser only. Nothing is uploaded. It needs columns for sensor ID, timestamp, temperature and humidity. Times without a zone are read as IST.'],
};

export function methodHTML(cfg, ds, bandList) {
  const q = ds.quality, item = (t, b, open) => `<details class="acc"${open ? ' open' : ''}><summary>${t}</summary><div>${b}</div></details>`;
  return item('Extended Heat Index (EHI)', `
    <p>EHI is an “apparent temperature”: the temperature of drier reference air that would put the same strain on the body's cooling as the measured temperature and humidity. It extends the heat index used in weather reports to very hot and humid conditions, where the older index stops working.</p>
    <p><b>Source.</b> Lu, Y.-C. and Romps, D. M. (2022), <a href="https://journals.ametsoc.org/view/journals/apme/61/10/JAMC-D-22-0021.1.xml" target="_blank" rel="noopener">Extending the Heat Index</a>, Journal of Applied Meteorology and Climatology, 61(10), 1367–1383. The calculation is a port of the same authors' later <a href="https://heatindex.org" target="_blank" rel="noopener">heatindex 0.0.2</a> package (2025) and is tested against it. The authors state that it matches the 2022 values for air above 27 °C, with minor differences in cooler air.</p>
    <div class="method-eq">EHI = f(T in °C, RH in %), calculated for every valid pair of readings, then averaged.
It is never calculated from an averaged T and an averaged RH.</div>
    <p><b>Assumptions.</b> A healthy adult walking (180 W per m² of skin), in the shade, with light wind, enough water and ideal clothing for the conditions.</p>
    <p><b>Limits.</b> EHI describes the environment at the sensor. It does not include radiant heat from machines, workload, protective clothing or an individual's health. It is not a measure of worker exposure and not a validated occupational risk classification.</p>`, true)
  + item('Data processing and quality', `
    <ul><li>A reading counts only if temperature and humidity are both present, humidity is 0–100% and temperature is ${cfg.tempRange[0]}–${cfg.tempRange[1]} °C (to be replaced with the manufacturer's limits).</li>
    <li>Suspect values and duplicates are flagged and left out. Missing data is never replaced with zero or an estimate.</li>
    ${ds.meta.averaged ? `<li>To keep the page fast, raw readings (about every 2 minutes) are stored as ${ds.meta.averaged}-minute averages. EHI is calculated for each raw reading first, then averaged. Short peaks can be slightly higher than shown.</li>` : ''}
    <li>Readings are placed on a shared ${ds.dt}-minute grid in India Standard Time (UTC+05:30). Each valid slot counts as ${ds.dt} minutes.</li>
    <li>P95 and quartiles use linear interpolation between ordered values. Standard deviation is the sample value.</li></ul>
    <table class="tbl"><thead><tr><th>Check</th><th class="num">Readings</th></tr></thead><tbody>
    ${[['Received', q.total], ['Valid', q.valid], ['Temperature or humidity missing', q.missing], ['Humidity outside 0–100%', q.rhRange], ['Temperature outside limits', q.tempRange], ['Duplicate', q.duplicate], ['Unreadable or future time', q.badTime + q.future], ['Sensor not in the register', q.unknownId]].map(([a, b]) => `<tr><td>${a}</td><td class="num">${b.toLocaleString('en-IN')}</td></tr>`).join('')}</tbody></table>`)
  + item('Aggregation, coverage and missing data', `
    <ul><li><b>Indoor mean, floors and processes:</b> equal-weight mean of valid sensors in each interval, then summarised over time.</li>
    <li><b>Coverage:</b> valid intervals divided by expected intervals in the selected dates and hours.</li>
    <li><b>Minimum coverage:</b> a mean, a chart point or a comparison needs at least ${cfg.minCoverage * 100}% coverage (proposed). Below that it is shown as missing.</li>
    <li><b>Longest time above the threshold:</b> a single missing interval ends the episode.</li>
    <li><b>Change from the previous period:</b> compares with the same number of days immediately before, cut at the same time of day.</li>
    <li><b>Outdoor reference:</b> a station report is held for at most one hour, then treated as missing.</li></ul>`)
  + item('Colour bands', `<p>${cfg.bandsApproved ? 'Approved EHI bands.' : 'These limits are proposals and need approval. They are not NOAA warning categories and carry no health meaning.'}</p>${bandList}<p>Edit <code>docs/config/unit.js</code> to change them; every tile, chart and export follows.</p>`);
}
