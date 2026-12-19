import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Client, type ConfigPatch, type ConfigWrite } from "./api/client";
import { ConfigView } from "./config-view";

function body(over: Record<string, unknown> = {}, writes = false): Record<string, unknown> {
  return {
    object: "config",
    config: { fingerprint: "fp1", loaded_at_ms: Date.UTC(2026, 11, 13, 12, 0, 0) },
    settings: { listen: "0.0.0.0:8080", ledger_configured: true },
    providers: { groq: { base_url: "https://g", has_api_key: true } },
    targets: {
      alpha: { source: "file", class: "public", strengths: ["general"], quality: 0.5, endpoints: [{ provider: "groq", model: "a" }] },
      beta: { source: "file", class: "public", strengths: [], quality: null, endpoints: [{ provider: "groq", model: "b" }] },
      gamma: { source: "file", class: "public", strengths: [], quality: null, endpoints: [{ provider: "groq", model: "c" }] },
      found: { source: "generated", class: "public", strengths: [], quality: null, endpoints: [] },
    },
    routes: {
      fast: { type: "fallback", source: "file", targets: ["alpha", "beta"] },
      pooled: { type: "fastest", source: "file", resolved: { members: ["alpha"], left_out: [] } },
    },
    admin: { enabled: true, allow_config_writes: writes },
    ...over,
  };
}

const patch = (over: Partial<ConfigPatch> = {}): ConfigPatch => ({ object: "config_patch", changed: true, base_fingerprint: "fp1", fingerprint: "fp2", edits: 1, diff: "--- a\n+++ b\n-targets = [\"alpha\", \"beta\"]\n+targets = [\"alpha\", \"beta\", \"gamma\"]", ...over });
const written = (over: Partial<ConfigWrite> = {}): ConfigWrite => ({ object: "config_write", changed: true, base_fingerprint: "fp1", fingerprint: "fp2", edits: 1, diff: "d", reloaded: true, reload: "reloaded 1 route", ...over });

interface Spies {
  configuration: ReturnType<typeof vi.fn<Client["configuration"]>>;
  patchConfig: ReturnType<typeof vi.fn<Client["patchConfig"]>>;
  writeConfig: ReturnType<typeof vi.fn<Client["writeConfig"]>>;
}
function spies(config: unknown = body(), over: Partial<Spies> = {}): Spies {
  return {
    configuration: vi.fn<Client["configuration"]>().mockResolvedValue(config),
    patchConfig: vi.fn<Client["patchConfig"]>().mockResolvedValue(patch()),
    writeConfig: vi.fn<Client["writeConfig"]>().mockResolvedValue(written()),
    ...over,
  };
}
function client(s: Spies): Client {
  const forbidden = () => Promise.reject(new Error("the Config view must not read this"));
  return { whoami: forbidden, contractVersion: forbidden, stats: forbidden, series: forbidden, health: forbidden, config: forbidden, decisions: forbidden, quota: forbidden, exchangeToken: forbidden, overrides: forbidden, previewOverride: forbidden, createOverride: forbidden, endOverride: forbidden, ...s };
}
const show = (s: Spies, scopes: readonly string[] = ["read", "config"], onRefused = () => undefined) => render(<ConfigView client={client(s)} onRefused={onRefused} scopes={scopes} />);
const ready = async () => { await screen.findByRole("heading", { name: /Targets/ }); };
const alphaEdit = () => within(screen.getByText(/^Edit alpha/).closest("details") as HTMLElement);
const draftPanel = () => screen.getByRole("region", { name: "Draft changes" });

/** Opens the route and adds `gamma` to `fast` in the draft. */
async function draftAddGamma() {
  await ready();
  fireEvent.click(screen.getByText("fast", { selector: "strong" }));
  fireEvent.change(screen.getByLabelText("Add a target to route fast"), { target: { value: "gamma" } });
  fireEvent.click(screen.getByRole("button", { name: "Add to the draft" }));
}

beforeEach(() => { window.history.replaceState(null, "", "#view=config&page=routing"); });
afterEach(() => { cleanup(); Object.defineProperty(document, "hidden", { value: false, configurable: true }); });

describe("who sees the edit controls", () => {
  it("shows a read-only credential no control and says the config scope is needed, and sends nothing", async () => {
    const s = spies();
    show(s, ["read"]);
    await ready();
    expect(screen.getByText(/needs a credential with the config scope/)).toBeTruthy();
    expect(screen.queryByText("Draft changes")).toBeNull();
    expect(screen.queryByRole("button", { name: /Add to the draft|Set strengths/ })).toBeNull();
    expect(s.patchConfig).not.toHaveBeenCalled();
    expect(s.writeConfig).not.toHaveBeenCalled();
  });

  it("offers a file route's targets and a file target's settings to a credential with the config scope", async () => {
    show(spies());
    await ready();
    fireEvent.click(screen.getByText("fast", { selector: "strong" }));
    expect(screen.getByRole("button", { name: "Remove alpha from route fast" })).toBeTruthy();
    expect(screen.getByLabelText("Add a target to route fast")).toBeTruthy();
    expect(screen.getByLabelText("Strengths of alpha")).toBeTruthy();
    expect(screen.getByLabelText("Quality of alpha")).toBeTruthy();
  });

  it("says why a discovered target and a pool route have no control", async () => {
    show(spies());
    await ready();
    expect(screen.getByText("Added by discovery, so it is not in the file.")).toBeTruthy();
    expect(screen.queryByLabelText("Strengths of found")).toBeNull();
    fireEvent.click(screen.getByText("pooled", { selector: "strong" }));
    expect(screen.getByText(/its members follow the targets' strengths/)).toBeTruthy();
    expect(screen.queryByLabelText("Add a target to route pooled")).toBeNull();
  });
});

describe("the draft", () => {
  it("lists each choice in words, sends nothing, and lets a line be dropped or the draft discarded", async () => {
    const s = spies();
    show(s);
    await draftAddGamma();
    fireEvent.change(screen.getByLabelText("Quality of alpha"), { target: { value: "0.8" } });
    fireEvent.click(alphaEdit().getByRole("button", { name: "Set quality" }));
    const panel = within(draftPanel());
    expect(panel.getByText(/Add gamma to route fast/)).toBeTruthy();
    expect(panel.getByText(/Set the quality of alpha to 0.8/)).toBeTruthy();
    expect(s.patchConfig).not.toHaveBeenCalled();
    fireEvent.click(panel.getAllByRole("button", { name: "Drop" })[0] as HTMLElement);
    expect(panel.queryByText(/Add gamma to route fast/)).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "Discard the draft" }));
    expect(panel.getByText(/Nothing is drafted/)).toBeTruthy();
  });

  it("refuses a strength or a quality of the wrong form and adds nothing", async () => {
    show(spies());
    await ready();
    fireEvent.change(screen.getByLabelText("Strengths of alpha"), { target: { value: "Big One" } });
    fireEvent.click(alphaEdit().getByRole("button", { name: "Set strengths" }));
    expect(screen.getByRole("alert").textContent).toMatch(/not a strength/);
    fireEvent.change(screen.getByLabelText("Quality of alpha"), { target: { value: "7" } });
    fireEvent.click(alphaEdit().getByRole("button", { name: "Set quality" }));
    expect(screen.getByRole("alert").textContent).toMatch(/from 0 to 1/);
    expect(within(draftPanel()).getByText(/Nothing is drafted/)).toBeTruthy();
  });
});

describe("a choice is visible where it was made", () => {
  const openFast = async () => { await ready(); fireEvent.click(screen.getByText("fast", { selector: "strong" })); };
  const fastRoute = () => within(screen.getByText("fast", { selector: "strong" }).closest("details") as HTMLElement);

  it("strikes a target that will be removed, says so in words, and Undo brings it back without a request", async () => {
    const s = spies();
    show(s);
    await openFast();
    fireEvent.click(screen.getByRole("button", { name: "Remove alpha from route fast" }));
    expect(fastRoute().getByText("will be removed")).toBeTruthy();
    expect(fastRoute().queryByRole("button", { name: "Remove alpha from route fast" })).toBeNull();
    fireEvent.click(fastRoute().getByRole("button", { name: "Undo removing alpha from route fast" }));
    expect(fastRoute().queryByText("will be removed")).toBeNull();
    expect(fastRoute().getByRole("button", { name: "Remove alpha from route fast" })).toBeTruthy();
    expect(within(draftPanel()).getByText(/Nothing is drafted/)).toBeTruthy();
    expect(s.patchConfig).not.toHaveBeenCalled();
    expect(s.writeConfig).not.toHaveBeenCalled();
  });

  it("lists a target that will be added, with Undo", async () => {
    show(spies());
    await draftAddGamma();
    expect(fastRoute().getByText("will be added")).toBeTruthy();
    fireEvent.click(fastRoute().getByRole("button", { name: "Undo adding gamma to route fast" }));
    expect(fastRoute().queryByText("will be added")).toBeNull();
  });

  it("follows the draft when a line is dropped in the draft panel", async () => {
    show(spies());
    await openFast();
    fireEvent.click(screen.getByRole("button", { name: "Remove beta from route fast" }));
    fireEvent.click(within(draftPanel()).getByRole("button", { name: "Drop" }));
    expect(fastRoute().queryByText("will be removed")).toBeNull();
  });

  it("shows a target's pending settings in its Edit area, counted in the summary, with Undo", async () => {
    show(spies());
    await ready();
    fireEvent.click(screen.getByText("Edit alpha"));
    fireEvent.change(alphaEdit().getByLabelText("Quality of alpha"), { target: { value: "0.9" } });
    fireEvent.click(alphaEdit().getByRole("button", { name: "Set quality" }));
    expect(screen.getByText("Edit alpha, 1 pending")).toBeTruthy();
    expect(alphaEdit().getByText(/Pending: Set the quality of alpha to 0.9/)).toBeTruthy();
    fireEvent.click(alphaEdit().getByRole("button", { name: /Undo: Set the quality of alpha/ }));
    expect(screen.getByText("Edit alpha")).toBeTruthy();
    expect(alphaEdit().queryByText(/Pending:/)).toBeNull();
  });

  it("marks a target that will be removed from the file", async () => {
    show(spies());
    await ready();
    fireEvent.click(screen.getByText("Edit alpha"));
    fireEvent.click(alphaEdit().getByRole("button", { name: "Remove alpha from the file" }));
    expect(screen.getByText("will be removed from the file")).toBeTruthy();
  });

  it("announces the last choice and the draft's size, and replaces it with the next", async () => {
    show(spies());
    await openFast();
    fireEvent.click(screen.getByRole("button", { name: "Remove alpha from route fast" }));
    expect(screen.getByText("Remove alpha from route fast is in the draft: 1 change in the draft.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove beta from route fast" }));
    expect(screen.getByText("Remove beta from route fast is in the draft: 2 changes in the draft.")).toBeTruthy();
    expect(screen.queryByText(/Remove alpha from route fast is in the draft/)).toBeNull();
  });

  it("shows a hostile name as text", async () => {
    const hostile = "<img src=x onerror=alert(1)>";
    const cfg = body({ routes: { fast: { type: "fallback", source: "file", targets: ["alpha", hostile] } } });
    show(spies(cfg));
    await openFast();
    fireEvent.click(screen.getByRole("button", { name: `Remove ${hostile} from route fast` }));
    expect(screen.getAllByText(hostile, { exact: false }).length).toBeGreaterThan(0);
    expect(document.querySelector("img")).toBeNull();
  });
});

describe("review", () => {
  it("sends the draft's edits with the fingerprint the page read, once, and shows the gateway's diff as text", async () => {
    const s = spies(body(), { patchConfig: vi.fn<Client["patchConfig"]>().mockResolvedValue(patch({ diff: "-a <b>x</b>\n+c" })) });
    show(s);
    await draftAddGamma();
    fireEvent.click(within(draftPanel()).getByRole("button", { name: "Review" }));
    await screen.findByText(/The gateway checked this/);
    expect(s.patchConfig).toHaveBeenCalledTimes(1);
    expect(s.patchConfig.mock.calls[0]?.[0]).toBe("fp1");
    expect(s.patchConfig.mock.calls[0]?.[1]).toEqual([{ op: "set", path: ["routes", "fast", "targets"], value: ["alpha", "beta", "gamma"] }]);
    expect(draftPanel().querySelector("pre")?.textContent).toBe("-a <b>x</b>\n+c");
    expect(draftPanel().querySelector("pre b")).toBeNull();
    expect(s.writeConfig).not.toHaveBeenCalled();
  });

  it("shows a refusal in the gateway's words, with no diff and no Apply", async () => {
    const refuse = vi.fn<Client["patchConfig"]>().mockRejectedValue(new ApiError(422, "config_rejected", "route fast has no target"));
    show(spies(body(), { patchConfig: refuse }), ["read", "config", "config_write"]);
    await draftAddGamma();
    fireEvent.click(within(draftPanel()).getByRole("button", { name: "Review" }));
    expect((await screen.findByRole("alert")).textContent).toBe("route fast has no target");
    expect(draftPanel().querySelector("pre")).toBeNull();
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
  });

  it("says a draft that changes nothing changes nothing", async () => {
    show(spies(body(), { patchConfig: vi.fn<Client["patchConfig"]>().mockResolvedValue(patch({ changed: false, diff: "", fingerprint: "fp1" })) }));
    await draftAddGamma();
    fireEvent.click(within(draftPanel()).getByRole("button", { name: "Review" }));
    expect(await screen.findByText("This draft changes nothing in the file.")).toBeTruthy();
  });

  it("sets a review aside when the draft changes, and offers it again only after another review", async () => {
    show(spies());
    await draftAddGamma();
    fireEvent.click(within(draftPanel()).getByRole("button", { name: "Review" }));
    await screen.findByText(/The gateway checked this/);
    fireEvent.change(screen.getByLabelText("Quality of alpha"), { target: { value: "0.9" } });
    fireEvent.click(alphaEdit().getByRole("button", { name: "Set quality" }));
    expect(screen.queryByText(/The gateway checked this/)).toBeNull();
    expect(screen.getByText(/so it was set aside/)).toBeTruthy();
  });

  it("on a stale fingerprint says so, reads the configuration again and keeps the draft", async () => {
    const stale = vi.fn<Client["patchConfig"]>().mockRejectedValue(new ApiError(409, "stale_fingerprint", "the file changed", null, "fp9"));
    const s = spies(body(), { patchConfig: stale });
    show(s);
    await draftAddGamma();
    fireEvent.click(within(draftPanel()).getByRole("button", { name: "Review" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/the file changed/);
    expect(alert.textContent).toMatch(/fp9/);
    await waitFor(() => { expect(s.configuration).toHaveBeenCalledTimes(2); });
    expect(within(draftPanel()).getByText(/Add gamma to route fast/)).toBeTruthy();
    expect(screen.queryByText(/The gateway checked this/)).toBeNull();
  });

  it("sets a review aside when a refresh shows another fingerprint", async () => {
    const reads = [body(), body({ config: { fingerprint: "fp5", loaded_at_ms: 1 } })];
    const s = spies(body(), { configuration: vi.fn<Client["configuration"]>().mockImplementation(() => Promise.resolve(reads.shift() ?? body())) });
    show(s);
    await draftAddGamma();
    fireEvent.click(within(draftPanel()).getByRole("button", { name: "Review" }));
    await screen.findByText(/The gateway checked this/);
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => { expect(screen.queryByText(/The gateway checked this/)).toBeNull(); });
    expect(screen.getByText(/so it was set aside/)).toBeTruthy();
  });
});

describe("apply", () => {
  const reviewed = async (s: Spies, scopes: readonly string[]) => {
    show(s, scopes);
    await draftAddGamma();
    fireEvent.click(within(draftPanel()).getByRole("button", { name: "Review" }));
    await screen.findByText(/The gateway checked this/);
  };

  it("is not offered, and no write is ever sent, when the gateway does not allow writes", async () => {
    const s = spies(body({}, false));
    await reviewed(s, ["read", "config", "config_write"]);
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    expect(screen.getByText(/does not allow the configuration file to be written from the page/)).toBeTruthy();
    expect(s.writeConfig).not.toHaveBeenCalled();
  });

  it("is not offered to a credential without config_write, and says so", async () => {
    const s = spies(body({}, true));
    await reviewed(s, ["read", "config"]);
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    expect(screen.getByText(/needs a credential with the config_write scope/)).toBeTruthy();
    expect(s.writeConfig).not.toHaveBeenCalled();
  });

  it("needs the tick, then sends one write with the reviewed edits and fingerprint and says how the reload went", async () => {
    const reads = [body({}, true), body({ config: { fingerprint: "fp2", loaded_at_ms: 2 } }, true)];
    const s = spies(body({}, true), { configuration: vi.fn<Client["configuration"]>().mockImplementation(() => Promise.resolve(reads.shift() ?? body({ config: { fingerprint: "fp2", loaded_at_ms: 2 } }, true))) });
    await reviewed(s, ["read", "config", "config_write"]);
    const apply = screen.getByRole<HTMLButtonElement>("button", { name: "Apply" });
    expect(apply.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/The file will be replaced and the gateway will reload/));
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    await screen.findByText("Written and reloaded. reloaded 1 route");
    expect(s.writeConfig).toHaveBeenCalledTimes(1);
    expect(s.writeConfig.mock.calls[0]?.[0]).toBe("fp1");
    expect(s.writeConfig.mock.calls[0]?.[1]).toEqual([{ op: "set", path: ["routes", "fast", "targets"], value: ["alpha", "beta", "gamma"] }]);
    await waitFor(() => { expect(s.configuration).toHaveBeenCalledTimes(2); });
    expect(within(draftPanel()).getByText(/Nothing is drafted/)).toBeTruthy();
  });

  it("says when the write happened but the reload did not take effect", async () => {
    const s = spies(body({}, true), { writeConfig: vi.fn<Client["writeConfig"]>().mockResolvedValue(written({ reloaded: false, reload: "reload refused: bad file" })) });
    await reviewed(s, ["read", "config", "config_write"]);
    fireEvent.click(screen.getByLabelText(/The file will be replaced/));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText(/did not take effect: reload refused: bad file/)).toBeTruthy();
  });

  it("shows a refusal in the gateway's words, says nothing was written and drops the review", async () => {
    const refuse = vi.fn<Client["writeConfig"]>().mockRejectedValue(new ApiError(409, "config_file_read_only", "the file cannot be replaced; it is unchanged"));
    const s = spies(body({}, true), { writeConfig: refuse });
    await reviewed(s, ["read", "config", "config_write"]);
    fireEvent.click(screen.getByLabelText(/The file will be replaced/));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect((await screen.findByRole("alert")).textContent).toBe("the file cannot be replaced; it is unchanged");
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
  });
});

describe("a credential the gateway no longer accepts", () => {
  it("returns to sign-in", async () => {
    const onRefused = vi.fn();
    const s = spies(body(), { patchConfig: vi.fn<Client["patchConfig"]>().mockRejectedValue(new ApiError(401, null, "no")) });
    show(s, ["read", "config"], onRefused);
    await draftAddGamma();
    fireEvent.click(within(draftPanel()).getByRole("button", { name: "Review" }));
    await waitFor(() => { expect(onRefused).toHaveBeenCalled(); });
  });
});
