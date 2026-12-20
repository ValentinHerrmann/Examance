/** Pure version helpers shared by the app and the connector (versions are bare semver, previews add a `-…` suffix). */

/** The major version, or null when *version* does not start with one (a leading "v" is allowed). */
export function majorOf(version: string): number | null {
  const match = /^v?(\d+)\./.exec(version.split('-')[0]);
  return match ? Number(match[1]) : null;
}

/** Whether *a*'s major.minor.patch is above *b*'s; suffixes are ignored. */
export function isNewerCore(a: string, b: string): boolean {
  const pa = a.split(/[.+-]/).slice(0, 3).map(Number);
  const pb = b.split(/[.+-]/).slice(0, 3).map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
}
