/**
 * "Now" on the Indian wall clock, in the same convention as a pass window.
 *
 * Visitor passes store validFrom / validTo from a zone-less "YYYY-MM-DDTHH:mm"
 * the user typed (Indian wall-clock time), parsed in the server's own time
 * zone. Comparing the real instant (new Date()) with them is off by the
 * server's UTC offset — 5h30 on a UTC server. This builds a Date whose
 * server-local fields are the current Indian time, which is what such a
 * string would have produced, so the comparison is right on any server.
 */
export function istWallNow(): Date {
  const ist = new Date(Date.now() + 330 * 60_000);
  return new Date(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), ist.getUTCHours(), ist.getUTCMinutes(), ist.getUTCSeconds());
}
