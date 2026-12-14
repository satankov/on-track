import { z } from "zod";

export const THEMES = ["light", "neutral", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export const RAIL_SECTIONS = [
  "Pinned",
  "Projects",
  "Archive",
  "Examples",
] as const;
export type RailSection = (typeof RAIL_SECTIONS)[number];
const dashboardSchema = z.strictObject({
  sort: z.enum(["default", "attention", "date"]),
  reversed: z.boolean(),
  compact: z.boolean(),
  grouped: z.boolean(),
  subthreads: z.boolean(),
});
export type DashboardPreferences = z.infer<typeof dashboardSchema>;
export const DEFAULT_DASHBOARD_PREFERENCES: DashboardPreferences = {
  sort: "default",
  reversed: false,
  compact: false,
  grouped: false,
  subthreads: false,
};
const collapsedSchema = z
  .object({
    Pinned: z.boolean(),
    Projects: z.boolean(),
    Archive: z.boolean(),
    Examples: z.boolean(),
  })
  .strict();
export const preferencesSchema = z
  .object({
    theme: z.enum(THEMES),
    showExamples: z.boolean(),
    alwaysShowMessageTime: z.boolean(),
    dashboard: dashboardSchema
      .extend({
        subthreads: dashboardSchema.shape.subthreads.default(false),
      })
      .default(DEFAULT_DASHBOARD_PREFERENCES),
    collapsedSections: collapsedSchema,
    initialized: z.boolean(),
  })
  .strict();
export type WorkspacePreferences = z.infer<typeof preferencesSchema>;
export const preferenceInputSchema = z
  .object({
    theme: z.enum(THEMES).optional(),
    showExamples: z.boolean().optional(),
    alwaysShowMessageTime: z.boolean().optional(),
    dashboard: dashboardSchema.partial().optional(),
    collapsedSections: collapsedSchema.partial().optional(),
  })
  .strict();
export type PreferenceInput = z.infer<typeof preferenceInputSchema>;
export const DEFAULT_PREFERENCES: WorkspacePreferences = {
  theme: "light",
  showExamples: true,
  alwaysShowMessageTime: true,
  dashboard: DEFAULT_DASHBOARD_PREFERENCES,
  initialized: false,
  collapsedSections: {
    Pinned: false,
    Projects: false,
    Archive: false,
    Examples: false,
  },
};

export function mergePreferences(
  current: WorkspacePreferences,
  input: PreferenceInput,
): WorkspacePreferences {
  return {
    ...current,
    ...input,
    dashboard: { ...current.dashboard, ...input.dashboard },
    collapsedSections: {
      ...current.collapsedSections,
      ...input.collapsedSections,
    },
  };
}
