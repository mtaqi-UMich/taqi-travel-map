import type { StyleSpecification } from 'maplibre-gl'
import { COUNTRIES_URL } from './countries'

/**
 * A dark, Apple Maps / Photos–inspired basemap built on free OpenFreeMap tiles (no API key).
 * Navy oceans, teal-green land, sandy deserts, pale ice and soft white labels.
 * Tweak the colours in MAP_COLORS to taste.
 */
export const MAP_COLORS = {
  ocean: '#24468a', // shallow water near the coast
  oceanDeep: '#0a1641',
  /** Ocean colour by depth in metres, lightest (continental shelf) to darkest (deep ocean). */
  depth: { 200: '#1e3c7c', 1000: '#19336d', 2000: '#152c62', 3000: '#122658', 4000: '#0f214f', 5000: '#0c1c46', 6000: '#0a173d' } as Record<number, string>,
  river: '#18306f',
  landLow: '#2b7465', // land colour when zoomed far out
  landMid: '#24504b',
  landHigh: '#1d2f33', // land colour at street level
  forest: '#2c6150',
  grass: '#336b55',
  sand: '#8c8463',
  ice: '#c7d2e3',
  park: '#2b5e48',
  /** Wash laid over countries Taqi hasn't been to yet, so they read as greyed-out / "locked". */
  locked: '#2a3038',
  lockedOpacity: 0.78,
  building: '#2b3a42',
  roadMinor: '#3d4d58',
  roadMajor: '#56677a',
  roadMotorway: '#7a8296',
  border: 'rgba(205, 215, 235, 0.45)',
  label: '#eef1f6',
  labelHalo: 'rgba(8, 16, 40, 0.85)',
  labelMuted: '#b9c3d4',
  waterLabel: '#6f8fda',
}

const C = MAP_COLORS
export const LOCKED_LAYER = 'locked-countries'
const OFM = 'https://tiles.openfreemap.org'
const name = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']]

export function buildMapStyle(): StyleSpecification {
  return {
    version: 8,
    glyphs: `${OFM}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      relief: {
        type: 'raster',
        tiles: [`${OFM}/natural_earth/ne2sr/{z}/{x}/{y}.png`],
        tileSize: 256,
        maxzoom: 6,
        attribution: '<a href="https://www.naturalearthdata.com/">Natural Earth</a>',
      },
      omt: { type: 'vector', url: `${OFM}/planet` },
      // Natural Earth ocean depth contours (public/data/bathymetry.geojson), for Apple-style depth shading.
      // Natural Earth country shapes, used to grey out countries not yet visited (see src/lib/countries.ts).
      countries: { type: 'geojson', data: COUNTRIES_URL, tolerance: 0.5, buffer: 16 },
      bathymetry: { type: 'geojson', data: '/data/bathymetry.geojson', tolerance: 0.6, buffer: 32, attribution: 'Bathymetry: Natural Earth' },
    },
    layers: [
      {
        id: 'land',
        type: 'background',
        paint: { 'background-color': ['interpolate', ['linear'], ['zoom'], 0, C.landLow, 6, C.landMid, 11, C.landHigh] },
      },
      // Natural Earth shaded relief gives the green / tan / white "globe" look at world zoom.
      {
        id: 'relief',
        type: 'raster',
        source: 'relief',
        maxzoom: 9,
        paint: {
          'raster-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.55, 5, 0.5, 8, 0],
          'raster-saturation': 0.5,
          'raster-brightness-max': 0.72,
          'raster-brightness-min': 0,
          'raster-contrast': 0.1,
          'raster-fade-duration': 200,
        },
      },
      { id: 'forest', type: 'fill', source: 'omt', 'source-layer': 'landcover', minzoom: 6, filter: ['==', ['get', 'class'], 'wood'], paint: { 'fill-color': C.forest, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0, 8, 0.55] } },
      { id: 'grass', type: 'fill', source: 'omt', 'source-layer': 'landcover', minzoom: 6, filter: ['==', ['get', 'class'], 'grass'], paint: { 'fill-color': C.grass, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0, 8, 0.45] } },
      { id: 'sand', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'sand'], paint: { 'fill-color': C.sand, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0, 7, 0.6] } },
      { id: 'ice', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'ice'], paint: { 'fill-color': C.ice, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.55, 6, 0.85] } },
      { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', minzoom: 7, paint: { 'fill-color': C.park, 'fill-opacity': 0.55 } },
      // Countries Taqi hasn't visited get a cool grey wash. Starts empty; Map.tsx sets the filter once places load.
      // It sits under the water layers so ragged coastlines are hidden, and fades out at city zoom.
      {
        id: LOCKED_LAYER,
        type: 'fill',
        source: 'countries',
        maxzoom: 10,
        filter: ['==', ['get', 'id'], '__none__'],
        paint: {
          'fill-color': C.locked,
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 0, C.lockedOpacity, 6, C.lockedOpacity * 0.85, 9, 0],
          'fill-antialias': false,
        },
      },
      {
        id: 'water',
        type: 'fill',
        source: 'omt',
        'source-layer': 'water',
        filter: ['!=', ['get', 'brunnel'], 'tunnel'],
        paint: { 'fill-color': ['interpolate', ['linear'], ['zoom'], 7, C.ocean, 10, '#142a63'], 'fill-antialias': true },
      },
      {
        id: 'ocean-depth',
        type: 'fill',
        source: 'bathymetry',
        maxzoom: 10,
        layout: { 'fill-sort-key': ['get', 'depth'] },
        paint: {
          'fill-color': ['match', ['get', 'depth'], ...Object.entries(C.depth).flatMap(([d, c]) => [Number(d), c]), C.oceanDeep] as unknown as string,
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 7, 1, 10, 0],
          'fill-antialias': false,
        },
      },
      { id: 'river', type: 'line', source: 'omt', 'source-layer': 'waterway', minzoom: 8, paint: { 'line-color': C.river, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 14, 3] } },
      { id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': C.building, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, 0.8] } },
      {
        id: 'road-minor',
        type: 'line',
        source: 'omt',
        'source-layer': 'transportation',
        minzoom: 12,
        filter: ['match', ['get', 'class'], ['minor', 'service', 'tertiary'], true, false],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.roadMinor, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 0.5, 18, 10] },
      },
      {
        id: 'road-major',
        type: 'line',
        source: 'omt',
        'source-layer': 'transportation',
        minzoom: 7,
        filter: ['match', ['get', 'class'], ['primary', 'secondary', 'trunk'], true, false],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.roadMajor, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0.3, 10, 0.9], 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 7, 0.4, 18, 14] },
      },
      {
        id: 'road-motorway',
        type: 'line',
        source: 'omt',
        'source-layer': 'transportation',
        minzoom: 6,
        filter: ['==', ['get', 'class'], 'motorway'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.roadMotorway, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.3, 9, 0.85], 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 6, 0.5, 18, 16] },
      },
      {
        id: 'border-country',
        type: 'line',
        source: 'omt',
        'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        layout: { 'line-join': 'round' },
        paint: { 'line-color': C.border, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.5, 6, 1.2, 12, 2] },
      },
      {
        id: 'border-state',
        type: 'line',
        source: 'omt',
        'source-layer': 'boundary',
        minzoom: 3,
        filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': C.border, 'line-opacity': 0.45, 'line-dasharray': [2, 2], 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.4, 10, 1.2] },
      },
      {
        id: 'water-label',
        type: 'symbol',
        source: 'omt',
        'source-layer': 'water_name',
        filter: ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false],
        layout: {
          'text-field': name,
          'text-font': ['Noto Sans Italic'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 0, 11, 6, 15],
          'text-letter-spacing': 0.12,
          'text-max-width': 6,
        },
        paint: { 'text-color': C.waterLabel, 'text-halo-color': 'rgba(8,16,40,0.4)', 'text-halo-width': 0.8 },
      },
      {
        id: 'label-continent',
        type: 'symbol',
        source: 'omt',
        'source-layer': 'place',
        maxzoom: 3,
        filter: ['all', ['==', ['get', 'class'], 'continent'], ['!', ['in', ['get', 'name:en'], ['literal', ['Americas', 'Afro-Eurasia', 'Eurasia']]]]],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Bold'], 'text-size': 15, 'text-transform': 'uppercase', 'text-letter-spacing': 0.45, 'text-max-width': 8 },
        paint: { 'text-color': C.labelMuted, 'text-halo-color': C.labelHalo, 'text-halo-width': 1, 'text-opacity': 0.85 },
      },
      {
        id: 'label-state',
        type: 'symbol',
        source: 'omt',
        'source-layer': 'place',
        minzoom: 4.5,
        maxzoom: 8,
        filter: ['==', ['get', 'class'], 'state'],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 5, 10, 8, 13], 'text-transform': 'uppercase', 'text-letter-spacing': 0.25, 'text-max-width': 8 },
        paint: { 'text-color': C.labelMuted, 'text-opacity': 0.7, 'text-halo-color': C.labelHalo, 'text-halo-width': 1 },
      },
      {
        id: 'label-small',
        type: 'symbol',
        source: 'omt',
        'source-layer': 'place',
        minzoom: 10,
        filter: ['match', ['get', 'class'], ['town', 'village', 'suburb', 'neighbourhood'], true, false],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 10, 11, 15, 14], 'text-max-width': 8 },
        paint: { 'text-color': C.labelMuted, 'text-halo-color': C.labelHalo, 'text-halo-width': 1.2 },
      },
      {
        id: 'label-city',
        type: 'symbol',
        source: 'omt',
        'source-layer': 'place',
        minzoom: 2,
        // Only the biggest cities when zoomed out, like Apple Maps.
        filter: ['all', ['==', ['get', 'class'], 'city'], ['<=', ['coalesce', ['get', 'rank'], 99], ['step', ['zoom'], 3, 4, 5, 6, 99]]],
        layout: {
          'text-field': name,
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 3, 11, 8, 15, 12, 19],
          'text-max-width': 8,
          'symbol-sort-key': ['get', 'rank'],
        },
        paint: { 'text-color': C.label, 'text-halo-color': C.labelHalo, 'text-halo-width': 1.4 },
      },
      {
        id: 'label-country',
        type: 'symbol',
        source: 'omt',
        'source-layer': 'place',
        minzoom: 3.5,
        maxzoom: 7,
        filter: ['==', ['get', 'class'], 'country'],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 2, 10, 6, 15], 'text-transform': 'uppercase', 'text-letter-spacing': 0.3, 'text-max-width': 7 },
        paint: { 'text-color': C.labelMuted, 'text-halo-color': C.labelHalo, 'text-halo-width': 1.2 },
      },
    ],
  } as StyleSpecification
}
