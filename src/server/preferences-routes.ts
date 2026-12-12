import type Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import {
  preferenceInputSchema,
  type WorkspacePreferences,
} from "../domain/preferences.js";
import { readPreferences, updatePreferences } from "./db/preferences.js";

type PreferenceRoute = { Querystring: { dashboard?: string } };

function preferenceSnapshot(
  preferences: WorkspacePreferences,
  query: PreferenceRoute["Querystring"],
) {
  if (query.dashboard === "2") return preferences;
  // Older tabs validate the exact workspace and dashboard fields they know.
  const workspace = {
    theme: preferences.theme,
    showExamples: preferences.showExamples,
    alwaysShowMessageTime: preferences.alwaysShowMessageTime,
    collapsedSections: preferences.collapsedSections,
    initialized: preferences.initialized,
  };
  if (query.dashboard !== "1") return workspace;
  const { sort, reversed, compact, grouped } = preferences.dashboard;
  return { ...workspace, dashboard: { sort, reversed, compact, grouped } };
}

export function registerPreferenceRoutes(
  app: FastifyInstance,
  database: () => Database.Database,
): void {
  app.get<PreferenceRoute>("/api/preferences", async (request, reply) =>
    reply
      .header("Cache-Control", "no-store")
      .send(preferenceSnapshot(readPreferences(database()), request.query)),
  );
  app.post<PreferenceRoute>(
    "/api/preferences/initialize",
    { bodyLimit: 2048 },
    async (request, reply) => {
      const saved = updatePreferences(
        database(),
        preferenceInputSchema.parse(request.body),
        true,
      );
      return reply
        .header("Cache-Control", "no-store")
        .send(preferenceSnapshot(saved, request.query));
    },
  );
  app.patch<PreferenceRoute>(
    "/api/preferences",
    { bodyLimit: 2048 },
    async (request, reply) => {
      const saved = updatePreferences(
        database(),
        preferenceInputSchema.parse(request.body),
      );
      return reply
        .header("Cache-Control", "no-store")
        .send(preferenceSnapshot(saved, request.query));
    },
  );
  app.get<PreferenceRoute>(
    "/api/preferences/bootstrap.js",
    async (request, reply) => {
      const preferences = preferenceSnapshot(
        readPreferences(database()),
        request.query,
      );
      // Only validated enums/booleans enter this script, never arbitrary user text.
      return reply
        .header("Cache-Control", "no-store")
        .type("text/javascript; charset=utf-8").send(`(function(){
      var p=${JSON.stringify(preferences)};
      window.__THREADSTR_PREFERENCES__=p;
      var theme=p.theme, colors={light:"#f3f5f7",neutral:"#30343a",dark:"#111417"};
      if(!p.initialized){try {var legacy=localStorage.getItem("on-track-theme"); if(Object.prototype.hasOwnProperty.call(colors,legacy)) theme=legacy;}catch(e){}}
      document.documentElement.dataset.theme=theme;
      document.documentElement.style.colorScheme=theme==="light"?"light":"dark";
      var meta=document.querySelector('meta[name="theme-color"]'); if(meta)meta.setAttribute("content",colors[theme]);
    })();`);
    },
  );
}
