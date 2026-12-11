import React, { useEffect, useRef, useState } from "react";
import { LIVE_QUERY_OPTIONS } from "@/lib/query-client";
import { Link, useLocation, useRoute } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Slider } from "@/components/ui/slider";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ArrowLeft, ChevronDown, ChevronUp, Info, Minus, Plus, Save } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import {
  useCreateShot,
  useGetShot,
  useUpdateShot,
  getListShotsQueryKey,
  getGetDashboardSummaryQueryKey,
  getGetShotQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DateTimeInput } from "@/components/ui/date-time-input";
import { cn } from "@/lib/utils";
import { TASTE_ZONE_OPTIONS, curatedOptions, curatedScalarOptions, describeAnalysisEligibility, drinkTypeOptionsFromSettings } from "@/lib/selector-options";
import { calculateDoseCorrection, roundToTenth } from "@/lib/dose-correction";
import { describeGrindStep, grindDecimalsFor, grindStepFor, nextGrindSetting } from "@/lib/grind-step";
import {
  SYSTEM_PHASE_EXPERIMENT_OPTIONS_SETTINGS_KEY,
  SYSTEM_PHASE_NAME_OPTIONS_SETTINGS_KEY,
  addPhaseOption,
  experimentOptions,
  formatSystemPhase,
  parseCurrentSystemPhase,
  parsePhaseOptionMap,
  parseSystemPhaseLabels,
  phaseNameOptions,
  systemPhaseName,
} from "@/lib/system-phases";
import { CreatableSelect } from "@/components/CreatableSelect";

interface Bag {
  id: number; beanName: string | null; bagNumber: string | null; bagName: string | null; isActive: boolean;
  currentGrindSetting: number | null; currentGrindTime: number | null;
  defaultDose: number | null; defaultYield: number | null; defaultTemp: number | null;
  dialInNotes: string | null;
}

interface TasteSelector { id: number; name: string; category: string; }

interface Grinder { id: number; name: string; shortLabel: string | null; brand: string | null; model: string | null; isDefault: boolean; grindSettingPrecision?: number | null; grindStepIncrement?: number | null }
interface Machine { id: number; name: string; shortLabel: string | null; brand: string | null; model: string | null; brewMethod: string | null; isDefault: boolean }

const NO_TASTE_SELECTORS: TasteSelector[] = [];
// Same category order and labels as the Taste Selectors page.
const TASTE_SELECTOR_GROUPS = [
  { value: "balance", label: "Balance & Structure" },
  { value: "texture", label: "Texture & Body" },
  { value: "flavor", label: "Flavour Notes" },
  { value: "finish", label: "Finish & Aftertaste" },
  { value: "character", label: "Character & Impression" },
  { value: "custom", label: "Custom" },
];

function fetchBags(): Promise<Bag[]> { return fetch("/api/bags").then((r) => r.json()); }
function fetchTasteSelectors(): Promise<TasteSelector[]> { return fetch("/api/taste-selectors").then((r) => r.json()); }
function fetchShotTasteSelectors(id: number): Promise<TasteSelector[]> {
  return fetch(`/api/shots/${id}/taste-selectors`).then((r) => r.json());
}
function fetchSettings(): Promise<Record<string, string>> { return fetch("/api/settings").then((r) => r.json()); }
function saveSettings(body: Record<string, string>): Promise<Record<string, string>> {
  return fetch("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => r.json());
}
function fetchActiveBagIntelligence(): Promise<ActiveBagIntelligence> {
  return fetch("/api/dashboard/intelligence").then((r) => r.json());
}
function fetchGrinders(): Promise<Grinder[]> { return fetch("/api/equipment/grinders").then((r) => r.json()); }
function fetchMachines(): Promise<Machine[]> { return fetch("/api/equipment/machines").then((r) => r.json()); }

function equipmentLabel(item: { name: string; shortLabel?: string | null; brand: string | null; model: string | null }): string {
  return item.shortLabel || item.name || [item.brand, item.model].filter(Boolean).join(" ") || "Unnamed";
}

interface LatestShotDefaults {
  pourDelay: number | null;
  pourTime: number | null;
  flowTime: number | null;
  yield: number | null;
  dose: number | null;
}

interface ActiveBagIntelligence {
  shotComparison?: {
    latestShot?: LatestShotDefaults | null;
  } | null;
  bagIntelligence?: {
    hasDialedInShot?: boolean | null;
  } | null;
}

function nowDateTimeLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toDateTimeLocal(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return nowDateTimeLocal();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const optionalNumber = z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? undefined : value),
  z.coerce.number().optional(),
);

const optionalRating = (max: number) => z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? undefined : value),
  z.coerce.number().min(0).max(max).optional(),
);

const formSchema = z.object({
  shotDate: z.string(),
  bagId: optionalNumber,
  machineId: optionalNumber,
  grinderId: optionalNumber,
  bean: z.string().optional(),
  bag: z.string().optional(),
  grindSetting: optionalNumber,
  grindTime: optionalNumber,
  initialGrindWeight: optionalNumber,
  topUpGrind: optionalNumber,
  timeAdj: optionalNumber,
  grindWaste: optionalNumber,
  dose: optionalNumber,
  yield: optionalNumber,
  pourDelay: optionalNumber,
  pourTime: optionalNumber,
  flowTime: optionalNumber,
  temperature: optionalNumber,
  rating: optionalRating(10),
  preferenceRating: optionalRating(11),
  rated: z.boolean().optional(),
  isForOthers: z.boolean().default(false),
  drinkType: z.string().optional(),
  brewMethod: z.string().optional(),
  finishedShot: z.boolean().optional(),
  // Shot Evaluation
  status: z.string().optional(),
  faultStatus: z.array(z.string()).optional(),
  isReference: z.boolean().default(false),
  signatureShot: z.boolean().default(false),
  sourShot: z.boolean().default(false),
  expressionStyle: z.array(z.string()).optional(),
  beanAchievement: z.array(z.string()).optional(),
  shotClassification: z.array(z.string()).optional(),
  tasteZone: z.string().optional(),
  includeInAnalysis: z.boolean().default(true),
  // Workflow Context — the machine/workflow learning era, distinct from
  // Hopper Phase. All optional; blank stays blank (no default seeding).
  systemPhase: optionalNumber,
  systemPhaseName: z.string().optional(),
  experimentName: z.string().optional(),
  notes: z.string().optional(),
  sensoryNotes: z.string().optional(),
});

type FormValues = z.infer<typeof formSchema>;
type ShotMutationResult = { id?: number };

// Optional shot fields that must persist as an explicit `null` when a user
// clears them during an edit. The edit form always loads and resubmits the
// full saved shot (see the `existingShot` -> `form.reset` effect below), so
// there is no partial-diff concept here: an `undefined` value on submit
// means "the user left/made this field empty," not "untouched." Without
// this, `JSON.stringify` drops `undefined` keys entirely, the PATCH body
// omits them, and the server's `db.update(...).set(data)` leaves the stale
// Postgres value in place instead of clearing it.
// `isReference` is intentionally excluded: the `shots` table declares it
// NOT NULL (with a default), so it can never legitimately be cleared to
// null — the form always submits a concrete boolean for it.
const NULLABLE_ON_EDIT_FIELDS: (keyof FormValues)[] = [
  "machineId", "grinderId", "grindWaste", "topUpGrind", "timeAdj",
  "tasteZone", "shotClassification", "beanAchievement", "expressionStyle",
  "sensoryNotes", "notes", "drinkType", "brewMethod", "finishedShot",
  "isForOthers", "rated", "sourShot", "signatureShot",
  "systemPhase", "systemPhaseName", "experimentName",
];

function ScalarSelect({
  options,
  value,
  onChange,
  placeholder = "— not set —",
}: {
  options: string[];
  value?: string | null;
  onChange: (value: string | undefined) => void;
  placeholder?: string;
}) {
  return (
    <select
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || undefined)}
      className={cn(
        "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        "disabled:cursor-not-allowed disabled:opacity-50"
      )}
    >
      <option value="">{placeholder}</option>
      {options.map((option) => {
        return (
          <option
            key={option}
            value={option}
          >
            {option}
          </option>
        );
      })}
    </select>
  );
}

// True multi-select chip toggle for fields where more than one value can
// reasonably apply (currently Expression Style only — see
// docs/csv-data-dictionary.md, which documents it as "Multi Select"/"chips"
// with no single-choice curation, unlike Fault Status / Bean Achievement /
// Shot Classification). Selection order is preserved so the first tap stays
// the "primary highlight" per that same doc entry. Same visual language as
// the existing Taste Selectors chip toggle below.
function ChipMultiSelect({
  options,
  value,
  onChange,
}: {
  options: string[];
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const toggle = (option: string) => {
    onChange(value.includes(option) ? value.filter((v) => v !== option) : [...value, option]);
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => toggle(option)}
          className={cn(
            "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
            value.includes(option)
              ? "bg-primary text-primary-foreground border-primary"
              : "hover:border-primary/40 text-muted-foreground"
          )}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

function EquipmentSelect({
  options,
  value,
  onChange,
  placeholder = "— not set —",
}: {
  options: { id: number; label: string }[];
  value?: number | null;
  onChange: (value: number | undefined) => void;
  placeholder?: string;
}) {
  return (
    <select
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value === "" ? undefined : Number(event.target.value))}
      className={cn(
        "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        "disabled:cursor-not-allowed disabled:opacity-50"
      )}
    >
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.id} value={option.id}>{option.label}</option>
      ))}
    </select>
  );
}

type SeedableNumberField = {
  value?: unknown;
  onChange: (value: unknown) => void;
};

function seedSuggestedNumber(
  field: SeedableNumberField,
  suggestedValue: number | string | null | undefined,
  target?: HTMLInputElement,
) {
  if (field.value !== undefined && field.value !== null && field.value !== "") return;
  if (suggestedValue === undefined || suggestedValue === null || suggestedValue === "") return;

  const value = typeof suggestedValue === "number" ? suggestedValue : Number(suggestedValue);
  if (!Number.isFinite(value)) return;

  if (target && target.value === "") target.value = String(value);
  field.onChange(value);
}

function decimalPlaces(step: number): number {
  const text = step.toString();
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}

function roundToStep(value: number, step: number): number {
  const factor = Math.pow(10, decimalPlaces(step));
  return Math.round(value * factor) / factor;
}

// NumberStepper preserves raw typed strings (like the plain inputs it
// replaces) so users can type a trailing "." or "0" without the controlled
// input fighting them. Callers that need a number for display or Slider
// arithmetic should read the field value through this helper.
function asNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

// Mobile-friendly increment/decrement control for Log Shot number fields.
// Native <input type="number"> spinners don't render on mobile Safari, so
// this reuses the field's existing value/placeholder default (never 0) as
// the base for +/- taps, and hides the native spinner so there's only one
// set of controls on any platform.
function NumberStepper({
  field,
  step,
  min,
  max,
  placeholder,
  suggestedValue,
  className,
  decimals,
  disabled,
  nextValue,
}: {
  field: SeedableNumberField;
  step: number;
  min?: number;
  max?: number;
  placeholder?: string;
  suggestedValue?: number | string | null;
  className?: string;
  /** Round +/- results to this many decimals (defaults to the step's own decimals). */
  decimals?: number;
  /** Greys out the box and its +/- buttons (used while Not Rated is ticked). */
  disabled?: boolean;
  /** Overrides the +/- arithmetic (grind markers roll over to the next integer). */
  nextValue?: (base: number, direction: 1 | -1) => number;
}) {
  const currentNumeric = (): number | undefined => {
    if (field.value === undefined || field.value === null || field.value === "") return undefined;
    const n = Number(field.value);
    return Number.isFinite(n) ? n : undefined;
  };

  const suggestedNumeric = (): number | undefined => {
    if (suggestedValue === undefined || suggestedValue === null || suggestedValue === "") return undefined;
    const n = Number(suggestedValue);
    return Number.isFinite(n) ? n : undefined;
  };

  // A value we pre-filled on focus (not typed by the user). The first edit after seeding
  // replaces it instead of appending: typing "8.5" into a freshly seeded Rating box used to
  // append to the hidden 7 and produce 78.5. Deterministic on purpose (a deferred select()
  // can lose a race with fast typing).
  const seededRef = useRef<string | null>(null);

  const adjust = (direction: 1 | -1) => {
    seededRef.current = null;
    const base = currentNumeric() ?? suggestedNumeric() ?? 0;
    let next = nextValue
      ? nextValue(base, direction)
      : decimals != null
      ? Math.round((base + direction * step) * Math.pow(10, decimals)) / Math.pow(10, decimals)
      : roundToStep(base + direction * step, step);
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    field.onChange(next);
  };

  const seed = (event: React.SyntheticEvent<HTMLInputElement>) => {
    // A switched-off box must never pre-fill (a click on it still reaches this handler).
    if (disabled) return;
    const target = event.currentTarget;
    const wasEmpty = field.value === undefined || field.value === null || field.value === "";
    seedSuggestedNumber(field, suggestedValue, target);
    if (wasEmpty && target.value !== "") seededRef.current = target.value;
  };

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    let raw = event.target.value;
    const seeded = seededRef.current;
    seededRef.current = null;
    if (seeded !== null && raw.length > seeded.length) {
      // The user typed into the pre-filled value. The caret can be at either end or inside it
      // (it varies with how the box was clicked), so find what was inserted and keep only that.
      let p = 0;
      while (p < seeded.length && raw[p] === seeded[p]) p++;
      const inserted = raw.slice(p, p + raw.length - seeded.length);
      if (raw.slice(0, p) + raw.slice(p + inserted.length) === seeded) raw = inserted;
    }
    field.onChange(raw === "" ? undefined : raw);
  };

  const stepperButtonClass =
    "text-muted-foreground/60 opacity-70 transition-opacity hover:opacity-100 hover:text-foreground focus-visible:opacity-100 group-focus-within:opacity-100";

  return (
    <InputGroup className={cn("group", className)}>
      <InputGroupAddon align="inline-start">
        <InputGroupButton type="button" aria-label="Decrease" onClick={() => adjust(-1)} disabled={disabled} className={stepperButtonClass}>
          <Minus />
        </InputGroupButton>
      </InputGroupAddon>
      <InputGroupInput
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        max={max}
        placeholder={placeholder}
        disabled={disabled}
        value={(field.value as string | number | undefined) ?? ""}
        onChange={handleChange}
        onBlur={() => { seededRef.current = null; }}
        onPointerDown={seed}
        onFocus={seed}
        className="text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton type="button" aria-label="Increase" onClick={() => adjust(1)} disabled={disabled} className={stepperButtonClass}>
          <Plus />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}

export default function ShotForm() {
  const [, params] = useRoute("/shots/:id/edit");
  const editingId = params?.id ? Number(params.id) : null;
  const isEditing = Number.isFinite(editingId);
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const createShot = useCreateShot();
  const updateShot = useUpdateShot();
  const [selectedTastes, setSelectedTastes] = useState<number[]>([]);
  const [showPreviousBags, setShowPreviousBags] = useState(false);
  const [showAdvancedEvaluation, setShowAdvancedEvaluation] = useState(false);
  const [recordGrindWaste, setRecordGrindWaste] = useState(false);
  const [showTasteLater, setShowTasteLater] = useState(false);
  // Serving Context: the daily flow never has to open the Drink Type picker.
  // "Change Drink" flips this true; the reveal condition below also opens it
  // automatically on edit, for For Others, or when this shot's drink already
  // differs from the Settings default.
  const [showDrinkPicker, setShowDrinkPicker] = useState(false);
  const [dialInConfirmOpen, setDialInConfirmOpen] = useState(false);
  const [showDialInInfo, setShowDialInInfo] = useState(false);

  const { data: bags = [] } = useQuery({ queryKey: ["bags"], queryFn: fetchBags });
  const { data: settings } = useQuery({ queryKey: ["settings"], queryFn: fetchSettings });
  const { data: grinders = [] } = useQuery({ queryKey: ["equipment", "grinders"], queryFn: fetchGrinders });
  const { data: machines = [], isLoading: isLoadingMachines } = useQuery({ queryKey: ["equipment", "machines"], queryFn: fetchMachines });
  const { data: activeBagIntelligence } = useQuery({ queryKey: ["intelligence"], queryFn: fetchActiveBagIntelligence, ...LIVE_QUERY_OPTIONS });
  const { data: tasteSelectors = [] } = useQuery({ queryKey: ["taste-selectors"], queryFn: fetchTasteSelectors });
  const { data: existingTasteSelectors = NO_TASTE_SELECTORS } = useQuery({
    queryKey: ["shot-taste-selectors", editingId],
    queryFn: () => fetchShotTasteSelectors(editingId!),
    enabled: isEditing && !!editingId,
  });
  const { data: existingShot } = useGetShot(editingId ?? 0, {
    query: {
      enabled: isEditing && !!editingId,
      queryKey: editingId ? getGetShotQueryKey(editingId) : ["shot", "disabled"],
    },
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      shotDate: nowDateTimeLocal(),
      // dose / yield / temperature are intentionally NOT hardcoded here — the
      // WYSIWYG seeding effect below fills them (and the other number fields)
      // with the exact defaultX value their placeholder shows, so the saved
      // value always equals the displayed one. A literal here would win over a
      // bag/settings default and re-introduce the "shown default isn't saved"
      // mismatch.
      rating: undefined,
      rated: undefined,
      isForOthers: false,
      drinkType: undefined,
      brewMethod: undefined,
      finishedShot: undefined,
      isReference: false,
      signatureShot: false,
      sourShot: false,
      faultStatus: [],
      expressionStyle: [],
      beanAchievement: [],
      shotClassification: [],
      tasteZone: undefined,
      includeInAnalysis: true,
      systemPhase: undefined,
      systemPhaseName: undefined,
      experimentName: undefined,
    },
  });

  // "Dialed In" is a one-time transition marker (this bag is now dialed in,
  // exit dial-in mode), not a recurring status for every later good shot —
  // that's what "Good" is for. So it's hidden from the Status dropdown once
  // the active bag already has a Dialed In shot, unless it's the value
  // already saved on the shot being edited (curatedScalarOptions's existing
  // preserve-selected-value behavior handles that once it's filtered out of
  // the base list below). Computed live from hasDialedInShot, not a stored
  // flag: editing the shot that was wrongly marked Dialed In back to another
  // status un-hides the option again automatically.
  const watchedStatus = form.watch("status");
  const watchedBagId = form.watch("bagId");
  const dialedInAlreadyForSelectedBag = (() => {
    const bag = watchedBagId != null ? bags.find((b) => b.id === Number(watchedBagId)) : null;
    return Boolean(bag?.isActive) && activeBagIntelligence?.bagIntelligence?.hasDialedInShot === true;
  })();
  const statusOptionsRaw = curatedScalarOptions("status", watchedStatus);
  const statusOptions = dialedInAlreadyForSelectedBag
    ? statusOptionsRaw.filter((opt) => opt !== "Dialed In" || opt === watchedStatus)
    : statusOptionsRaw;
  const faultStatusOptions = curatedOptions("faultStatus", form.watch("faultStatus")?.slice(0, 1) ?? []);
  const expressionStyleOptions = curatedOptions("expressionStyle", form.watch("expressionStyle") ?? []);
  const beanAchievementOptions = curatedOptions("beanAchievement", form.watch("beanAchievement")?.slice(0, 1) ?? []);
  const shotClassificationOptions = curatedOptions("shotClassification", form.watch("shotClassification")?.slice(0, 1) ?? []);
  const drinkTypeOptions = drinkTypeOptionsFromSettings(settings, form.watch("drinkType"));
  const brewMethodOptions = curatedScalarOptions("brewMethod", form.watch("brewMethod"));
  const tasteZoneOptions = form.watch("tasteZone") && !TASTE_ZONE_OPTIONS.includes(form.watch("tasteZone")!)
    ? [...TASTE_ZONE_OPTIONS, form.watch("tasteZone")!]
    : TASTE_ZONE_OPTIONS;
  const analysisEligibility = describeAnalysisEligibility(form.watch("status"), form.watch("faultStatus") ?? []);

  // Serving Context readout + reveal logic. drinkDiffersFromDefault also drives
  // the gentle "keep it separate" copy next to the selector.
  const currentDrinkType = form.watch("drinkType");
  const currentBrewMethod = form.watch("brewMethod");
  const servingForOthers = form.watch("isForOthers") === true;
  // Not Rated drops both ratings on save, so the rating boxes are switched off while it is ticked.
  const notRated = form.watch("rated") === false;
  const drinkDiffersFromDefault =
    !!settings?.defaultDrinkType && !!currentDrinkType && currentDrinkType !== settings.defaultDrinkType;
  const revealDrinkPicker =
    showDrinkPicker || isEditing || servingForOthers || drinkDiffersFromDefault;
  const drinkTypeReadout = currentDrinkType || settings?.defaultDrinkType || "Not set";
  const brewMethodReadout = currentBrewMethod || "Not set";

  const selectedBagId = form.watch("bagId");
  const selectedMachineId = form.watch("machineId");

  // Flag selection can suggest a Shot Status / Fault Status, but must never
  // clobber a value the user already entered — only fill in when blank.
  const setStatusIfBlank = (status: "Good" | "Dialed In") => {
    if (form.getValues("status")) return;
    form.setValue("status", status, { shouldDirty: true, shouldValidate: true });
  };

  const setFaultStatusIfBlank = (fault: "Good") => {
    if ((form.getValues("faultStatus") ?? []).length > 0) return;
    form.setValue("faultStatus", [fault], { shouldDirty: true, shouldValidate: true });
  };

  useEffect(() => {
    if (!existingShot || !isEditing) return;
    const savedStatus = existingShot.status ?? "";
    const savedTasteZone = existingShot.tasteZone ?? "";
    const hasAdvancedEvaluation =
      (existingShot.expressionStyle?.length ?? 0) > 0 ||
      (existingShot.beanAchievement?.length ?? 0) > 0 ||
      (existingShot.shotClassification?.length ?? 0) > 0;
    const hasTasteLaterData =
      existingShot.rating != null ||
      existingShot.preferenceRating != null ||
      Boolean(existingShot.tasteZone) ||
      Boolean(existingShot.sensoryNotes);
    form.reset({
      shotDate: existingShot.shotDate ? toDateTimeLocal(existingShot.shotDate) : nowDateTimeLocal(),
      bagId: existingShot.bagId ?? undefined,
      machineId: existingShot.machineId ?? undefined,
      grinderId: existingShot.grinderId ?? undefined,
      bean: existingShot.bean ?? undefined,
      bag: existingShot.bag ?? undefined,
      grindSetting: existingShot.grindSetting ?? undefined,
      grindTime: existingShot.grindTime ?? undefined,
      initialGrindWeight: existingShot.initialGrindWeight ?? undefined,
      topUpGrind: existingShot.topUpGrind ?? undefined,
      timeAdj: existingShot.timeAdj ?? undefined,
      grindWaste: existingShot.grindWaste ?? undefined,
      dose: existingShot.dose ?? undefined,
      yield: existingShot.yield ?? undefined,
      pourDelay: existingShot.pourDelay ?? undefined,
      pourTime: existingShot.pourTime ?? undefined,
      flowTime: existingShot.flowTime ?? undefined,
      temperature: existingShot.temperature ?? undefined,
      rating: existingShot.rating ?? undefined,
      preferenceRating: existingShot.preferenceRating ?? undefined,
      rated: existingShot.rated ?? true,
      isForOthers: existingShot.isForOthers ?? false,
      drinkType: existingShot.drinkType ?? undefined,
      brewMethod: existingShot.brewMethod ?? undefined,
      finishedShot: existingShot.finishedShot ?? undefined,
      status: savedStatus,
      faultStatus: existingShot.faultStatus ?? [],
      isReference: existingShot.isReference ?? false,
      signatureShot: existingShot.signatureShot ?? false,
      sourShot: existingShot.sourShot ?? false,
      expressionStyle: existingShot.expressionStyle ?? [],
      beanAchievement: existingShot.beanAchievement ?? [],
      shotClassification: existingShot.shotClassification ?? [],
      tasteZone: savedTasteZone,
      includeInAnalysis: existingShot.includeInAnalysis ?? true,
      systemPhase: existingShot.systemPhase ?? undefined,
      systemPhaseName: existingShot.systemPhaseName ?? undefined,
      experimentName: existingShot.experimentName ?? undefined,
      notes: existingShot.notes ?? undefined,
      sensoryNotes: existingShot.sensoryNotes ?? undefined,
    });
    form.setValue("status", savedStatus);
    form.setValue("tasteZone", savedTasteZone);
    setRecordGrindWaste(
      existingShot.grindWaste != null ||
      existingShot.grindAdjusted === "Grind change / purge waste" ||
      (existingShot.faultStatus ?? []).includes("Grind Waste Intentional"),
    );
    setShowAdvancedEvaluation(hasAdvancedEvaluation);
    if (hasTasteLaterData) setShowTasteLater(true);
  }, [existingShot, isEditing, form]);

  // existingTasteSelectors loads via its own query, separate from existingShot,
  // so a shot whose only "Taste Later" evidence is taste-selector tags (no
  // rating/tasteZone/sensoryNotes) needs its own check once those arrive.
  useEffect(() => {
    if (!isEditing) return;
    if (existingTasteSelectors.length > 0) setShowTasteLater(true);
  }, [existingTasteSelectors, isEditing]);

  useEffect(() => {
    if (isEditing || !settings?.defaultDrinkType) return;
    if (!form.getValues("drinkType")) form.setValue("drinkType", settings.defaultDrinkType);
  }, [settings?.defaultDrinkType, isEditing, form]);

  useEffect(() => {
    if (isEditing) return;
    if (form.getValues("machineId")) return;
    const defaultMachine = machines.find((m) => m.isDefault);
    if (defaultMachine) form.setValue("machineId", defaultMachine.id);
  }, [machines, isEditing, form]);

  // Brew Method (how it was extracted) is independent of Drink Type (what
  // was served) — this effect never touches drinkType, and the drinkType
  // effect above never touches this field. Prefer the selected Machine's own
  // brewMethod when one is clearly available; otherwise fall back to the
  // Settings-level default. Waits for the machines list to finish loading
  // (rather than reading `machines` while it's still `[]`) so a default
  // Machine with its own brewMethod isn't raced by the Settings fallback —
  // and, like every other flag/status suggestion in this form, only fills a
  // blank field and never overwrites a value already present.
  useEffect(() => {
    if (isEditing || isLoadingMachines) return;
    if (form.getValues("brewMethod")) return;
    const currentMachineId = form.getValues("machineId");
    const relevantMachine = currentMachineId != null
      ? machines.find((m) => m.id === currentMachineId)
      : machines.find((m) => m.isDefault);
    const preferred = relevantMachine?.brewMethod || settings?.brewMethod;
    if (preferred) form.setValue("brewMethod", preferred);
  }, [machines, isLoadingMachines, selectedMachineId, settings?.brewMethod, isEditing, form]);

  useEffect(() => {
    if (isEditing) return;
    if (form.getValues("grinderId")) return;
    const defaultGrinder = grinders.find((g) => g.isDefault);
    if (defaultGrinder) form.setValue("grinderId", defaultGrinder.id);
  }, [grinders, isEditing, form]);

  // On a new shot, default the Bag selector to the sole active bag so the
  // grind-defaults auto-fill below has something to work from. Mirrors the
  // default-machine / default-grinder effects above: create-only, runs once
  // after the bags list loads, only fills a blank field, and never fights a
  // manual choice afterwards (including a deliberate "No bag" — the ref stops
  // it re-firing). When more than one bag is active we can't know which one
  // was pulled from, so we leave the field unselected and show a visible cue
  // by the Bag label (below) rather than guess.
  const didAutoSelectBag = useRef(false);
  useEffect(() => {
    if (isEditing || didAutoSelectBag.current) return;
    if (bags.length === 0) return;
    didAutoSelectBag.current = true;
    if (form.getValues("bagId") != null) return;
    const active = bags.filter((b) => b.isActive);
    if (active.length === 1) form.setValue("bagId", active[0].id);
  }, [bags, isEditing, form]);

  useEffect(() => {
    if (!isEditing) return;
    setSelectedTastes(existingTasteSelectors.map((selector) => selector.id));
  }, [existingTasteSelectors, isEditing]);

  // Auto-fill from bag selection. Applies a bag's saved bean / grind / dose /
  // yield / temp once per distinct selection. The bags list refetches in the
  // background (react-query's default refetch-on-focus), producing a new array
  // reference each time; without the run-once ref this effect would re-fire on
  // every refetch and clobber edits the user made after picking the bag. Now
  // that the sole active bag auto-selects on a new shot, that clobber path is
  // the common case rather than an edge. Switching to a different bag changes
  // the id and re-applies that bag's values, which is intended.
  const appliedBagDefaultsFor = useRef<number | null>(null);
  useEffect(() => {
    if (isEditing) return;
    if (!selectedBagId) return;
    const bagId = Number(selectedBagId);
    if (appliedBagDefaultsFor.current === bagId) return;
    const bag = bags.find((b) => b.id === bagId);
    if (!bag) return;
    appliedBagDefaultsFor.current = bagId;
    if (bag.beanName) form.setValue("bean", bag.beanName);
    if (bag.bagNumber) form.setValue("bag", bag.bagNumber);
    if (bag.currentGrindSetting != null) form.setValue("grindSetting", bag.currentGrindSetting);
    if (bag.currentGrindTime != null) form.setValue("grindTime", bag.currentGrindTime);
    if (bag.defaultDose != null) form.setValue("dose", bag.defaultDose);
    if (bag.defaultYield != null) form.setValue("yield", bag.defaultYield);
    if (bag.defaultTemp != null) form.setValue("temperature", bag.defaultTemp);
  }, [selectedBagId, bags, isEditing, form]);

  // Auto-tag "New Bag Dial-In" on Shot Classification while this bag has
  // never had a shot marked Status = "Dialed In" (see hasDialedInShot on
  // the intelligence query below). Runs once per distinct bag selection,
  // same run-once-ref reasoning as appliedBagDefaultsFor above — without
  // it, a background refetch of the intelligence query would re-fire this
  // effect and silently re-add the tag after the user removed it. It does
  // NOT depend on shot count or days open: dial-in can take one attempt or
  // many (grind change, purge, retry), so the tag keeps applying to every
  // attempt until the user actually marks one Dialed In, not after a fixed
  // number of shots.
  const appliedDialInTagFor = useRef<number | null>(null);
  useEffect(() => {
    if (isEditing) return;
    if (!selectedBagId) return;
    const bagId = Number(selectedBagId);
    if (appliedDialInTagFor.current === bagId) return;
    const bag = bags.find((b) => b.id === bagId);
    if (!bag?.isActive) return;
    if (activeBagIntelligence?.bagIntelligence?.hasDialedInShot !== false) return;
    appliedDialInTagFor.current = bagId;
    const current = form.getValues("shotClassification") ?? [];
    if (!current.includes("New Bag Dial-In")) {
      form.setValue("shotClassification", [...current, "New Bag Dial-In"]);
    }
  }, [selectedBagId, bags, activeBagIntelligence, isEditing, form]);

  // The picker lists active selectors only; on edit, a tag this shot already
  // carries stays visible (and removable) even if it has since been archived.
  const tastePickerOptions = [
    ...tasteSelectors,
    ...existingTasteSelectors.filter((ts) => !tasteSelectors.some((active) => active.id === ts.id)),
  ];
  const tasteSelectorGroups = TASTE_SELECTOR_GROUPS
    .map((group) => ({
      ...group,
      selectors: tastePickerOptions.filter((ts) =>
        ts.category === group.value || (group.value === "custom" && !TASTE_SELECTOR_GROUPS.some((g) => g.value === ts.category))),
    }))
    .filter((group) => group.selectors.length > 0);
  const toggleTaste = (id: number) => setSelectedTastes((prev) => prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]);

  const carryForwardGrindDefaults = async (values: FormValues) => {
    if (isEditing || settings?.rememberLastGrindSetting === "false") return;
    const grindSetting = values.grindSetting;
    const grindTime = values.grindTime;
    if (grindSetting == null && grindTime == null) return;

    // The bag's own currentGrindSetting/currentGrindTime are carried forward
    // server-side on every shot write (carryForwardActiveBagGrindDefaults in
    // routes/shots.ts) — no client PATCH /bags/:id needed here. This only
    // saves the global defaultGrindSetting/defaultGrindTime for next-shot prefill.
    await saveSettings({
      ...(settings ?? {}),
      ...(grindSetting != null ? { defaultGrindSetting: String(grindSetting) } : {}),
      ...(grindTime != null ? { defaultGrindTime: String(grindTime) } : {}),
    });
  };

  const onSubmit = async (values: FormValues) => {
    const handlers = {
      onSuccess: async (data: ShotMutationResult) => {
        await carryForwardGrindDefaults(values);
        if (data.id && (isEditing || selectedTastes.length > 0)) {
          await fetch(`/api/shots/${data.id}/taste-selectors`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: selectedTastes }),
          });
        }
        toast({ title: isEditing ? "Shot updated" : "Shot logged" });
        queryClient.invalidateQueries({ queryKey: getListShotsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
        queryClient.invalidateQueries({ queryKey: ["bags"] });
        queryClient.invalidateQueries({ queryKey: ["settings"] });
        if (data.id) queryClient.invalidateQueries({ queryKey: getGetShotQueryKey(data.id) });
        setLocation(`/shots/${data.id}`);
      },
      onError: () => toast({ title: isEditing ? "Failed to update shot" : "Failed to log shot", variant: "destructive" }),
    };

    const payload: Record<string, unknown> = {
      ...values,
      ...calculateDoseCorrection(
        values.initialGrindWeight,
        values.dose,
        values.timeAdj,
        settings?.grindMinTime ? Number(settings.grindMinTime) : 0.2,
        values.topUpGrind,
      ),
      includeInAnalysis: describeAnalysisEligibility(values.status, values.faultStatus ?? []).included,
    };
    if (values.rated === false) {
      payload.rating = null;
      payload.preferenceRating = null;
    }
    if (recordGrindWaste) payload.grindAdjusted = "Grind change / purge waste";
    else {
      delete payload.grindWaste;
      delete payload.grindAdjusted;
    }

    // Edits must be able to clear a previously-set optional value. Create
    // requests are left untouched (undefined fields stay omitted, matching
    // existing create behavior) since a new shot has nothing to clear.
    if (isEditing) {
      for (const key of NULLABLE_ON_EDIT_FIELDS) {
        if (payload[key] === undefined) payload[key] = null;
      }
      if (payload.overGrindRemoved === undefined) payload.overGrindRemoved = null;
      // grindAdjusted is deleted above (not a FormValues key, so it can't
      // live in NULLABLE_ON_EDIT_FIELDS) when the grind-waste event is
      // unchecked; without this it would stay stale in Postgres just like
      // grindWaste did before the previous fix.
      if (payload.grindAdjusted === undefined) payload.grindAdjusted = null;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (isEditing && editingId) updateShot.mutate({ id: editingId, data: payload as any }, handlers);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    else createShot.mutate({ data: payload as any }, handlers);
  };

  const ratingVal = form.watch("rating") ?? 7;
  const activeBagId = form.watch("bagId");
  const correctionInitialGrind = form.watch("initialGrindWeight");
  const correctionDose = form.watch("dose");
  const correctionTopUp = form.watch("topUpGrind");
  const correctionPreview = calculateDoseCorrection(
    correctionInitialGrind,
    correctionDose,
    form.watch("timeAdj"),
    settings?.grindMinTime ? Number(settings.grindMinTime) : 0.2,
    correctionTopUp,
  );
  const activeBags = bags.filter((b) => b.isActive);
  const previousBags = bags.filter((b) => !b.isActive);
  const visibleBags = showPreviousBags ? bags : activeBags;
  const selectedBag = selectedBagId ? bags.find((b) => b.id === Number(selectedBagId)) : undefined;
  const defaultDose = selectedBag?.defaultDose ?? (settings?.defaultDose ? Number(settings.defaultDose) : 18);
  const latestShotDefaults = activeBagIntelligence?.shotComparison?.latestShot ?? null;
  const defaultYield = latestShotDefaults?.yield ?? selectedBag?.defaultYield ?? (settings?.defaultTargetYield ? Number(settings.defaultTargetYield) : 36);
  const defaultTemp = selectedBag?.defaultTemp ?? (settings?.defaultBrewTemp ? Number(settings.defaultBrewTemp) : 94);
  const defaultTopUpTime = settings?.grindMinTime ? Number(settings.grindMinTime) : 0.2;
  // No built-in grinder setting or grind time: they depend on each person's grinder, so a new
  // user starts with these empty and enters their own (then they are carried forward).
  const defaultGrindSetting = selectedBag?.currentGrindSetting ?? (settings?.defaultGrindSetting ? Number(settings.defaultGrindSetting) : undefined);
  const defaultGrindTime = selectedBag?.currentGrindTime ?? (settings?.defaultGrindTime ? Number(settings.defaultGrindTime) : undefined);

  // WYSIWYG number defaults (Carl-reported, primary flow): core recipe fields
  // whose placeholder shows a computed default must SAVE that default when the
  // user leaves it untouched. This deliberately excludes correction-only
  // evidence fields like Top-Up Grind Added and Top-Up Time Adj; those are saved
  // only when an actual correction is entered. Create-only, never in edit mode
  // (existingShot reset already seeds these). Blank-only — a field the user has
  // typed into is never overwritten. Waits for `settings` so the seeded value
  // is the final placeholder value, not a mid-load fallback. Mirrors
  // appliedBagDefaultsFor above: a run key of "bagId:hasLatestShot" means a
  // plain background refetch can't re-run the seeding, but an actual bag change
  // — or the active-bag intelligence arriving — does, so a still-blank field
  // picks up the right default. Fields with no available default (pour timings
  // on a bag's first shot) are left genuinely blank.
  const appliedRecipeDefaultsFor = useRef<string | null>(null);
  const seededRecipeValues = useRef(new Map<string, number>());
  useEffect(() => {
    if (isEditing || settings === undefined) return;
    const runKey = `${selectedBagId ?? 0}:${latestShotDefaults ? "L" : "-"}`;
    if (appliedRecipeDefaultsFor.current === runKey) return;
    appliedRecipeDefaultsFor.current = runKey;
    // PL-8: a field still holding the value this effect seeded for the previous
    // bag counts as untouched, so switching bags re-seeds it. A value the user
    // typed never matches the seeded one and is never overwritten.
    const seed = (
      name: "grindSetting" | "grindTime" | "initialGrindWeight" | "topUpGrind" | "timeAdj" | "temperature" | "dose" | "yield" | "pourDelay" | "pourTime" | "flowTime",
      value: number | null | undefined,
    ) => {
      const current = form.getValues(name);
      const blank = current == null || (current as unknown) === "";
      const untouched = !blank && seededRecipeValues.current.has(name) && Number(current) === seededRecipeValues.current.get(name);
      if (value == null) {
        // New bag has no default for this field: clear it only if we seeded it.
        if (untouched) { form.setValue(name, undefined as never); seededRecipeValues.current.delete(name); }
        return;
      }
      if (blank || untouched) {
        form.setValue(name, value);
        seededRecipeValues.current.set(name, value);
      }
    };
    seed("grindSetting", defaultGrindSetting);
    seed("grindTime", defaultGrindTime);
    seed("initialGrindWeight", defaultDose);
    seed("temperature", defaultTemp);
    seed("dose", defaultDose);
    seed("yield", defaultYield);
    seed("pourDelay", latestShotDefaults?.pourDelay);
    seed("pourTime", latestShotDefaults?.pourTime);
    seed("flowTime", latestShotDefaults?.flowTime);
  }, [isEditing, settings, selectedBagId, defaultGrindSetting, defaultGrindTime, defaultDose, defaultYield, defaultTemp, defaultTopUpTime, latestShotDefaults, form]);

  // System Phase (owner-approved 2026-09-28): new shots start on the Settings
  // "Current System Phase" and its saved label. Create-only and blank-only, run
  // once per form, so an explicit per-shot choice (or clearing it) is kept.
  const systemPhaseLabels = parseSystemPhaseLabels(settings?.systemPhaseLabels);
  const appliedSystemPhaseDefault = useRef(false);
  useEffect(() => {
    if (isEditing || settings === undefined || appliedSystemPhaseDefault.current) return;
    appliedSystemPhaseDefault.current = true;
    const phase = parseCurrentSystemPhase(settings.currentSystemPhase);
    if (phase == null || form.getValues("systemPhase") != null) return;
    form.setValue("systemPhase", phase);
    if (!form.getValues("systemPhaseName")) {
      const name = systemPhaseName(systemPhaseLabels, phase);
      if (name) form.setValue("systemPhaseName", name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, settings, form]);

  // Experiment carries forward like the other recipe defaults: a new shot starts on
  // the selected bag's latest shot's Experiment, but only when that shot is in the
  // same System Phase. Create-only and blank-only, once per bag, so an explicit
  // choice (or clearing it) is kept. Needs no new API: reads the existing shots list.
  const { data: latestBagShot } = useQuery({
    queryKey: ["latest-bag-shot-experiment", selectedBagId],
    queryFn: () =>
      fetch(`/api/shots?bagId=${Number(selectedBagId)}&limit=1`)
        .then((r) => r.json())
        .then((d: { shots?: Array<{ systemPhase?: number | null; experimentName?: string | null }> }) => d.shots?.[0] ?? null),
    enabled: !isEditing && !!selectedBagId,
  });
  const phaseForExperimentDefault = form.watch("systemPhase");
  const appliedExperimentDefaultFor = useRef<number | null>(null);
  useEffect(() => {
    if (isEditing || !selectedBagId || !latestBagShot || appliedExperimentDefaultFor.current === selectedBagId) return;
    const phase = phaseForExperimentDefault;
    if (phase == null || (phase as unknown) === "") return; // wait for the phase default
    appliedExperimentDefaultFor.current = selectedBagId;
    if (form.getValues("experimentName")) return;
    if (latestBagShot.experimentName && latestBagShot.systemPhase === Number(phase)) {
      form.setValue("experimentName", latestBagShot.experimentName);
    }
  }, [isEditing, selectedBagId, latestBagShot, phaseForExperimentDefault, form]);

  // GRD-1: grind stepper follows the selected grinder (see lib/grind-step.ts).
  const selectedGrinderId = form.watch("grinderId");
  const selectedGrinder = grinders.find((g) => g.id === Number(selectedGrinderId)) ?? null;
  const grindStep = grindStepFor(selectedGrinder);
  const grindDecimals = grindDecimalsFor(selectedGrinder);

  // Saved Phase Name / Experiment selectors, per System Phase. A new value typed
  // via "+" is saved to Settings straight away so it is offered next time.
  const savedPhaseNames = parsePhaseOptionMap(settings?.[SYSTEM_PHASE_NAME_OPTIONS_SETTINGS_KEY]);
  const savedExperiments = parsePhaseOptionMap(settings?.[SYSTEM_PHASE_EXPERIMENT_OPTIONS_SETTINGS_KEY]);
  const watchedSystemPhase = form.watch("systemPhase");
  const currentPhaseNumber = watchedSystemPhase == null || (watchedSystemPhase as unknown) === "" ? null : Number(watchedSystemPhase);
  const savePhaseOption = async (key: string, map: ReturnType<typeof parsePhaseOptionMap>, value: string) => {
    if (currentPhaseNumber == null) return;
    const next = addPhaseOption(map, currentPhaseNumber, value);
    queryClient.setQueryData(["settings"], (old: Record<string, string> | undefined) => ({ ...(old ?? {}), [key]: JSON.stringify(next) }));
    try {
      await saveSettings({ [key]: JSON.stringify(next) });
    } catch {
      toast({ title: "Couldn't save that option", description: "It's still on this shot; it just won't be offered next time.", variant: "destructive" });
    }
    queryClient.invalidateQueries({ queryKey: ["settings"] });
  };

  const saving = createShot.isPending || updateShot.isPending;

  return (
    <div className="max-w-2xl mx-auto flex flex-col gap-6 animate-in fade-in duration-300">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/shots"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold font-serif">{isEditing ? "Edit Shot" : "Log Shot"}</h1>
          <p className="text-sm text-muted-foreground">
            {isEditing
              ? "Update the full saved shot record."
              : "Complete shot record — best for review, tasting notes, and advanced details."}
          </p>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">

          {/* Setup — Date & Bag */}
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base">Setup</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <FormField control={form.control} name="shotDate" render={({ field }) => (
                <FormItem>
                  <FormLabel>Date & Time</FormLabel>
                  <FormControl>
                    <DateTimeInput
                      value={field.value?.toString().slice(0, 16) ?? ""}
                      onChange={field.onChange}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              {/* Bag selector */}
              <div className="space-y-2">
                <Label>Bag <span className="text-muted-foreground font-normal">(auto-fills grind defaults)</span></Label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => form.setValue("bagId", undefined)}
                    className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors", !activeBagId ? "bg-primary text-primary-foreground border-primary" : "hover:border-primary/40")}
                  >
                    No bag
                  </button>
                  {visibleBags.map((bag) => (
                    <button
                      type="button"
                      key={bag.id}
                      onClick={() => form.setValue("bagId", bag.id)}
                      className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors", activeBagId === bag.id ? "bg-primary text-primary-foreground border-primary" : "hover:border-primary/40")}
                    >
                      {bag.beanName ?? "Bag"} #{bag.bagNumber ?? bag.id}
                      {bag.isActive && <span className="text-[10px] opacity-70">●</span>}
                    </button>
                  ))}
                </div>
                {!isEditing && activeBagId != null && (() => {
                  const b = bags.find((x) => x.id === activeBagId);
                  const label = b ? `${b.beanName ?? "Bag"} #${b.bagNumber ?? b.id}` : "this bag";
                  const soleActive = activeBags.length === 1 && activeBags[0]?.id === activeBagId;
                  // Guided dial-in copy — reuses hasDialedInShot from the intelligence
                  // query (no new field, no new API call beyond what's already fetched
                  // in the effect above). Dialed In only means "this bag is dialed in,
                  // exit dial-in mode" — it does not imply Reference Shot, which stays
                  // fully manual per the standing rule (bag-hopper-lifecycle-plan.md §4:
                  // "Reference Shot and Signature Shot remain manual-only flags, never
                  // inferred"). Not shot-count- or day-based: dial-in can take one
                  // attempt or many, so this shows on every attempt until the user
                  // actually sets Dialed In, not after a fixed number of shots.
                  const stillDialingIn = b?.isActive
                    && activeBagIntelligence?.bagIntelligence?.hasDialedInShot === false;
                  return (
                    <>
                      <p className="text-xs text-muted-foreground">
                        {soleActive && "Auto-selected as your only active bag. "}
                        Grind, dose, yield and temperature are prefilled from {label}. Choosing a different bag refreshes them from that bag.
                      </p>
                      {stillDialingIn && (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                            ✓ New Bag Dial-In
                          </span>
                          <button
                            type="button"
                            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
                            onClick={() => setShowDialInInfo((v) => !v)}
                          >
                            <Info className="h-3.5 w-3.5 shrink-0" />
                            <span>Still dialing in — how this works</span>
                          </button>
                        </div>
                      )}
                      {stillDialingIn && showDialInInfo && (
                        <Card className="border-dashed">
                          <CardContent className="p-3 space-y-2 text-xs text-muted-foreground">
                            <p>This bag hasn't had a shot marked Dialed In yet, so every shot counts as a dial-in attempt — however many it takes. This shot has been tagged New Bag Dial-In automatically under Shot Classification below; untag it there if that's wrong.</p>
                            <p>Not quite right yet? Adjust your grind, purge if needed, and log another shot — keep repeating the dial-in process until a shot is right.</p>
                            <p>Once a shot tastes right, set its Status to <span className="font-medium text-foreground">Dialed In</span>: that marks the bag as dialed in and this guidance stops showing on future shots. It does not mark the shot as a Reference Shot — set that separately if it applies.</p>
                          </CardContent>
                        </Card>
                      )}
                    </>
                  );
                })()}
                {!isEditing && !activeBagId && activeBags.length > 1 && (
                  <p className="text-xs text-amber-600 dark:text-amber-500">
                    Multiple bags are active — pick the one you pulled this shot from.
                  </p>
                )}
                {previousBags.length > 0 && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto px-0 text-xs"
                    onClick={() => setShowPreviousBags((v) => !v)}
                  >
                    {showPreviousBags ? "Hide previous bags" : `Show previous bags (${previousBags.length})`}
                  </Button>
                )}
                {activeBagId && (() => {
                  const b = bags.find((b) => b.id === activeBagId);
                  return b?.dialInNotes ? <p className="text-xs text-muted-foreground italic">Dial-in note: {b.dialInNotes}</p> : null;
                })()}
              </div>

              {/* Machine / Grinder / Brew Method selectors */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <FormField control={form.control} name="machineId" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Machine <span className="text-muted-foreground text-xs font-normal">optional</span></FormLabel>
                    <FormControl>
                      <EquipmentSelect
                        options={machines.map((m) => ({ id: m.id, label: equipmentLabel(m) }))}
                        value={field.value}
                        onChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="grinderId" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Grinder <span className="text-muted-foreground text-xs font-normal">optional</span></FormLabel>
                    <FormControl>
                      <EquipmentSelect
                        options={grinders.map((g) => ({ id: g.id, label: equipmentLabel(g) }))}
                        value={field.value}
                        onChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                {/* How the beverage was extracted — independent of Drink Type
                    (what was served) below in Serving Context. */}
                <FormField control={form.control} name="brewMethod" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Brew Method</FormLabel>
                    <FormControl>
                      <ScalarSelect
                        options={brewMethodOptions}
                        value={field.value}
                        onChange={field.onChange}
                      />
                    </FormControl>
                    <p className="text-xs text-muted-foreground">How it was extracted (e.g. Espresso) — separate from Drink Type, the drink you served.</p>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </CardContent>
          </Card>

          {/* Extraction */}
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base">Extraction</CardTitle></CardHeader>
            <CardContent className="space-y-6">

              {!isEditing && (
                <p className="text-xs text-muted-foreground">
                  Fields are pre-filled with your default values — leave them to log the default, or change any to match this shot.
                </p>
              )}

              {/* Grind & Dose */}
              <div>
                <p className="text-sm font-semibold text-muted-foreground mb-1">Grind & Dose</p>
                <p className="text-xs text-muted-foreground mb-3">
                  Initial Grinder Output is what the grinder produced, before correction. Top-Up Grind Added is
                  extra grams added, not the final dose. BSE compares those against Target / Basket Dose below
                  to work out any top-up or over-grind trim automatically.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  <FormField control={form.control} name="grindSetting" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Grind Setting</FormLabel>
                      <FormControl><NumberStepper field={field} step={grindStep} decimals={grindDecimals} nextValue={(base, dir) => nextGrindSetting(base, dir, selectedGrinder)} placeholder={defaultGrindSetting?.toString() ?? "Your setting"} suggestedValue={defaultGrindSetting} /></FormControl>
                      <p className="text-xs text-muted-foreground">{describeGrindStep(selectedGrinder, selectedGrinder ? equipmentLabel(selectedGrinder) : undefined)}</p>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="grindTime" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Grind Time (s)</FormLabel>
                      <FormControl><NumberStepper field={field} step={0.1} placeholder={defaultGrindTime?.toString() ?? "Seconds"} suggestedValue={defaultGrindTime} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="initialGrindWeight" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Initial Grinder Output (g)</FormLabel>
                      <FormControl><NumberStepper field={field} step={0.1} placeholder={defaultDose.toString()} suggestedValue={defaultDose} /></FormControl>
                      <p className="text-xs text-muted-foreground">Before basket correction — not the final basket dose.</p>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="topUpGrind" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Top-Up Grind Added (g)</FormLabel>
                      <FormControl><NumberStepper field={field} step={0.1} placeholder="0.1" suggestedValue={0.1} /></FormControl>
                      <p className="text-xs text-muted-foreground">Extra grams added, e.g. 0.5 — not the final basket dose.</p>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="timeAdj" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Top-Up Time Adj (s)</FormLabel>
                      <FormControl><NumberStepper field={field} step={0.1} min={defaultTopUpTime} placeholder={String(defaultTopUpTime)} suggestedValue={defaultTopUpTime} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="temperature" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Temp (°C)</FormLabel>
                      <FormControl><Input type="number" step="1" placeholder={defaultTemp.toString()} {...field} value={field.value ?? ""} onPointerDown={(event) => seedSuggestedNumber(field, defaultTemp, event.currentTarget)} onFocus={(event) => seedSuggestedNumber(field, defaultTemp, event.currentTarget)} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="dose" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Target / Basket Dose (g)</FormLabel>
                      <FormControl><Input type="number" step="0.1" placeholder={defaultDose.toString()} {...field} value={field.value ?? ""} onPointerDown={(event) => seedSuggestedNumber(field, defaultDose, event.currentTarget)} onFocus={(event) => seedSuggestedNumber(field, defaultDose, event.currentTarget)} /></FormControl>
                      <p className="text-xs text-muted-foreground">The final dose that ends up in the basket, after any top-up or trim.</p>
                      <FormMessage />
                    </FormItem>
                  )} />
                  {correctionPreview.doseCorrectionType && (
                    <div className="rounded-md border bg-muted/40 p-3 text-sm sm:col-span-3">
                      <p className="font-medium">Dose correction: {correctionPreview.doseCorrectionType}</p>

                      {correctionPreview.doseCorrectionType === "Over → Trim" && correctionPreview.overGrindRemoved != null && (
                        <p className="text-muted-foreground">Remove {correctionPreview.overGrindRemoved}g to reach target dose (calculated from Initial Grinder Output over Target Dose).</p>
                      )}

                      {correctionPreview.doseCorrectionType === "Under → Top-Up" && correctionInitialGrind != null && correctionDose != null && (
                        <>
                          <p className="text-muted-foreground">
                            {roundToTenth(Number(correctionDose) - Number(correctionInitialGrind))} g to reach target
                          </p>
                          {correctionPreview.topUpGrind != null ? (
                            <>
                              <p className="text-muted-foreground">
                                You added {correctionPreview.topUpGrind} g top-up using {correctionPreview.timeAdj} s
                              </p>
                              {correctionPreview.overGrindRemoved != null && (
                                <p className="text-muted-foreground">
                                  Recorded: {correctionPreview.overGrindRemoved} g Over Grind Removed
                                </p>
                              )}
                              <p className="text-muted-foreground">
                                Total Output {roundToTenth(Number(correctionInitialGrind) + Number(correctionPreview.topUpGrind))} g → Basket Dose {Number(correctionDose)} g
                              </p>
                            </>
                          ) : (
                            <p className="text-muted-foreground">
                              Enter Top-Up Grind grams if used
                              {correctionPreview.timeAdj != null ? `; time defaults to ${correctionPreview.timeAdj}s if blank.` : "."}
                            </p>
                          )}
                        </>
                      )}

                      {correctionPreview.doseCorrectionType === "None" && (
                        <p className="text-muted-foreground">Initial output matches target dose.</p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Extraction Timing */}
              <div>
                <p className="text-sm font-semibold text-muted-foreground mb-3">Extraction Timing</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  <FormField control={form.control} name="pourDelay" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Pour Delay (s)</FormLabel>
                      <FormControl><NumberStepper field={field} step={1} placeholder={latestShotDefaults?.pourDelay?.toString() ?? ""} suggestedValue={latestShotDefaults?.pourDelay} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="pourTime" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Pour Time (s)</FormLabel>
                      <FormControl><NumberStepper field={field} step={1} placeholder={latestShotDefaults?.pourTime?.toString() ?? ""} suggestedValue={latestShotDefaults?.pourTime} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="flowTime" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Flow Time (s)</FormLabel>
                      <FormControl><NumberStepper field={field} step={1} placeholder={latestShotDefaults?.flowTime?.toString() ?? ""} suggestedValue={latestShotDefaults?.flowTime} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
              </div>

              {/* Output */}
              <div>
                <p className="text-sm font-semibold text-muted-foreground mb-3">Output</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  <FormField control={form.control} name="yield" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Yield (g)</FormLabel>
                      <FormControl><NumberStepper field={field} step={0.1} placeholder={defaultYield.toString()} suggestedValue={defaultYield} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
              </div>

            </CardContent>
          </Card>

          {/* Taste Later — ratings + taste, optional now, add after tasting */}
          <Card>
            <CardHeader className="pb-3">
              <button
                type="button"
                onClick={() => setShowTasteLater((v) => !v)}
                className="flex w-full items-center justify-between text-left"
              >
                <div>
                  <CardTitle className="text-base">Taste Later</CardTitle>
                  <p className="text-xs font-normal text-muted-foreground mt-1">
                    Optional — save your extraction data now and come back to rate it after tasting.
                  </p>
                </div>
                {showTasteLater ? <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />}
              </button>
            </CardHeader>
            {showTasteLater && (
            <CardContent className="space-y-5 animate-in fade-in slide-in-from-top-1 duration-200">
              {notRated && (
                <p className="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground">
                  Ratings are off while Not Rated is ticked. To rate this shot, untick Not Rated under Serving Context (this also unticks For Others).
                </p>
              )}
              <FormField control={form.control} name="rating" render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center justify-between">
                    <span>Rating <span className="text-muted-foreground text-xs font-normal">(0.05 increments)</span></span>
                    <span className="font-bold text-primary tabular-nums text-lg">{asNumber(field.value)?.toFixed(2) ?? "—"}</span>
                  </FormLabel>
                  <div className="flex gap-3 items-center">
                    <FormControl>
                      <Slider
                        min={0} max={10} step={0.05}
                        disabled={notRated}
                        value={[asNumber(field.value) ?? 7]}
                        onValueChange={(v) => field.onChange(Math.round(v[0] * 100) / 100)}
                        className="flex-1"
                      />
                    </FormControl>
                    <NumberStepper field={field} step={0.05} min={0} max={10} suggestedValue={7} disabled={notRated} className="w-36" />
                  </div>
                  <FormMessage />
                </FormItem>
              )} />

              <FormField control={form.control} name="preferenceRating" render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center justify-between">
                    <span>Preference Rating <span className="text-muted-foreground text-xs font-normal">optional</span></span>
                    {asNumber(field.value) != null && <span className="font-bold tabular-nums">{asNumber(field.value)!.toFixed(2)}</span>}
                  </FormLabel>
                  <p className="text-xs text-muted-foreground">
                    Personal preference can reach 11 for a rare once-in-a-blue-moon shot. Technical rating stays capped at 10.
                  </p>
                  <div className="flex gap-3 items-center">
                    <FormControl>
                      <Slider
                        min={0} max={11} step={0.05}
                        disabled={notRated}
                        value={[asNumber(field.value) ?? 0]}
                        onValueChange={(v) => field.onChange(Math.round(v[0] * 100) / 100)}
                        className="flex-1"
                      />
                    </FormControl>
                    <NumberStepper field={field} step={0.05} min={0} max={11} disabled={notRated} className="w-36" />
                  </div>
                  <FormMessage />
                </FormItem>
              )} />

              {tasteSelectorGroups.length > 0 && (
                <div className="space-y-2">
                  <Label>Taste Selectors <span className="text-muted-foreground text-xs font-normal">optional — tag this shot</span></Label>
                  {tasteSelectorGroups.map((group) => (
                    <div key={group.value} className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">{group.label}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {group.selectors.map((ts) => (
                          <button
                            key={ts.id}
                            type="button"
                            onClick={() => toggleTaste(ts.id)}
                            className={cn(
                              "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                              selectedTastes.includes(ts.id)
                                ? "bg-primary text-primary-foreground border-primary"
                                : "hover:border-primary/40 text-muted-foreground"
                            )}
                          >
                            {ts.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <FormField control={form.control} name="tasteZone" render={({ field }) => (
                <FormItem>
                  <FormLabel>Taste Zone</FormLabel>
                  <FormControl>
                    <ScalarSelect
                      options={tasteZoneOptions}
                      value={field.value}
                      onChange={field.onChange}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              <FormField control={form.control} name="sensoryNotes" render={({ field }) => (
                <FormItem>
                  <FormLabel>Sensory Notes <span className="text-muted-foreground text-xs font-normal">optional</span></FormLabel>
                  <FormControl>
                    <Textarea placeholder="Bright acidity, chocolate body, clean finish…" className="min-h-[60px]" {...field} value={field.value ?? ""} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </CardContent>
            )}
          </Card>

          {/* Shot Evaluation */}
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base">Shot Evaluation</CardTitle></CardHeader>
            <CardContent className="space-y-5">

              <div className="grid grid-cols-2 gap-4">
                {/* Shot Status */}
                <FormField control={form.control} name="status" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Shot Status</FormLabel>
                    <FormControl>
                      <ScalarSelect
                        options={statusOptions}
                        value={field.value}
                        onChange={(value) => {
                          // Dialed In exits the dial-in process for the bag, not just
                          // this shot — confirm before applying rather than let a
                          // one-tap select silently commit that. Any other value
                          // (including switching away from Dialed In) applies directly.
                          if (value === "Dialed In" && field.value !== "Dialed In") {
                            setDialInConfirmOpen(true);
                            return;
                          }
                          field.onChange(value);
                        }}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <AlertDialog open={dialInConfirmOpen} onOpenChange={setDialInConfirmOpen}>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Mark this bag as dialed in?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Setting this shot's Status to Dialed In exits the dial-in process for this bag and marks it as dialed in. Future shots on this bag won't be tagged as dial-in attempts or show dial-in guidance, and Dialed In won't be offered as a Status option again — unless you edit this shot back to a different status.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => form.setValue("status", "Dialed In", { shouldDirty: true, shouldValidate: true })}>
                        Mark Dialed In
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                {/* Fault Status */}
                <FormField control={form.control} name="faultStatus" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Fault Status</FormLabel>
                    <FormControl>
                      <ScalarSelect
                        options={faultStatusOptions}
                        value={(field.value ?? [])[0]}
                        onChange={(value) => field.onChange(value ? [value] : [])}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <div className="flex items-start gap-3 rounded-lg border bg-muted/20 p-3 md:col-span-2">
                  <Checkbox
                    checked={recordGrindWaste}
                    onCheckedChange={(checked) => {
                      const isChecked = checked === true;
                      setRecordGrindWaste(isChecked);
                      if (isChecked && (form.getValues("faultStatus") ?? []).length === 0) {
                        form.setValue("faultStatus", ["Good"]);
                      }
                    }}
                    className="mt-1"
                  />
                  <div className="space-y-1">
                    <Label>Record grind change / purge waste</Label>
                    <p className="text-xs text-muted-foreground">
                      Use for beans purged while changing grind. Counts against bag/hopper remaining, but not basket dose.
                    </p>
                  </div>
                </div>

                {recordGrindWaste && (
                  <FormField control={form.control} name="grindWaste" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Grind Waste (g)</FormLabel>
                      <FormControl><Input type="number" step="0.1" min="0" {...field} value={field.value ?? ""} /></FormControl>
                      <p className="text-xs text-muted-foreground">A workflow event, not part of the brewed basket dose or extraction yield.</p>
                      <FormMessage />
                    </FormItem>
                  )} />
                )}
              </div>

              {/* Checkboxes */}
              <div className="space-y-3">
                <div>
                  <Label>Flags</Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    Reference = benchmark shot. Signature = rare, extraordinary (implies Reference). Sour = valid if Status/Fault are Good.
                  </p>
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-3">
                  {/* Reference Shot */}
                  <FormField control={form.control} name="isReference" render={({ field }) => (
                    <FormItem className="flex items-center gap-2.5 space-y-0">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={(checked) => {
                            const ref = checked === true;
                            field.onChange(ref);
                            if (ref) {
                              setStatusIfBlank("Dialed In");
                              setFaultStatusIfBlank("Good");
                              form.setValue("sourShot", false);
                            }
                            if (!ref) form.setValue("signatureShot", false);
                          }}
                        />
                      </FormControl>
                      <FormLabel className="font-normal cursor-pointer">Reference Shot</FormLabel>
                    </FormItem>
                  )} />
                  {/* Signature Shot — automatically implies Reference Shot */}
                  <FormField control={form.control} name="signatureShot" render={({ field }) => {
                    return (
                      <FormItem className="flex items-center gap-2.5 space-y-0">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={(checked) => {
                              const sig = checked === true;
                              field.onChange(sig);
                              if (sig) {
                                setStatusIfBlank("Dialed In");
                                setFaultStatusIfBlank("Good");
                                form.setValue("isReference", true);
                                form.setValue("sourShot", false);
                              }
                            }}
                          />
                        </FormControl>
                        <FormLabel className="font-normal cursor-pointer">Signature Shot</FormLabel>
                      </FormItem>
                    );
                  }} />
                  {/* Sour Shot */}
                  <FormField control={form.control} name="sourShot" render={({ field }) => (
                    <FormItem className="flex items-center gap-2.5 space-y-0">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={(checked) => {
                            const sour = checked === true;
                            field.onChange(sour);
                            if (sour) {
                              setStatusIfBlank("Good");
                              setFaultStatusIfBlank("Good");
                              form.setValue("isReference", false);
                              form.setValue("signatureShot", false);
                            }
                          }}
                        />
                      </FormControl>
                      <FormLabel className="font-normal cursor-pointer">Sour Shot</FormLabel>
                    </FormItem>
                  )} />
                </div>
              </div>

              <div className="rounded-lg border p-3 space-y-4">
                <div>
                  <Label>Serving Context</Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    Use this to separate your espresso science from guest drinks, milk drinks, or coffees you did not rate.
                    For Others always means Not Rated, so unticking Not Rated also unticks For Others. Not Rated can stand on its own, and Did Not Finish is separate from both. None of them change Drink Type.
                  </p>
                </div>

                {/* Collapsed readout — the daily flow reads Drink + Brew as plain
                    text and never has to open the picker. "Change Drink" reveals
                    the selector; it also opens on its own on edit, for For Others,
                    or when this shot's drink already differs from the default.
                    Hidden once the picker is open so the drink isn't named twice. */}
                {!revealDrinkPicker && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="text-muted-foreground">Serving:</span>
                    <span>Drink: <span className="font-medium">{drinkTypeReadout}</span></span>
                    <span className="text-muted-foreground">·</span>
                    <span>Brew: <span className="font-medium">{brewMethodReadout}</span></span>
                    <button
                      type="button"
                      onClick={() => setShowDrinkPicker(true)}
                      className="text-xs font-medium text-primary underline underline-offset-2 hover:no-underline"
                    >
                      Change Drink
                    </button>
                  </div>
                )}

                {revealDrinkPicker && (
                <FormField control={form.control} name="drinkType" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Drink Type</FormLabel>
                    <FormControl>
                      <ScalarSelect
                        options={drinkTypeOptions}
                        value={field.value}
                        onChange={field.onChange}
                      />
                    </FormControl>
                    <p className="text-xs text-muted-foreground">
                      The drink you served (e.g. Americano, Latte, Affogato) — separate from Brew Method above.
                      {!isEditing && (settings?.defaultDrinkType
                        ? (field.value === settings.defaultDrinkType
                            ? ` Using your Settings default (${settings.defaultDrinkType}); change it here just for this shot.`
                            : field.value
                              ? ` Changed for this shot — your Settings default is ${settings.defaultDrinkType}.`
                              : ` Your Settings default is ${settings.defaultDrinkType}.`)
                        : " Set a Default Drink Type in Settings to prefill this on new shots.")}
                    </p>
                    {drinkDiffersFromDefault && (
                      <p className="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground">
                        Different from your default drink — you can still rate it, but keep it separate from
                        your core espresso comparisons.
                      </p>
                    )}
                    <FormMessage />
                  </FormItem>
                )} />
                )}

                <div className="grid gap-3 sm:grid-cols-3">
                  <FormField control={form.control} name="isForOthers" render={({ field }) => (
                    <FormItem className="flex items-center gap-2.5 space-y-0">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={(checked) => {
                            const forOthers = checked === true;
                            field.onChange(forOthers);
                            if (forOthers) form.setValue("rated", false);
                          }}
                        />
                      </FormControl>
                      <FormLabel className="font-normal cursor-pointer">For Others</FormLabel>
                    </FormItem>
                  )} />

                  <FormField control={form.control} name="rated" render={({ field }) => (
                    <FormItem className="flex items-center gap-2.5 space-y-0">
                      <FormControl>
                        <Checkbox
                          checked={field.value === false}
                          onCheckedChange={(checked) => {
                            const notRated = checked === true;
                            field.onChange(notRated ? false : true);
                            // For Others always means Not Rated, so removing Not Rated also removes
                            // For Others. The reverse does not hold: Not Rated can stand on its own.
                            if (!notRated) form.setValue("isForOthers", false);
                          }}
                        />
                      </FormControl>
                      <FormLabel className="font-normal cursor-pointer">Not Rated</FormLabel>
                    </FormItem>
                  )} />

                  <FormField control={form.control} name="finishedShot" render={({ field }) => (
                    <FormItem className="flex items-center gap-2.5 space-y-0">
                      <FormControl>
                        <Checkbox
                          checked={field.value === false}
                          onCheckedChange={(checked) => field.onChange(checked === true ? false : undefined)}
                        />
                      </FormControl>
                      <FormLabel className="font-normal cursor-pointer">Did Not Finish</FormLabel>
                    </FormItem>
                  )} />
                </div>

                {form.watch("rated") === false && (
                  <p className="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground">
                    Not Rated clears technical and preference ratings when saved. The shot remains in the log as workflow
                    evidence and is unaffected by Include in Analysis below.
                  </p>
                )}
              </div>

              <div className={cn(
                "rounded-lg border p-3 text-sm",
                analysisEligibility.included
                  ? "border-green-200 bg-green-50 text-green-900 dark:border-green-900/60 dark:bg-green-950/30 dark:text-green-200"
                  : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
              )}>
                <p className="font-medium">
                  Shot is {analysisEligibility.included ? "included in" : "excluded from"} analysis
                </p>
                <p className="mt-1 text-xs opacity-80">{analysisEligibility.reason}</p>
              </div>

              <div className="rounded-lg border p-3 space-y-3">
                <button
                  type="button"
                  onClick={() => setShowAdvancedEvaluation((value) => !value)}
                  className="flex w-full items-center justify-between text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
                >
                  <span>Advanced tags</span>
                  {showAdvancedEvaluation ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>

                {showAdvancedEvaluation && (
                  <div className="space-y-5 animate-in fade-in slide-in-from-top-1 duration-200">
                    <FormField control={form.control} name="expressionStyle" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Expression Style <span className="text-muted-foreground text-xs font-normal">select all that apply — first tap is the primary highlight</span></FormLabel>
                        <ChipMultiSelect
                          options={expressionStyleOptions}
                          value={field.value ?? []}
                          onChange={field.onChange}
                        />
                        <FormMessage />
                      </FormItem>
                    )} />

                    <FormField control={form.control} name="beanAchievement" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Bean Achievement</FormLabel>
                        <ScalarSelect
                          options={beanAchievementOptions}
                          value={(field.value ?? [])[0]}
                          onChange={(value) => field.onChange(value ? [value] : [])}
                        />
                        <FormMessage />
                      </FormItem>
                    )} />

                    <FormField control={form.control} name="shotClassification" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Shot Classification</FormLabel>
                        <ScalarSelect
                          options={shotClassificationOptions}
                          value={(field.value ?? [])[0]}
                          onChange={(value) => field.onChange(value ? [value] : [])}
                        />
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>
                )}
              </div>

            </CardContent>
          </Card>

          {/* Workflow Context — the machine/workflow learning era this shot
              belongs to. Separate from Hopper Phase (a bean/hopper window):
              System Phase is the broader era, an Experiment is a named test
              running inside it. All optional; leave blank if not tracking phases. */}
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base">Workflow Context</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-muted-foreground">
                The machine/workflow learning era this shot belongs to. This is <strong>not</strong> Hopper Phase —
                Hopper Phase tracks a bean/hopper operating window; System Phase tracks where you are in dialing the
                whole setup. Optional.
                <br />
                <span className="text-muted-foreground/80">
                  <strong>System Phase</strong> is the broad era you're working in (e.g. 3 = dialing in a timed dose).
                  An <strong>Experiment</strong> is an optional named test running inside that phase.
                  Phase 3 tracks how consistently your <em>Initial Grinder Output</em> — not the corrected Dose — lands near 18&nbsp;g.
                </span>
              </p>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <FormField control={form.control} name="systemPhase" render={({ field }) => {
                  const known = systemPhaseLabels.some((l) => l.number === field.value);
                  return (
                    <FormItem>
                      <FormLabel>System Phase <span className="text-muted-foreground text-xs font-normal">optional</span></FormLabel>
                      <Select
                        value={field.value == null ? "none" : String(field.value)}
                        onValueChange={(v) => {
                          if (v === "") return; // Radix emits "" while items change; never clear on it
                          const next = v === "none" ? undefined : Number(v);
                          // Keep Phase Name in step with the label unless it was hand-edited.
                          const prevLabel = systemPhaseName(systemPhaseLabels, field.value);
                          const currentName = form.getValues("systemPhaseName") ?? "";
                          if (!currentName || currentName === prevLabel) {
                            form.setValue("systemPhaseName", next == null ? undefined : systemPhaseName(systemPhaseLabels, next) || undefined);
                          }
                          field.onChange(next);
                        }}
                      >
                        <FormControl>
                          <SelectTrigger aria-label="System Phase"><SelectValue placeholder="Not set" /></SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="none">Not set</SelectItem>
                          {systemPhaseLabels.map((l) => (
                            <SelectItem key={l.number} value={String(l.number)}>{formatSystemPhase(systemPhaseLabels, l.number)}</SelectItem>
                          ))}
                          {field.value != null && !known && (
                            <SelectItem value={String(field.value)}>Phase {field.value}</SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  );
                }} />
                <FormField control={form.control} name="systemPhaseName" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Phase Name <span className="text-muted-foreground text-xs font-normal">optional</span></FormLabel>
                    <CreatableSelect
                      ariaLabel="Phase Name"
                      value={field.value}
                      options={phaseNameOptions(systemPhaseLabels, savedPhaseNames, currentPhaseNumber, field.value)}
                      onChange={field.onChange}
                      onCreate={(v) => void savePhaseOption(SYSTEM_PHASE_NAME_OPTIONS_SETTINGS_KEY, savedPhaseNames, v)}
                      placeholder={currentPhaseNumber == null ? "Choose a System Phase first" : "Not set"}
                      addLabel="Add a new phase name (mode)"
                      inputPlaceholder="e.g. Timed Dose — Hopper Overfill Mode"
                      disabled={currentPhaseNumber == null && !field.value}
                    />
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="experimentName" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Experiment <span className="text-muted-foreground text-xs font-normal">optional</span></FormLabel>
                    <CreatableSelect
                      ariaLabel="Experiment"
                      value={field.value}
                      options={experimentOptions(savedExperiments, currentPhaseNumber, field.value)}
                      onChange={field.onChange}
                      onCreate={(v) => void savePhaseOption(SYSTEM_PHASE_EXPERIMENT_OPTIONS_SETTINGS_KEY, savedExperiments, v)}
                      placeholder={currentPhaseNumber == null ? "Choose a System Phase first" : "No experiment"}
                      addLabel="Add a new experiment"
                      inputPlaceholder="e.g. Hopper Overfill / Timed Dose Stability"
                      disabled={currentPhaseNumber == null && !field.value}
                    />
                    <p className="text-xs text-muted-foreground">
                      Saved under this System Phase. Use + to add a new one; it's offered on future shots.
                    </p>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </CardContent>
          </Card>

          {/* Notes */}
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base">Notes</CardTitle></CardHeader>
            <CardContent>
              <FormField control={form.control} name="notes" render={({ field }) => (
                <FormItem>
                  <FormLabel>Notes <span className="text-muted-foreground text-xs font-normal">optional</span></FormLabel>
                  <FormControl>
                    <Textarea placeholder="Anything worth noting about this shot…" className="min-h-[80px]" {...field} value={field.value ?? ""} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </CardContent>
          </Card>

          {/* Submit */}
          <div className="flex justify-end gap-4">
            <Button variant="outline" type="button" asChild>
              <Link href={isEditing && editingId ? `/shots/${editingId}` : "/shots"}>Cancel</Link>
            </Button>
            <Button type="submit" disabled={saving} className="gap-2">
              <Save className="h-4 w-4" />
              {saving ? "Saving…" : isEditing ? "Update Shot" : "Save Shot"}
            </Button>
          </div>
        </form>
      </Form>
    </div>
  );
}
