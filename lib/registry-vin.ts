const hidden = "[VIN withheld]";
const escapePattern = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Use the known vehicle identifier where available, including legacy chassis IDs.
// Also cover valid-shaped modern VINs and clearly labeled chassis/serial numbers
// in editorial copy when the database field is empty or describes a different car.
export function redactRegistryVin(value: string, knownVin?: string | null): string {
  if (!value) return value;
  const raw = knownVin?.normalize("NFKC").trim() || "";
  const known = raw.replace(/[^a-z0-9]/gi, "");
  let safe = value.normalize("NFKC").replace(/[\u200b-\u200d\u2060\ufeff]/g, "");
  if (known.length >= 3 && /\d/.test(known)) {
    const pattern = Array.from(known, escapePattern).join("[ \\t./_#\\-]*");
    safe = safe.replace(new RegExp(`(?<![A-Z0-9])${pattern}(?![A-Z0-9])`, "gi"), hidden);
  }
  safe = safe.replace(/\b(?=[A-HJ-NPR-Z0-9]{0,16}\d)[A-HJ-NPR-Z0-9]{17}\b/gi, hidden);
  return safe.replace(
    /\b((?:VIN(?:\s+(?:number|ending(?:\s+in)?|suffix|last\s+(?:four|five|six|\d+)\s+digits))?|(?:chassis|vehicle identification|serial)(?:\s+(?:number|no\.?|ID|ending(?:\s+in)?|suffix))?)\s*(?:[:#=]\s*)?)([A-Z0-9][A-Z0-9._/\-]{2,31})(?![A-Z0-9])/gi,
    (match, label: string, candidate: string) => /\d/.test(candidate) ? `${label}${hidden}` : match,
  );
}
