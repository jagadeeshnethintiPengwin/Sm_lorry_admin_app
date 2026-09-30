/**
 * Sheet names for a workbook of several reports.
 *
 * Excel refuses `\ / ? * [ ] :` in a sheet name, caps it at 31 characters, and
 * refuses two sheets with the same name (ignoring case). A title that breaks
 * any of those would fail the whole export at the last step, so each is
 * cleaned, cut and — if it collides — numbered.
 */
export function sheetNames(titles: readonly string[]): string[] {
  const taken = new Set<string>();
  return titles.map(title => {
    const base =
      title
        .replace(/[\\/?*[\]:]/g, ' ')
        .trim()
        .slice(0, 31) || 'Report';
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n += 1) {
      const suffix = ` (${n})`;
      name = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    }
    taken.add(name.toLowerCase());
    return name;
  });
}
