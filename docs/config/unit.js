// Everything that differs between units lives here. The rest of docs/ is shared code.
// Register transcribed from "Heat & Humidity Sensor list" (sheet "unit 4"); spelling tidied.
// [no. at unit, device ID, building, floor, location label, process, extras]
const rows = [
  ['1', '6EA980', null, 'Ground', 'Folding room', 'Folding'],
  ['2', '6EA98C', null, 'Ground', 'New stenter, no. 3', 'Stenter', { note: 'WiFi point' }],
  ['3', '6EA964', null, 'Ground', 'Stenter 3 end', 'Stenter'],
  ['4', '6EA96C', null, 'Ground', 'Drum washing and colour kitchen', 'Washing', { note: 'Process not running at present' }],
  ['5', '6EA990', null, 'Ground', 'Jet dyeing', 'Jet dyeing'],
  ['6', '6EA99C', null, 'Ground', 'Stenter end near jet', 'Stenter'],
  ['7', '6EA9B8', null, 'Ground', 'Decatising', 'Decatising'],
  ['8', '6EA960', null, 'Ground', 'Folding, exposed to stenter', 'Folding'],
  ['9', '6EA920', null, 'Ground', 'Stenter end, between two', 'Stenter'],
  ['10', '6EA9A0', null, 'Ground', 'Jet dyeing, corner', 'Jet dyeing'],
  ['11', '6EA97C', null, 'Ground', 'Boiler area', 'Boiler'],
  ['12', '6EA9A8', null, 'Ground', 'Outside wall in the compound', 'Outdoor', { outdoor: true }],
  ['13', '6EA928', null, 'Ground', 'Folding, outside', 'Folding'],
  ['14', '6EA994', null, 'Ground', 'Greige area near office', 'Greige'],
  ['15', null, null, 'Ground', 'Near decatising', 'Decatising', { note: 'AQI device. No device ID in the sensor list' }],
];

export default {
  unit: 'Unit 4',
  slug: 'unit4',
  city: 'Surat',
  sensors: rows.map(([no, id, building, floor, label, process, x = {}]) => ({ no, id, building, floor, label, process, ...x })),

  // ---- Settings the guide lists under "To check". All are proposals until approved. ----
  bandsApproved: false,
  bandEdges: [35, 45, 55],      // EHI °C. Band 1 < 35 ≤ Band 2 < 45 ≤ Band 3 < 55 ≤ Band 4
  threshold: 45,                // default EHI threshold for exceedance figures, °C
  minCoverage: 0.5,             // below this share of valid intervals a mean is not shown
  tempRange: [0, 70],           // °C; readings outside are flagged. Replace with the manufacturer's limits
  offlineAfterHours: null,      // e.g. 6. While null, status is "Unknown" unless the feed supplies one
};
