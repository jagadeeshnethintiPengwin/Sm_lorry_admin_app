/**
 * Google's encoded polyline, decoded into `{ latitude, longitude }` points.
 *
 * This is the standard precision-5 algorithm (the same one `@mapbox/polyline`
 * implements, and the server's `decodePolyline` in `route-deviation.ts`),
 * inlined so the admin app draws the real road without pulling in a dependency
 * for a twenty-line decode. Each coordinate is stored as a delta from the
 * last, in chunks of five bits with the low bit marking the sign.
 *
 * Lives here rather than in the directions service so pure helpers (and their
 * tests) can use it without loading the API client.
 */
export type LatLng = { latitude: number; longitude: number };

// The format is defined in bit operations; there is no clearer way to write it.
/* eslint-disable no-bitwise */
export function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 1;
    let shift = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63 - 1;
      result += byte << shift;
      shift += 5;
    } while (byte >= 0x1f);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    result = 1;
    shift = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63 - 1;
      result += byte << shift;
      shift += 5;
    } while (byte >= 0x1f);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ latitude: lat * 1e-5, longitude: lng * 1e-5 });
  }

  return points;
}
/* eslint-enable no-bitwise */
