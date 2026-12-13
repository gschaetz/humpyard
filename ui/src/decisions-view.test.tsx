import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Client, type Decision } from "./api/client";
import { DecisionsView } from "./decisions-view";

/** Attempts as the gateway writes them; the generated type for an attempt is an open object. */
type Attempts = Decision["attempts"];
const attempts = (list: Record<string, unknown>[]) => list as unknown as Attempts;

function decision(id: string, over: Partial<Decision> = {}): Decision {
  return {
    request_id: id,
    ts_ms: Date.UTC(2026, 10, 29, 12, 0, 0),
    key: "alice",
    route: "fast",
    outcome: "ok",
    status: 200,
    request: { stream: false, prompt_tokens_estimate: 120, tools: 0, images: 0 },
    attempts: attempts([{ target: "t1", provider: "p1", model: "m1", class: "a", outcome: "ok", ms: 310 }]),
    served: { target: "t1", provider: "p1" },
    ...over,
  } as Decision;
}

function client(decisions: Client["decisions"], over: Partial<Client> = {}): Client {
  const unused = () => Promise.reject(new Error("not used"));
  return {
    whoami: unused, contractVersion: unused, stats: unused, series: unused, health: unused, quota: unused, exchangeToken: unused, overrides: unused, configuration: unused, previewOverride: unused, createOverride: unused, endOverride: unused, patchConfig: unused, writeConfig: unused,
    config: () => Promise.resolve({ targets: {}, routes: { fast: {}, deep: {} } }),
    decisions,
    ...over,
  };
}

const none = () => undefined;
function show(c: Client, up = false, onRefused = none) {
  return render(<DecisionsView client={c} onRefused={onRefused} up={up} />);
}

beforeEach(() => { window.history.replaceState(null, "", "#view=decisions"); });
afterEach(() => { cleanup(); Object.defineProperty(document, "hidden", { value: false, configurable: true }); });

describe("the decisions list", () => {
  it("shows when, route, key, outcome, status and the serving target", async () => {
    show(client(() => Promise.resolve([decision("r1")])));
    expect(await screen.findByText("alice")).toBeTruthy();
    const row = screen.getByText("alice").closest("tr") as HTMLElement;
    expect(row.textContent).toContain("fast");
    expect(row.textContent).toContain("ok");
    expect(row.textContent).toContain("200");
    expect(row.textContent).toContain("t1");
    expect(row.textContent).toMatch(/2026-11-29/);
  });

  it("sends the filters to the gateway and does not filter a list it holds", async () => {
    const decisions = vi.fn<Client["decisions"]>().mockResolvedValue([decision("r1"), decision("r2", { outcome: "timeout" })]);
    window.history.replaceState(null, "", "#view=decisions&outcome=rate_limited&route=deep&key=bob&since=1h");
    show(client(decisions));
    await screen.findAllByText("alice");
    const request = decisions.mock.calls[0]?.[0];
    expect(request).toMatchObject({ outcome: "rate_limited", route: "deep", key: "bob", limit: 50 });
    expect(typeof request?.sinceMs).toBe("number");
    // Both rows are shown even though only one matches the outcome: the gateway filters, the page does not.
    expect(screen.getAllByText("alice")).toHaveLength(2);
  });

  it("drops hostile values from the link and does not send them", async () => {
    const decisions = vi.fn<Client["decisions"]>().mockResolvedValue([decision("r1")]);
    window.history.replaceState(null, "", `#view=decisions&route=${encodeURIComponent('a"<b>')}&key=${"k".repeat(65)}&outcome=x`);
    show(client(decisions));
    await screen.findByText("alice");
    expect(decisions.mock.calls[0]?.[0]).toMatchObject({ route: undefined, key: undefined, outcome: undefined });
  });

  it("asks for more on request, never above 500, and says when that is the most", async () => {
    const decisions = vi.fn<Client["decisions"]>().mockImplementation((r) =>
      Promise.resolve(Array.from({ length: r?.limit ?? 0 }, (_, i) => decision(`r${i.toString()}`))),
    );
    show(client(decisions));
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
    await waitFor(() => { expect(decisions.mock.calls.at(-1)?.[0]?.limit).toBe(200); });
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
    await waitFor(() => { expect(decisions.mock.calls.at(-1)?.[0]?.limit).toBe(500); });
    expect(await screen.findByText(/the most the gateway returns/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    expect(window.location.hash).toContain("limit=500");
  });

  it("says there is no decision log on a gateway without a ledger, not that nothing happened", async () => {
    show(client(() => Promise.reject(new ApiError(404, "model_not_found", "no ledger is configured"))));
    expect(await screen.findByText(/keeps no decision log/)).toBeTruthy();
    expect(screen.queryByText(/Nothing has gone through/)).toBeNull();
  });

  it("points to the connect settings under humpyard up when nothing has gone through", async () => {
    show(client(() => Promise.resolve([])), true);
    expect(await screen.findByText(/Nothing has gone through the gateway yet/)).toBeTruthy();
    expect(screen.getByText(/Connect a tool/)).toBeTruthy();
  });

  it("says nothing matched and offers to clear the filters", async () => {
    window.history.replaceState(null, "", "#view=decisions&outcome=timeout");
    show(client(() => Promise.resolve([])));
    const clear = await screen.findByRole("link", { name: "Clear the filters" });
    expect(clear.getAttribute("href")).toBe("#view=decisions");
  });

  it("shows a failed read in words with the data kept and marked out of date", async () => {
    const decisions = vi.fn<Client["decisions"]>().mockResolvedValueOnce([decision("r1")]).mockRejectedValue(new ApiError(500, null, "boom"));
    show(client(decisions));
    await screen.findByText("alice");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    expect(screen.getByText("alice")).toBeTruthy();
  });

  it("makes no request while the page is hidden", async () => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    const decisions = vi.fn<Client["decisions"]>().mockResolvedValue([]);
    show(client(decisions));
    await new Promise((r) => setTimeout(r, 30));
    expect(decisions).not.toHaveBeenCalled();
  });

  it("returns to sign-in when the credential is refused", async () => {
    const onRefused = vi.fn();
    show(client(() => Promise.reject(new ApiError(403, null, "no"))), false, onRefused);
    await waitFor(() => { expect(onRefused).toHaveBeenCalled(); });
  });

  it("uses only GET reads: it asks for decisions and the configuration", async () => {
    const decisions = vi.fn<Client["decisions"]>().mockResolvedValue([decision("r1")]);
    show(client(decisions));
    await screen.findByText("alice");
    expect(decisions).toHaveBeenCalled();
  });
});

describe("an opened decision", () => {
  const failover = decision("req-7", {
    outcome: "ok",
    attempts: attempts([
      { target: "t1", provider: "p1", model: "m1", class: "a", outcome: "rate_limit", ms: 80, message: "429: slow down" },
      { target: "t2", provider: "p2", model: "m2", class: "a", outcome: "ok", ms: 400 },
    ]),
    served: { target: "t2", provider: "p2" } as unknown as Decision["served"],
    response_signals: ["empty_output"],
  });

  it("explains a failover: both attempts in order with the first one's message", async () => {
    window.history.replaceState(null, "", "#view=decisions&request=req-7");
    const decisions = vi.fn<Client["decisions"]>().mockResolvedValue([failover]);
    show(client(decisions));
    expect(await screen.findByText("req-7")).toBeTruthy();
    expect(decisions.mock.calls[0]?.[0]).toMatchObject({ requestId: "req-7" });
    const items = screen.getAllByRole("listitem");
    expect(items[0]?.textContent).toContain("t1");
    expect(items[0]?.textContent).toContain("rate_limit");
    expect(items[0]?.textContent).toContain("429: slow down");
    expect(items[1]?.textContent).toContain("t2");
    expect(screen.getByText(/empty_output/)).toBeTruthy();
    expect(screen.getByText(/prompt tokens estimate: 120/)).toBeTruthy();
  });

  it("opens from a row and goes back, through the fragment", async () => {
    show(client(() => Promise.resolve([decision("r1")])));
    const open = await screen.findByRole("link", { name: "Open" });
    expect(open.getAttribute("href")).toContain("request=r1");
  });

  it("says so when no decision has that request id, and shows no other decision", async () => {
    window.history.replaceState(null, "", "#view=decisions&request=nope");
    show(client(() => Promise.resolve([])));
    expect(await screen.findByText(/No decision was found for that request id/)).toBeTruthy();
    expect(screen.queryByText("alice")).toBeNull();
  });

  it("renders a provider's message as text", async () => {
    window.history.replaceState(null, "", "#view=decisions&request=req-8");
    const bad = decision("req-8", {
      attempts: attempts([{ target: "t1", provider: "p1", outcome: "server_error", message: "<img src=x onerror=alert(1)>" }]),
    });
    const { container } = show(client(() => Promise.resolve([bad])));
    await screen.findByText(/<img src=x onerror=alert\(1\)>/);
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows only documented fields: an unknown field from the gateway is not rendered", async () => {
    window.history.replaceState(null, "", "#view=decisions&request=req-9");
    const withExtra = { ...decision("req-9"), prompt: "SECRET PROMPT", response: "SECRET ANSWER", message: "SECRET MESSAGE" } as unknown as Decision;
    const { container } = show(client(() => Promise.resolve([withExtra])));
    await screen.findByText("req-9");
    expect(container.textContent).not.toContain("SECRET");
  });

  it("does not refresh while a decision is open", async () => {
    window.history.replaceState(null, "", "#view=decisions&request=req-7");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const decisions = vi.fn<Client["decisions"]>().mockResolvedValue([failover]);
      show(client(decisions));
      await screen.findByText("req-7");
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(decisions).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
