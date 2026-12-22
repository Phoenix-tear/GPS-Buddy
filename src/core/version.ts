/** Text shown to the user for the app version, for example "Version 1.0.12". */
export function formatVersion(version: string): string {
  const clean = version.trim().replace(/^v/i, '');
  return clean ? `Version ${clean}` : 'Version unknown';
}
