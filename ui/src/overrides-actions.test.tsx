import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Client, type Override, type OverridePreview } from "./api/client";
import { OverridesView } from "./overrides-view";

const T0 = Date.UTC(2026, 11, 7, 12, 0, 0);
const HOUR = 3_600_000;

const configuration = {
  providers: { kilocode: { base_url: "https://k" }, groq: { base_url: "https://g" } },
  targets: { t1: { source: "file", endpoints: [] }, t2: { source: "file", endpoints: [] }, t3: { source: "file", endpoints: [] } },
  routes: { fast: { type: "fastest", resolved: { members: ["t1", "t2"], left_out: [] } }, deep: { type: "fallback", targets: ["t3"] } },
};

const inForce: Override = { id: 14, kind: "drain_provider", subject: "kilocode", route: null, reason: "dead key", created_by: "admin:gary", created_ms: T0 - HOUR, expires_ms: T0 + 3 * HOUR, stale: false };

function preview(over: Partial<OverridePreview> = {}): OverridePreview {
  return { routes: [{ route: "deep", before: 3, after: 2, removed: ["t3"], empty: false }], leaves_empty: [], note: "Counts each route's targets, not each request.", ...over };
}
const empties = preview({
  routes: [{ route: "fast", before: 2, after: 0, removed: ["t1", "t2"], empty: true }, { route: "deep", before: 3, after: 2, removed: ["t3"], empty: false }],
  leaves_empty: ["fast"],
});

interface Spies {
  overrides: ReturnType<typeof vi.fn<Client["overrides"]>>;
  previewOverride: ReturnType<typeof vi.fn<Client["previewOverride"]>>;
  createOverride: ReturnType<typeof vi.fn<Client["createOverride"]>>;
  endOverride: ReturnType<typeof vi.fn<Client["endOverride"]>>;
  configuration: ReturnType<typeof vi.fn<Client["configuration"]>>;
}

function spies(over: Partial<Spies> = {}): Spies {
  return {
    overrides: vi.fn<Client["overrides"]>().mockResolvedValue([inForce]),
    previewOverride: vi.fn<Client["previewOverride"]>().mockResolvedValue(preview()),
    createOverride: vi.fn<Client["createOverride"]>().mockResolvedValue({ ...inForce, id: 15, kind: "drain_provider", subject: "groq" }),
    endOverride: vi.fn<Client["endOverride"]>().mockResolvedValue(undefined),
    configuration: vi.fn<Client["configuration"]>().mockResolvedValue(configuration),
    ...over,
  };
}

function client(s: Spies): Client {
  const forbidden = () => Promise.reject(new Error("the Overrides view must not read this"));
  return { whoami: forbidden, contractVersion: forbidden, stats: forbidden, series: forbidden, health: forbidden, config: forbidden, decisions: forbidden, quota: forbidden, exchangeToken: forbidden, patchConfig: forbidden, writeConfig: forbidden, ...s };
}

const OPS = ["read", "overrides"];
const show = (s: Spies, scopes: readonly string[] = OPS, onRefused = () => undefined) => render(<OverridesView client={client(s)} onRefused={onRefused} scopes={scopes} />);
const choose = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); };
const makeButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /Make the override|Making it/ });

/** Chooses to stop trying a provider and waits for the preview of it. */
async function chooseDrain(s: Spies, provider = "kilocode") {
  // The names to choose from come from the configuration, read once when the form appears.
  await waitFor(() => { expect(s.configuration).toHaveBeenCalled(); });
  choose("What to do", "drain_provider");
  await screen.findByRole("option", { name: provider });
  choose("Provider", provider);
}

beforeEach(() => {
  window.history.replaceState(null, "", "#view=overrides");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("who can act", () => {
  it("shows no way to make or end an override to a credential that can only read, and never writes", async () => {
    const s = spies();
    show(s, ["read"]);
    await screen.findByRole("table");
    expect(screen.queryByRole("heading", { name: "Add an override" })).toBeNull();
    expect(screen.queryByRole("button", { name: "End" })).toBeNull();
    expect(screen.getByText(/can only read/)).toBeTruthy();
    expect(screen.getByText("overrides", { selector: "code" })).toBeTruthy();
    expect(s.configuration).not.toHaveBeenCalled();
    expect(s.previewOverride).not.toHaveBeenCalled();
    expect(s.createOverride).not.toHaveBeenCalled();
    expect(s.endOverride).not.toHaveBeenCalled();
  });

  it("treats a missing list of scopes as read-only", async () => {
    const s = spies();
    render(<OverridesView client={client(s)} onRefused={() => undefined} />);
    await screen.findByRole("table");
    expect(screen.queryByRole("heading", { name: "Add an override" })).toBeNull();
  });

  it("offers both to a credential with the overrides scope", async () => {
    show(spies());
    expect(await screen.findByRole("heading", { name: "Add an override" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "End" })).toBeTruthy();
    expect(screen.queryByText(/can only read/)).toBeNull();
  });
});

describe("previewing before making", () => {
  it("reads the preview for a complete choice and sends the choice, not a guess", async () => {
    const s = spies();
    show(s);
    await chooseDrain(s);
    await waitFor(() => { expect(s.previewOverride).toHaveBeenCalledTimes(1); });
    expect(s.previewOverride.mock.calls[0]?.[0]).toEqual({ kind: "drain_provider", subject: "kilocode", route: undefined, expires_in_secs: 14400 });
    expect(await screen.findByText(/These routes lose targets but keep some, so they keep answering/)).toBeTruthy();
    expect(screen.getByText(/2 targets|3 → 2 targets/)).toBeTruthy();
    expect(screen.getByText("Counts each route's targets, not each request.")).toBeTruthy();
  });

  it("reads no preview until the choice is complete", async () => {
    const s = spies();
    show(s);
    await screen.findByRole("heading", { name: "Add an override" });
    await new Promise((r) => setTimeout(r, 20));
    expect(s.previewOverride).not.toHaveBeenCalled();
    expect(makeButton().disabled).toBe(true);
  });

  it("names a route that would be left with no target in plain words and disables Create until the reader says they understand", async () => {
    const s = spies({ previewOverride: vi.fn<Client["previewOverride"]>().mockResolvedValue(empties) });
    show(s);
    await chooseDrain(s);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("This route would be left with no target and would answer 503 until this override ends");
    expect(within(alert).getByText("fast")).toBeTruthy();
    fireEvent.input(screen.getByLabelText(/Reason/), { target: { value: "key rejected" } });
    expect(makeButton().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/I understand fast will answer 503 until this ends/));
    expect(makeButton().disabled).toBe(false);
  });

  it("needs only a reason when nothing would be left empty", async () => {
    const s = spies();
    show(s);
    await chooseDrain(s);
    await screen.findByText(/keep answering/);
    expect(screen.queryByLabelText(/I understand/)).toBeNull();
    expect(makeButton().disabled).toBe(true);
    fireEvent.input(screen.getByLabelText(/Reason/), { target: { value: "  testing  " } });
    expect(makeButton().disabled).toBe(false);
  });

  it("says when the override would not change any route", async () => {
    const s = spies({ previewOverride: vi.fn<Client["previewOverride"]>().mockResolvedValue(preview({ routes: [] })) });
    show(s);
    await chooseDrain(s);
    expect(await screen.findByText("This override would not change any route.")).toBeTruthy();
  });

  it("does not offer to make it when the preview cannot be read, and does not estimate", async () => {
    const s = spies({ previewOverride: vi.fn<Client["previewOverride"]>().mockRejectedValue(new ApiError(500, null, "boom")) });
    show(s);
    await chooseDrain(s);
    expect((await screen.findByRole("alert")).textContent).toContain("The preview could not be read, so this cannot be made: boom");
    fireEvent.input(screen.getByLabelText(/Reason/), { target: { value: "x" } });
    expect(makeButton().disabled).toBe(true);
    expect(screen.queryByText(/lose targets|would answer 503/)).toBeNull();
    expect(s.createOverride).not.toHaveBeenCalled();
  });

  it("discards a preview when the choice changes, so a stale one can never be confirmed", async () => {
    let release: (p: OverridePreview) => void = () => undefined;
    const previewOverride = vi.fn<Client["previewOverride"]>()
      .mockResolvedValueOnce(preview())
      .mockImplementationOnce(() => new Promise<OverridePreview>((resolve) => { release = resolve; }));
    const s = spies({ previewOverride });
    show(s);
    await chooseDrain(s);
    fireEvent.input(screen.getByLabelText(/Reason/), { target: { value: "x" } });
    await screen.findByText(/keep answering/);
    expect(makeButton().disabled).toBe(false);
    // Another provider: the old preview goes at once, and Create stays off until the new one arrives.
    choose("Provider", "groq");
    await waitFor(() => { expect(screen.queryByText(/keep answering/)).toBeNull(); });
    expect(makeButton().disabled).toBe(true);
    release(preview({ routes: [{ route: "fast", before: 2, after: 1, removed: ["t1"], empty: false }] }));
    await screen.findByText(/fast/);
    expect(makeButton().disabled).toBe(false);
  });

  it("asks again, with the new duration, when the duration changes, and clears the understanding", async () => {
    const s = spies({ previewOverride: vi.fn<Client["previewOverride"]>().mockResolvedValue(empties) });
    show(s);
    await chooseDrain(s);
    await screen.findByRole("alert");
    fireEvent.click(screen.getByLabelText(/I understand/));
    choose("For", "3600");
    await waitFor(() => { expect(s.previewOverride).toHaveBeenCalledTimes(2); });
    expect(s.previewOverride.mock.calls[1]?.[0].expires_in_secs).toBe(3600);
    await screen.findByRole("alert");
    expect(screen.getByLabelText<HTMLInputElement>(/I understand/).checked).toBe(false);
  });
});

describe("making an override", () => {
  async function ready(s: Spies) {
    show(s);
    await chooseDrain(s, "groq");
    await screen.findByText(/keep answering/);
    fireEvent.input(screen.getByLabelText(/Reason/), { target: { value: "  out of credit  " } });
  }

  it("sends the choice with the trimmed reason and the duration, then refreshes the list and says what was made", async () => {
    const s = spies();
    await ready(s);
    choose("For", "43200");
    await screen.findByText(/keep answering/);
    fireEvent.click(makeButton());
    await waitFor(() => { expect(s.createOverride).toHaveBeenCalledTimes(1); });
    expect(s.createOverride.mock.calls[0]?.[0]).toEqual({ kind: "drain_provider", subject: "groq", route: undefined, reason: "out of credit", expires_in_secs: 43200 });
    expect(await screen.findByText(/Made override 15: stops every endpoint of the provider being tried \(groq\)/)).toBeTruthy();
    await waitFor(() => { expect(s.overrides.mock.calls.length).toBeGreaterThan(1); });
  });

  it("shows the gateway's refusal in its own words and makes nothing", async () => {
    const s = spies({ createOverride: vi.fn<Client["createOverride"]>().mockRejectedValue(new ApiError(400, "invalid_override", "an override must last between 1 and 86400 seconds")) });
    await ready(s);
    fireEvent.click(makeButton());
    expect((await screen.findByText("an override must last between 1 and 86400 seconds"))).toBeTruthy();
    expect(screen.queryByText(/Made override/)).toBeNull();
  });

  it("returns to sign-in when the credential is refused while making", async () => {
    const onRefused = vi.fn();
    const s = spies({ createOverride: vi.fn<Client["createOverride"]>().mockRejectedValue(new ApiError(401, null, "no")) });
    show(s, OPS, onRefused);
    await chooseDrain(s, "groq");
    await screen.findByText(/keep answering/);
    fireEvent.input(screen.getByLabelText(/Reason/), { target: { value: "x" } });
    fireEvent.click(makeButton());
    await waitFor(() => { expect(onRefused).toHaveBeenCalled(); });
  });

  it("cuts a route to one target: the route first, then the targets that route lists, and sends the route", async () => {
    const s = spies();
    show(s);
    await screen.findByRole("heading", { name: "Add an override" });
    await waitFor(() => { expect(s.configuration).toHaveBeenCalled(); });
    choose("What to do", "pin_route");
    choose("Route", "fast");
    // The targets offered are the route's pool, not every target.
    await waitFor(() => { expect(screen.getAllByRole("option", { name: "t1" }).length).toBeGreaterThan(0); });
    expect(screen.queryByRole("option", { name: "t3" })).toBeNull();
    choose("Target", "t1");
    await waitFor(() => { expect(s.previewOverride).toHaveBeenCalled(); });
    expect(s.previewOverride.mock.calls.at(-1)?.[0]).toMatchObject({ kind: "pin_route", subject: "t1", route: "fast" });
  });

  it("shows every name from the gateway as text", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    const s = spies({
      configuration: vi.fn<Client["configuration"]>().mockResolvedValue({ providers: { [evil]: {} }, targets: {}, routes: {} }),
      previewOverride: vi.fn<Client["previewOverride"]>().mockResolvedValue(preview({ routes: [{ route: evil, before: 1, after: 0, removed: [evil], empty: true }], leaves_empty: [evil] })),
    });
    const { container } = show(s);
    await chooseDrain(s, evil);
    await screen.findByRole("alert");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getAllByText(evil, { exact: false }).length).toBeGreaterThan(0);
  });
});

describe("ending an override", () => {
  it("asks for one confirming press, naming the override, and sends nothing on Cancel", async () => {
    const s = spies();
    show(s);
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    const group = screen.getByRole("group", { name: "End override 14" });
    expect(group.textContent).toContain("End override 14 (stops every endpoint of the provider being tried: kilocode)?");
    fireEvent.click(within(group).getByRole("button", { name: "Cancel" }));
    expect(s.endOverride).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: "End override 14" })).toBeNull();
    expect(screen.getByRole("button", { name: "End" })).toBeTruthy();
  });

  it("sends one DELETE for that id on confirming, then refreshes the list and says it ended", async () => {
    const s = spies();
    show(s);
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    fireEvent.click(screen.getByRole("button", { name: "End it" }));
    await waitFor(() => { expect(s.endOverride).toHaveBeenCalledTimes(1); });
    expect(s.endOverride.mock.calls[0]?.[0]).toBe(14);
    expect(await screen.findByText("Ended override 14.")).toBeTruthy();
    await waitFor(() => { expect(s.overrides.mock.calls.length).toBeGreaterThan(1); });
  });

  it("shows the gateway's refusal when ending fails, and returns to sign-in on a refused credential", async () => {
    const s = spies({ endOverride: vi.fn<Client["endOverride"]>().mockRejectedValue(new ApiError(404, "override_not_found", "no override 14 is in force")) });
    show(s);
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    fireEvent.click(screen.getByRole("button", { name: "End it" }));
    expect((await screen.findByText("no override 14 is in force"))).toBeTruthy();
    cleanup();
    const onRefused = vi.fn();
    const refused = spies({ endOverride: vi.fn<Client["endOverride"]>().mockRejectedValue(new ApiError(401, null, "no")) });
    show(refused, OPS, onRefused);
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    fireEvent.click(screen.getByRole("button", { name: "End it" }));
    await waitFor(() => { expect(onRefused).toHaveBeenCalled(); });
  });
});
