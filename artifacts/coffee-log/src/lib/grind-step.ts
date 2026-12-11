// GRD-1 (Phase 2A S4): the Log Shot grind-setting stepper follows the selected
// grinder's stored adjustment model instead of a fixed 0.01 step.
//
// Rules (display/step only — stored shot values are never rewritten):
//   1. A positive `grindStepIncrement` (marker spacing) is the step.
//   2. Otherwise `grindSettingPrecision` (decimal places, 0–3) gives 10^-precision.
//   3. Otherwise, or with no grinder selected, the historical 0.01.
// +/- results are rounded to the grinder's precision when set (else to the
// step's own decimals) so float noise like 2.3300000001 never appears. Typed
// values are left exactly as typed. Dependency-free for api-server tests.

export const FALLBACK_GRIND_STEP = 0.01;

export interface GrinderAdjustment {
  grindSettingPrecision?: number | null;
  grindStepIncrement?: number | null;
}

function validPrecision(p: number | null | undefined): p is number {
  return p != null && Number.isInteger(p) && p >= 0 && p <= 3;
}

export function grindStepFor(grinder?: GrinderAdjustment | null): number {
  const inc = grinder?.grindStepIncrement;
  if (inc != null && Number.isFinite(inc) && inc > 0) return inc;
  if (validPrecision(grinder?.grindSettingPrecision)) return Math.pow(10, -grinder!.grindSettingPrecision!);
  return FALLBACK_GRIND_STEP;
}

function decimalsOf(n: number): number {
  const s = String(n);
  if (s.includes("e-")) return Number(s.split("e-")[1]);
  return s.includes(".") ? s.split(".")[1]!.length : 0;
}

/** Decimal places used to round stepper output for this grinder. */
export function grindDecimalsFor(grinder?: GrinderAdjustment | null): number {
  if (validPrecision(grinder?.grindSettingPrecision)) {
    // Never round coarser than the step itself (e.g. increment 0.25 with precision 1).
    return Math.max(grinder!.grindSettingPrecision!, decimalsOf(grindStepFor(grinder)));
  }
  return decimalsOf(grindStepFor(grinder));
}

export function roundGrindSetting(value: number, grinder?: GrinderAdjustment | null): number {
  const factor = Math.pow(10, grindDecimalsFor(grinder));
  return Math.round(value * factor) / factor;
}

export function describeGrindStep(grinder?: GrinderAdjustment | null, grinderLabel?: string): string {
  const step = grindStepFor(grinder);
  const inc = grinder?.grindStepIncrement;
  if (inc != null && inc > 0) return `Steps by ${step} (${grinderLabel ?? "this grinder"}'s marker spacing from Equipment).`;
  if (validPrecision(grinder?.grindSettingPrecision)) return `Steps by ${step} (${grinderLabel ?? "this grinder"}'s precision from Equipment).`;
  return grinder
    ? `Steps by ${step}. Set this grinder's precision or marker spacing in Equipment to change it.`
    : `Steps by ${step}. Select a grinder to use its precision from Equipment.`;
}

// Marker grinders whose spacing is a rounded fraction of a whole number (0.33 =
// three marks per number) step 1 → 1.33 → 1.66 → 2, not 1.99 → 2.32: the last
// mark rolls over to the next integer. Returns the marks per integer, or null
// when the increment does not divide a whole number (within 0.02).
function marksPerInteger(grinder?: GrinderAdjustment | null): number | null {
  const inc = grinder?.grindStepIncrement;
  if (inc == null || !Number.isFinite(inc) || inc <= 0 || inc >= 1) return null;
  const n = Math.round(1 / inc);
  return n >= 2 && Math.abs(n * inc - 1) <= 0.02 ? n : null;
}

/** The +/- result for the grind stepper: rolls marker steps over to the next integer. */
export function nextGrindSetting(base: number, direction: 1 | -1, grinder?: GrinderAdjustment | null): number {
  const n = marksPerInteger(grinder);
  if (n == null) return roundGrindSetting(base + direction * grindStepFor(grinder), grinder);
  const inc = grinder!.grindStepIncrement!;
  const eps = 1e-6;
  let whole = Math.floor(base + eps);
  const markPos = (base - whole) / inc;
  // From an off-mark value, move to the nearest mark in the pressed direction.
  let mark = direction === 1 ? Math.floor(markPos + eps) + 1 : Math.ceil(markPos - eps) - 1;
  if (mark >= n) { whole += 1; mark = 0; }
  if (mark < 0) { whole -= 1; mark = n - 1; }
  return roundGrindSetting(whole + mark * inc, grinder);
}
