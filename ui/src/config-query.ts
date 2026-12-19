/**
 * The Config view's query, kept in the URL fragment next to `view=config`. Like every fragment it is untrusted: the source is
 * read against a fixed list, the text filter against a conservative pattern, and the zone against two values; a value that does
 * not match is dropped, never repaired. The filter is applied in the page and never sent to the gateway.
 */
import type { Zone } from "./decisions-query";
import { SOURCES } from "./config-model";

export const SOURCE_CHOICES = ["any", ...SOURCES] as const;
export type SourceChoice = (typeof SOURCE_CHOICES)[number];

/** Letters, digits and `. _ : + / -` and spaces, at most 64 characters: what part of a target name can look like. */
export const FILTER = /^[A-Za-z0-9._:+/ -]{1,64}$/;

/** The pages of the Config view. The first is the default. */
export const PAGES = ["overview", "routing", "providers", "access"] as const;
export type ConfigPage = (typeof PAGES)[number];

export interface ConfigQuery {
  /** Which page of the view is open. */
  page: ConfigPage;
  /** On Routing, the route selected. Matched by the page against the names the gateway listed; empty means none. */
  route: string;
  /** Only targets whose name contains this (case-insensitive); empty means every target. */
  q: string;
  source: SourceChoice;
  zone: Zone;
}

export const DEFAULT_CONFIG: ConfigQuery = { page: "overview", route: "", q: "", source: "any", zone: "local" };

/** Reads a fragment (with or without its leading `#`); anything not understood is the default. */
export function parseConfig(fragment: string): ConfigQuery {
  const params = new URLSearchParams(fragment.startsWith("#") ? fragment.slice(1) : fragment);
  const q = params.get("q");
  // `route` is another view's parameter too, so it and `page` are read only from a fragment that names this view.
  const here = params.get("view") === "config";
  const route = params.get("route");
  return {
    page: here ? (PAGES.find((p) => p === params.get("page")) ?? "overview") : "overview",
    route: here && route !== null && FILTER.test(route) ? route : "",
    q: q !== null && FILTER.test(q) ? q : "",
    source: SOURCE_CHOICES.find((s) => s === params.get("source")) ?? "any",
    zone: params.get("zone") === "utc" ? "utc" : "local",
  };
}

/** The fragment for a query, without the leading `#`. Defaults are left out. */
export function serialiseConfig(query: ConfigQuery): string {
  const params = new URLSearchParams({ view: "config" });
  if (query.page !== "overview") params.set("page", query.page);
  if (query.page === "routing" && query.route !== "") params.set("route", query.route);
  if (query.q !== "") params.set("q", query.q);
  if (query.source !== "any") params.set("source", query.source);
  if (query.zone !== "local") params.set("zone", query.zone);
  return params.toString();
}
