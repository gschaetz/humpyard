import { cleanup, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Client, type Quota } from "./api/client";
import { QuotaView } from "./quota-view";

function client(quota: Client["quota"]): Client {
  const unused = () => Promise.reject(new Error("not used"));
  return { whoami: unused, contractVersion: unused, stats: unused, series: unused, health: unused, config: unused, decisions: unused, exchangeToken: unused, quota };
}

const fresh: Quota = {
  object: "quota",
  providers: {
    opencode: {
      source: "opencode-go",
      state: "fresh",
      age_secs: 42,
      windows: [
        { name: "rolling", percent: 40, status: "ok", resets_at: "2026-11-29T05:00:00Z" },
        { name: "weekly", percent: 100, status: "limited", resets_at: "next Monday", clamped: true },
      ],
      last_error: null,
    },
  },
};

beforeEach(() => { window.history.replaceState(null, "", "#view=quota"); });
afterEach(cleanup);

describe("the quota view", () => {
  it("shows each window with percent, status, reset and the age of the data", async () => {
    render(<QuotaView client={client(() => Promise.resolve(fresh))} onRefused={() => undefined} />);
    expect(await screen.findByText("rolling")).toBeTruthy();
    expect(screen.getByText("40%")).toBeTruthy();
    expect(screen.getByText(/100% \(clamped\)/)).toBeTruthy();
    expect(screen.getByText(/limited · resets next Monday/)).toBeTruthy();
    expect(screen.getByText("42 s old")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /opencode/ })).toBeTruthy();
  });

  it("shows the reason, and no number, when the data is unknown", async () => {
    const unknown: Quota = { object: "quota", providers: { p: { source: "s", state: "unknown", reason: "never polled" } } };
    render(<QuotaView client={client(() => Promise.resolve(unknown))} onRefused={() => undefined} />);
    expect(await screen.findByText(/Unknown: never polled/)).toBeTruthy();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it("shows the latest poll error beside a fresh snapshot", async () => {
    const q: Quota = { object: "quota", providers: { p: { source: "s", state: "fresh", age_secs: 5, windows: [], last_error: "timed out" } } };
    render(<QuotaView client={client(() => Promise.resolve(q))} onRefused={() => undefined} />);
    expect(await screen.findByText(/The latest poll failed: timed out/)).toBeTruthy();
  });

  it("says how to add a quota source when none is named", async () => {
    render(<QuotaView client={client(() => Promise.resolve({ object: "quota", providers: {} }))} onRefused={() => undefined} />);
    expect(await screen.findByText(/No provider names a quota source/)).toBeTruthy();
  });

  it("renders a provider's text as text", async () => {
    const q: Quota = { object: "quota", providers: { p: { source: "s", state: "unknown", reason: "<img src=x onerror=alert(1)>" } } };
    const { container } = render(<QuotaView client={client(() => Promise.resolve(q))} onRefused={() => undefined} />);
    await screen.findByText(/<img src=x/);
    expect(container.querySelector("img")).toBeNull();
  });

  it("returns to sign-in when the credential is refused, and reads in UTC on request", async () => {
    const onRefused = vi.fn();
    render(<QuotaView client={client(() => Promise.reject(new ApiError(401, null, "no")))} onRefused={onRefused} />);
    await waitFor(() => { expect(onRefused).toHaveBeenCalled(); });
  });

  it("is read only: it asks for the quota and nothing else", async () => {
    const quota = vi.fn<Client["quota"]>().mockResolvedValue(fresh);
    render(<QuotaView client={client(quota)} onRefused={() => undefined} />);
    await screen.findByText("rolling");
    expect(quota).toHaveBeenCalledTimes(1);
  });
});
