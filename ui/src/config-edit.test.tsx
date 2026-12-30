import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Client, type ConfigPatch } from "./api/client";
import { go } from "./views";
import { ConfigView } from "./config-view";
import { timing } from "./use-draft-check";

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

interface Spies {
  configuration: ReturnType<typeof vi.fn<Client["configuration"]>>;
  patchConfig: ReturnType<typeof vi.fn<Client["patchConfig"]>>;
  writeConfig: ReturnType<typeof vi.fn<Client["writeConfig"]>>;
}
function spies(config: unknown = body(), over: Partial<Spies> = {}): Spies {
  return {
    configuration: vi.fn<Client["configuration"]>().mockResolvedValue(config),
    patchConfig: vi.fn<Client["patchConfig"]>().mockResolvedValue(patch()),
    writeConfig: vi.fn<Client["writeConfig"]>(),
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
const draftDetails = () => screen.getByRole("region", { name: "Draft check details" });
const draftLines = () => screen.getByRole("region", { name: "Draft lines" });
const openExport = () => { fireEvent.click(within(draftPanel()).getByRole("button", { name: "Export" })); };

/** Opens the route and adds `gamma` to `fast` in the draft. */
async function draftAddGamma() {
  await ready();
  fireEvent.click(screen.getByText("fast", { selector: "strong" }));
  fireEvent.change(screen.getByLabelText("Add a target to route fast"), { target: { value: "gamma" } });
  fireEvent.click(screen.getByRole("button", { name: "Add to the draft" }));
}

beforeEach(() => { window.history.replaceState(null, "", "#view=config&page=routing"); timing.pauseMs = 5; timing.minIntervalMs = 10; });
afterAll(() => { timing.pauseMs = 700; timing.minIntervalMs = 2000; });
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
    const panel = within(draftLines());
    expect(panel.getByText(/Add gamma to route fast/)).toBeTruthy();
    expect(panel.getByText(/Set the quality of alpha to 0.8/)).toBeTruthy();
    expect(s.patchConfig).not.toHaveBeenCalled();
    fireEvent.click(panel.getAllByRole("button", { name: "Drop" })[0] as HTMLElement);
    expect(panel.queryByText(/Add gamma to route fast/)).toBeNull();
    fireEvent.click(within(draftPanel()).getByRole("button", { name: "Discard the draft" }));
    expect(screen.getByText(/Nothing is drafted/)).toBeTruthy();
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
    expect(screen.getByText(/Nothing is drafted/)).toBeTruthy();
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
    expect(screen.getByText(/Nothing is drafted/)).toBeTruthy();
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
    fireEvent.click(within(draftLines()).getByRole("button", { name: "Drop" }));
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

describe("check", () => {

  it("sends the draft's edits with the fingerprint the page read, once, says it loads, shows no diff and writes nothing", async () => {
    const s = spies(body(), { patchConfig: vi.fn<Client["patchConfig"]>().mockResolvedValue(patch({ diff: "-a <b>x</b>\n+c" })) });
    show(s, ["read", "config", "config_write"]);
    await draftAddGamma();
    await screen.findByText(/the result loads/);
    expect(s.patchConfig).toHaveBeenCalledTimes(1);
    expect(s.patchConfig.mock.calls[0]?.[0]).toBe("fp1");
    expect(s.patchConfig.mock.calls[0]?.[1]).toEqual([{ op: "set", path: ["routes", "fast", "targets"], value: ["alpha", "beta", "gamma"] }]);
    expect(draftPanel().textContent).not.toContain("<b>x</b>");
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    expect(s.writeConfig).not.toHaveBeenCalled();
  });

  it("shows a refusal in the gateway's words, with no export", async () => {
    const refuse = vi.fn<Client["patchConfig"]>().mockRejectedValue(new ApiError(422, "config_rejected", "route fast has no target"));
    show(spies(body(), { patchConfig: refuse }));
    await draftAddGamma();
    expect((await screen.findByRole("alert")).textContent).toBe("route fast has no target");
    expect(draftDetails().querySelector("pre")).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });

  it("says a draft that changes nothing changes nothing, with no export", async () => {
    show(spies(body(), { patchConfig: vi.fn<Client["patchConfig"]>().mockResolvedValue(patch({ changed: false, diff: "", fingerprint: "fp1" })) }));
    await draftAddGamma();
    expect(await screen.findByText("This draft changes nothing in the file.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });

  it("drops a result when the draft changes, and offers the export again only for the new draft's result", async () => {
    const s = spies();
    show(s);
    await draftAddGamma();
    await screen.findByText(/the result loads/);
    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Quality of alpha"), { target: { value: "0.9" } });
    fireEvent.click(alphaEdit().getByRole("button", { name: "Set quality" }));
    expect(screen.queryByText(/the result loads/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
    await screen.findByText(/the result loads/);
    expect(s.patchConfig).toHaveBeenCalledTimes(2);
    expect(s.patchConfig.mock.calls[1]?.[1]).toHaveLength(2);
  });

  it("on a stale fingerprint says so, reads the configuration again and keeps the draft", async () => {
    const stale = vi.fn<Client["patchConfig"]>().mockRejectedValue(new ApiError(409, "stale_fingerprint", "the file changed", null, "fp9"));
    const s = spies(body(), { patchConfig: stale });
    show(s);
    await draftAddGamma();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/the file changed/);
    expect(alert.textContent).toMatch(/fp9/);
    await waitFor(() => { expect(s.configuration).toHaveBeenCalledTimes(2); });
    expect(within(draftLines()).getByText(/Add gamma to route fast/)).toBeTruthy();
    expect(screen.queryByText(/the result loads/)).toBeNull();
  });

  it("checks the draft again when a refresh shows another fingerprint", async () => {
    const reads = [body(), body({ config: { fingerprint: "fp5", loaded_at_ms: 1 } })];
    const s = spies(body(), { configuration: vi.fn<Client["configuration"]>().mockImplementation(() => Promise.resolve(reads.shift() ?? body())) });
    show(s);
    await draftAddGamma();
    await screen.findByText(/the result loads/);
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => { expect(s.patchConfig).toHaveBeenCalledTimes(2); });
    expect(s.patchConfig.mock.calls[1]?.[0]).toBe("fp5");
  });
});

describe("export", () => {
  const checked = async (s: Spies = spies(body({}, true)), scopes: readonly string[] = ["read", "config", "config_write"]) => {
    show(s, scopes);
    await draftAddGamma();
    await screen.findByText(/the result loads/);
    openExport();
    return s;
  };

  it("offers Export once the draft loads, and shows the TOML only when asked", async () => {
    show(spies());
    await draftAddGamma();
    await screen.findByText(/the result loads/);
    expect(screen.queryByRole("region", { name: "Draft check details" })).toBeNull();
    openExport();
    expect(draftDetails().querySelector("pre")).not.toBeNull();
    fireEvent.click(within(draftPanel()).getByRole("button", { name: "Hide export" }));
    expect(screen.queryByRole("region", { name: "Draft check details" })).toBeNull();
  });

  it("gives the change as TOML for the reader's own configuration, says the gateway's file is unchanged, and never writes", async () => {
    const s = await checked();
    const pre = draftDetails().querySelector("pre")?.textContent ?? "";
    expect(pre).toContain('[routes."fast"]\ntargets = ["alpha", "beta", "gamma"]');
    expect(pre).toContain("fingerprint fp1");
    expect(within(draftDetails()).getByText(/The gateway's own file has not been changed/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    expect(s.writeConfig).not.toHaveBeenCalled();
  });

  it("copies the text, and says so when the browser will not", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await checked();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByText("Copied.")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(draftDetails().querySelector("pre")?.textContent);
    writeText.mockRejectedValue(new Error("denied"));
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByText(/would not copy it; select the text/)).toBeTruthy();
  });

  it("downloads a text file under a fixed name", async () => {
    const blobs: Blob[] = [];
    Object.defineProperty(URL, "createObjectURL", { value: (b: Blob) => { blobs.push(b); return "blob:x"; }, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: () => undefined, configurable: true });
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    await checked();
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(names).toEqual(["humpyard-config-changes.toml"]);
    expect(blobs[0]?.type).toBe("text/plain");
    click.mockRestore();
  });

  it("writes a hostile name as an escaped string and shows it as text", async () => {
    const evil = 'x"] [y';
    const cfg = body({ routes: { [evil]: { type: "fallback", source: "file", targets: ["alpha", "beta"] } } });
    show(spies(cfg));
    await ready();
    fireEvent.click(screen.getByText(evil, { selector: "button strong" }));
    fireEvent.click(screen.getByRole("button", { name: `Remove alpha from route ${evil}` }));
    await screen.findByText(/the result loads/);
    openExport();
    const pre = draftDetails().querySelector("pre")?.textContent ?? "";
    expect(pre).toContain('[routes."x\\"] [y"]');
    expect(pre.split("\n").filter((l) => l.startsWith("["))).toHaveLength(1);
    expect(document.querySelector("img")).toBeNull();
  });
});

describe("removing a target from the file", () => {
  const removeBtn = () => within(screen.getByText(/^Edit alpha/).closest("details") as HTMLElement).getByRole("button", { name: "Remove alpha from the file" });
  it("says which routes list the target before it is removed, and names a pool route without editing it", async () => {
    show(spies());
    await ready();
    const area = alphaEdit();
    expect(area.getByText(/alpha is listed in route fast; removing it from the file also removes it from that route\./)).toBeTruthy();
    expect(area.getByText(/Pool route pooled follows strengths and loses it with the file\./)).toBeTruthy();
  });
  it("adds its removal from the routes that list it, says so, and undoing it takes them back, with no request", async () => {
    const s = spies();
    show(s);
    await ready();
    fireEvent.click(removeBtn());
    const panel = within(draftLines());
    expect(panel.getByText("Remove the target alpha from the file")).toBeTruthy();
    expect(panel.getByText("Remove alpha from route fast, because it is removed from the file")).toBeTruthy();
    expect(screen.getByText(/is in the draft, and so is removing it from route fast: 2 changes in the draft\./)).toBeTruthy();
    expect(s.patchConfig).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Undo: Remove the target alpha from the file" }));
    expect(screen.queryByText(/because it is removed from the file/)).toBeNull();
    expect(screen.getByText(/Nothing is drafted/)).toBeTruthy();
  });
  it("sends the route's list without the target, so the draft loads", async () => {
    const s = spies();
    show(s);
    await ready();
    fireEvent.click(removeBtn());
    await waitFor(() => { expect(s.patchConfig).toHaveBeenCalledTimes(1); });
    expect(s.patchConfig.mock.calls[0]?.[1]).toEqual([
      { op: "set", path: ["routes", "fast", "targets"], value: ["beta"] },
      { op: "remove_table", path: ["targets", "alpha"] },
    ]);
  });
});

describe("a refusal beside its cause", () => {
  it("keeps the gateway's message, adds the routes that still list the removed target, and marks the line", async () => {
    const refuse = vi.fn<Client["patchConfig"]>().mockRejectedValue(new ApiError(422, "config_rejected", "invalid config: route `fast` names unknown target `gamma`"));
    const cfg = body({ routes: { fast: { type: "fallback", source: "file", targets: ["alpha", "gamma"] }, slow: { type: "fallback", source: "file", targets: ["gamma"] } } });
    show(spies(cfg, { patchConfig: refuse }));
    await ready();
    // Drafts the removal without its routes, as a reader who undid those lines would have it.
    fireEvent.click(screen.getByText(/^Edit gamma/));
    fireEvent.click(within(screen.getByText(/^Edit gamma/).closest("details") as HTMLElement).getByRole("button", { name: "Remove gamma from the file" }));
    const lines = within(draftLines()).getAllByRole("button", { name: "Drop" });
    // Drop both route lines the removal added.
    fireEvent.click(lines[2] as HTMLElement);
    fireEvent.click(within(draftLines()).getAllByRole("button", { name: "Drop" })[1] as HTMLElement);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("invalid config: route `fast` names unknown target `gamma`");
    expect(alert.textContent).toContain("gamma is still listed in route fast, and the draft removes it from the file.");
    expect(alert.textContent).toContain("gamma is still listed in route slow, and the draft removes it from the file.");
    expect(screen.getByText("causes the refusal")).toBeTruthy();
  });
  it("mends it in one step: the button adds the removal from that route, and the explanation no longer names it", async () => {
    const refuse = vi.fn<Client["patchConfig"]>().mockRejectedValue(new ApiError(422, "config_rejected", "invalid config: route `fast` names unknown target `gamma`"));
    const cfg = body({ routes: { fast: { type: "fallback", source: "file", targets: ["alpha", "gamma"] }, slow: { type: "fallback", source: "file", targets: ["gamma"] } } });
    show(spies(cfg, { patchConfig: refuse }));
    await ready();
    fireEvent.click(screen.getByText(/^Edit gamma/));
    fireEvent.click(within(screen.getByText(/^Edit gamma/).closest("details") as HTMLElement).getByRole("button", { name: "Remove gamma from the file" }));
    fireEvent.click(within(draftLines()).getAllByRole("button", { name: "Drop" })[2] as HTMLElement);
    fireEvent.click(within(draftLines()).getAllByRole("button", { name: "Drop" })[1] as HTMLElement);
    await screen.findByRole("alert");
    fireEvent.click(within(draftDetails()).getByRole("button", { name: "Remove gamma from route fast" }));
    expect(within(draftLines()).getByText("Remove gamma from route fast, because it is removed from the file")).toBeTruthy();
    await waitFor(() => { expect(refuse).toHaveBeenCalledTimes(2); });
    await waitFor(() => { expect(draftDetails().textContent).not.toContain("still listed in route fast"); });
    expect(draftDetails().textContent).toContain("still listed in route slow");
  });
  it("shows a hostile name in a message as text", async () => {
    const msg = "route `<img src=x onerror=alert(1)>` names unknown target `gamma`";
    show(spies(body(), { patchConfig: vi.fn<Client["patchConfig"]>().mockRejectedValue(new ApiError(422, "config_rejected", msg)) }));
    await draftAddGamma();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(msg);
    expect(document.querySelector("img")).toBeNull();
  });
});

describe("the draft's bar", () => {
  it("is the same on another page, with the count, the state, Export and Discard, and no lines", async () => {
    show(spies());
    await draftAddGamma();
    void act(() => { go("view=config&page=providers"); });
    const bar = within(draftPanel());
    expect(bar.getByText("1 change")).toBeTruthy();
    expect(await bar.findByText(/the result loads/)).toBeTruthy();
    expect(bar.queryByRole("button", { name: "Check" })).toBeNull();
    expect(bar.getByRole("button", { name: "Discard the draft" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Draft lines" })).toBeNull();
    openExport();
    expect(draftDetails().querySelector("pre")?.textContent).toContain('targets = ["alpha", "beta", "gamma"]');
  });

  it("is not shown for an empty draft, and the Routing page says where to start", async () => {
    show(spies());
    await ready();
    expect(screen.queryByRole("region", { name: "Draft changes" })).toBeNull();
    expect(screen.getByText(/Nothing is drafted/)).toBeTruthy();
  });

  it("goes away when the draft is discarded", async () => {
    show(spies());
    await draftAddGamma();
    fireEvent.click(within(draftPanel()).getByRole("button", { name: "Discard the draft" }));
    expect(screen.queryByRole("region", { name: "Draft changes" })).toBeNull();
  });

  it("offers no Export for a refusal", async () => {
    show(spies(body(), { patchConfig: vi.fn<Client["patchConfig"]>().mockRejectedValue(new ApiError(422, "config_rejected", "no")) }));
    await draftAddGamma();
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
  });
});

describe("a credential the gateway no longer accepts", () => {
  it("returns to sign-in", async () => {
    const onRefused = vi.fn();
    const s = spies(body(), { patchConfig: vi.fn<Client["patchConfig"]>().mockRejectedValue(new ApiError(401, null, "no")) });
    show(s, ["read", "config"], onRefused);
    await draftAddGamma();
    await waitFor(() => { expect(onRefused).toHaveBeenCalled(); });
  });
});
