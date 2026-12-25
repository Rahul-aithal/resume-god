/** The CSVs the server reads. Everything else in the export stays here. */
export const LINKEDIN_FILES = [
  "Profile.csv",
  "Positions.csv",
  "Skills.csv",
  "Education.csv",
  "Certifications.csv",
  "Projects.csv",
] as const;

const wanted = (path: string): string | undefined => {
  const base = path.split("/").pop() ?? path;
  return LINKEDIN_FILES.find(
    (name) => name.toLowerCase() === base.toLowerCase(),
  );
};

/**
 * Reads the CSVs out of LinkedIn's data export: the .zip itself or CSVs taken
 * out of it. Only the files in LINKEDIN_FILES are decompressed, so messages
 * and connections never leave the browser.
 */
export async function readLinkedInExport(
  files: File[],
): Promise<Array<{ name: string; text: string }>> {
  const found = new Map<string, string>();
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      // fflate only loads when someone uploads a zip.
      const { unzipSync, strFromU8 } = await import("fflate");
      const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
        filter: (entry) => wanted(entry.name) !== undefined,
      });
      for (const [path, bytes] of Object.entries(entries)) {
        found.set(wanted(path)!, strFromU8(bytes));
      }
      continue;
    }
    const name = wanted(file.name);
    if (name) found.set(name, await file.text());
  }
  return [...found].map(([name, text]) => ({ name, text }));
}
