export const COMPONENT_TYPE_OPTIONS = [
  { value: "FIXED", label: "Fixed" },
  { value: "VARIABLE", label: "Variable" },
  { value: "BONUS", label: "Bonus" },
  { value: "EMPLOYER_CONTRIBUTION", label: "Employer Contribution" },
  { value: "OTHER", label: "Other" },
];

export const FREQUENCY_OPTIONS = [
  { value: "ANNUAL", label: "Annual" },
  { value: "MONTHLY", label: "Monthly (×12)" },
  { value: "ONE_TIME", label: "One-time" },
];

export function computePackagePreview(components = []) {
  let fixedMinor = 0;
  let variableMinor = 0;
  let bonusMinor = 0;
  let otherMinor = 0;
  let nonCtcMinor = 0;

  for (const comp of Array.isArray(components) ? components : []) {
    const num = Number(comp?.amount || 0);
    if (!Number.isFinite(num) || num < 0) continue;
    const minor = Math.round(num * 100);
    const annualMinor = comp?.frequency === "MONTHLY" ? minor * 12 : minor;

    if (comp?.included_in_ctc === false) {
      nonCtcMinor += annualMinor;
      continue;
    }
    const type = String(comp?.component_type || "FIXED").toUpperCase();
    if (type === "BONUS") bonusMinor += annualMinor;
    else if (type === "VARIABLE") variableMinor += annualMinor;
    else if (type === "OTHER") otherMinor += annualMinor;
    else fixedMinor += annualMinor;
  }

  const totalMinor = fixedMinor + variableMinor + bonusMinor + otherMinor;
  const toVal = (m) => Number((m / 100).toFixed(2));

  return {
    fixedCtc: toVal(fixedMinor),
    variableCtc: toVal(variableMinor),
    bonusTotal: toVal(bonusMinor),
    otherTotal: toVal(otherMinor),
    totalCtc: toVal(totalMinor),
    nonCtcBenefits: toVal(nonCtcMinor),
  };
}

export function validatePackageComponents(components = []) {
  if (!Array.isArray(components) || components.length === 0) {
    return { valid: false, error: "At least one package component is required" };
  }
  const seen = new Set();
  for (let i = 0; i < components.length; i += 1) {
    const c = components[i];
    const name = String(c?.name || "").trim();
    if (!name) return { valid: false, error: `Component #${i + 1} requires a name` };
    const lower = name.toLowerCase();
    if (seen.has(lower)) return { valid: false, error: `Duplicate component: ${name}` };
    seen.add(lower);

    const amount = Number(c?.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      return { valid: false, error: `Invalid amount for component '${name}'` };
    }
  }
  return { valid: true, error: null };
}
