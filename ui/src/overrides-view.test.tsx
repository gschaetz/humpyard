import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Client, type Override } from "./api/client";
import { OverridesView, timeLeft } from "./overrides-view";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 7, 12, 0, 0);

function row(over: Partial<Override> = {}): Override {
  return { id: 1, kind: "drain_provider", subject: "kilocode", route: null, reason: "dead key", created_by: "admin:gary", created_ms: T0 - HOUR, expires_ms: T0 + 3 * HOUR + 20 * 60_000, expires_in_secs: 11_000, stale: false, ...over };
}

/** A client whose `overrides` answers, and whose every other read fails the test. */
function client(overrides: Client["overrides"]): Client {
  const forbidden = () => Promise.reject(new Error("the Overrides view must read only the overrides"));
  return { whoami: forbidden, contractVersion: forbidden, stats: forbidden, series: forbidden, health: forbidden, config: forbidden, decisions: forbidden, quota: forbidden, exchangeToken: forbidden, patchConfig: forbidden, writeConfig: forbidden, configuration: forbidden, previewOverride: forbidden, createOverride: forbidden, endOverride: forbidden, overrides };
}
const show = (c: Client, onRefused = () => undefined) => render(<OverridesView client={c} onRefused={onRefused} />);

beforeEach(() => {
  window.history.replaceState(null, "", "#view=overrides");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
});
afterEach(() => { cleanup(); vi.useRealTimers(); Object.defineProperty(document, "hidden", { value: false, configurable: true }); });

describe("the overrides in force", () => {
  it("says in words what a drained provider does, who made it, why, and when it ends", async () => {
    show(client(() => Promise.resolve([row()])));
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Stops every endpoint of the provider being tried")).toBeTruthy();
    expect(within(table).getByText("drain_provider")).toBeTruthy();
    expect(within(table).getByText("kilocode")).toBeTruthy();
    expect(within(table).getByText("dead key")).toBeTruthy();
    expect(within(table).getByText("admin:gary")).toBeTruthy();
    expect(within(table).getByText("in 3 h 20 min")).toBeTruthy();
  });

  it("words a disabled target and a pinned route, and shows a pin's route", async () => {
    show(client(() => Promise.resolve([row({ id: 2, kind: "disable_target", subject: "deep" }), row({ id: 3, kind: "pin_route", subject: "deep", route: "fast" })])));
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Takes the target out of every route")).toBeTruthy();
    expect(within(table).getByText("Cuts the route to the target")).toBeTruthy();
    expect(within(table).getByText("on route fast")).toBeTruthy();
  });

  it("marks a stale override as doing nothing", async () => {
    show(client(() => Promise.resolve([row({ stale: true })])));
    await screen.findByText(/names something a reload removed, so it does nothing now/);
  });

  it("writes the time left from the expiry and the time of the read, not from the stale seconds the API sent", async () => {
    show(client(() => Promise.resolve([row({ expires_ms: T0 + 90 * 60_000, expires_in_secs: 999_999 })])));
    expect(await screen.findByText("in 1 h 30 min")).toBeTruthy();
    expect(screen.queryByText(/999/)).toBeNull();
  });

  it("states what an override can cause, with a list and without one", async () => {
    show(client(() => Promise.resolve([row()])));
    expect(await screen.findByText(/fails closed: if overrides leave a route with no target, that route answers 503/)).toBeTruthy();
    cleanup();
    show(client(() => Promise.resolve([])));
    expect(await screen.findByText(/fails closed/)).toBeTruthy();
  });

  it("says nothing is in force and that every target is eligible, and that overrides are kept in the ledger without claiming which case this is", async () => {
    show(client(() => Promise.resolve([])));
    await screen.findByText(/No override is in force, so every target is eligible apart from endpoint health/);
    expect(screen.getByText(/Overrides are kept in the ledger, so a gateway without one never has any/)).toBeTruthy();
    expect(screen.queryByText(/cannot be told apart/)).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows every string from the gateway as text", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    const { container } = show(client(() => Promise.resolve([row({ reason: evil, subject: evil, created_by: evil, route: evil, kind: "pin_route" })])));
    await screen.findByRole("table");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getAllByText(evil, { exact: false }).length).toBeGreaterThan(0);
  });

  it("copes with a kind it does not know and with missing fields", async () => {
    const odd = { id: 9, kind: "something_new" } as unknown as Override;
    show(client(() => Promise.resolve([odd])));
    expect(await screen.findByText("An override of a kind this page does not know")).toBeTruthy();
    expect(screen.getByText("something_new")).toBeTruthy();
  });
});

describe("the history switch", () => {
  const mixed = [
    row({ id: 1, status: "active" }),
    row({ id: 2, subject: "groq", status: "expired", ended_ms: T0 - 2 * HOUR, expires_ms: T0 - 2 * HOUR }),
    row({ id: 3, subject: "deep", kind: "disable_target", status: "revoked", ended_ms: T0 - 5 * HOUR }),
  ];

  it("asks for no history and lists nothing ended until it is switched on", async () => {
    const overrides = vi.fn<Client["overrides"]>().mockResolvedValue([row()]);
    show(client(overrides));
    await screen.findByRole("table");
    expect(overrides.mock.calls[0]?.[0]).toBe(false);
    expect(screen.queryByText(/Ended in the last 30 days/)).toBeNull();
  });

  it("asks for history, keeps it in the address, and lists the ended ones apart with how they ended", async () => {
    const overrides = vi.fn<Client["overrides"]>().mockResolvedValue(mixed);
    show(client(overrides));
    await screen.findByRole("table");
    fireEvent.click(screen.getByLabelText(/Include the last 30 days of ended overrides/));
    await waitFor(() => { expect(overrides).toHaveBeenLastCalledWith(true, expect.anything()); });
    expect(window.location.hash).toBe("#view=overrides&history=1");
    await screen.findByRole("heading", { name: "Ended in the last 30 days" });
    const tables = screen.getAllByRole("table");
    expect(tables).toHaveLength(2);
    // The one in force is in the first table, the two that ended in the second, each with its status.
    expect(within(tables[0] as HTMLElement).getAllByRole("row")).toHaveLength(2);
    const ended = within(tables[1] as HTMLElement);
    expect(ended.getByText("expired")).toBeTruthy();
    expect(ended.getByText("revoked")).toBeTruthy();
    expect(ended.getByText("groq")).toBeTruthy();
  });

  it("says nothing ended when history is on and only ones in force came back", async () => {
    window.history.replaceState(null, "", "#view=overrides&history=1");
    show(client(() => Promise.resolve([row({ status: "active" })])));
    await screen.findByText(/No override ended in the last 30 days/);
  });

  it("turns history off again and stops asking for it", async () => {
    window.history.replaceState(null, "", "#view=overrides&history=1");
    const overrides = vi.fn<Client["overrides"]>().mockResolvedValue([]);
    show(client(overrides));
    await screen.findByText(/No override ended/);
    fireEvent.click(screen.getByLabelText(/Include the last 30 days of ended overrides/));
    await waitFor(() => { expect(overrides).toHaveBeenLastCalledWith(false, expect.anything()); });
    expect(window.location.hash).toBe("#view=overrides");
  });

  it("drops a hostile history value from the address and asks for none", async () => {
    window.history.replaceState(null, "", `#view=overrides&history=${encodeURIComponent("true&x=1")}`);
    const overrides = vi.fn<Client["overrides"]>().mockResolvedValue([]);
    show(client(overrides));
    await screen.findByText(/No override is in force/);
    expect(overrides.mock.calls[0]?.[0]).toBe(false);
  });
});

describe("times, refresh and failure", () => {
  it("writes times in the zone chosen, and keeps the choice in the address", async () => {
    show(client(() => Promise.resolve([row({ created_ms: Date.UTC(2026, 11, 7, 6, 0, 0) })])));
    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Times in"), { target: { value: "utc" } });
    expect(window.location.hash).toBe("#view=overrides&zone=utc");
    expect(await screen.findByText(/2026-12-07 06:00 UTC/)).toBeTruthy();
  });

  it("makes no request while the page is hidden", async () => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    const overrides = vi.fn<Client["overrides"]>().mockResolvedValue([]);
    show(client(overrides));
    await Promise.resolve();
    expect(overrides).not.toHaveBeenCalled();
  });

  it("returns to sign-in when the credential is refused", async () => {
    const onRefused = vi.fn();
    show(client(() => Promise.reject(new ApiError(401, null, "no"))), onRefused);
    await waitFor(() => { expect(onRefused).toHaveBeenCalled(); });
  });

  it("shows a failed read in words and keeps the last list, marked out of date", async () => {
    const overrides = vi.fn<Client["overrides"]>().mockResolvedValueOnce([row()]).mockRejectedValue(new ApiError(500, null, "boom"));
    show(client(overrides));
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    expect(screen.getByRole("table")).toBeTruthy();
  });

  it("reads only the overrides", async () => {
    // Every other read in the client fails the test; a read of anything else would show as an error here.
    show(client(() => Promise.resolve([row()])));
    await screen.findByRole("table");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the time left", () => {
  it("is written in minutes, hours and days from the expiry and the time of the read", () => {
    const at = (ms: number) => timeLeft(T0 + ms, T0);
    expect(at(30_000)).toBe("in under a minute");
    expect(at(5 * 60_000)).toBe("in 5 min");
    expect(at(89 * 60_000)).toBe("in 89 min");
    expect(at(3 * HOUR + 20 * 60_000)).toBe("in 3 h 20 min");
    expect(at(30 * HOUR)).toBe("in 30 h 0 min");
    expect(at(72 * HOUR)).toBe("in 3 days");
    expect(at(0)).toBe("ended");
    expect(at(-HOUR)).toBe("ended");
    expect(timeLeft(undefined, T0)).toBe("");
  });
});
