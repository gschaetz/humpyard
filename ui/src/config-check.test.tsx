import { act, cleanup, render } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Client, type ConfigEdit, type ConfigPatch } from "./api/client";
import { useDraftCheck, timing, type CheckState } from "./use-draft-check";

const patch: ConfigPatch = { object: "config_patch", changed: true, base_fingerprint: "fp1", fingerprint: "fp2", edits: 1, diff: "" };
const edit = (n: number): ConfigEdit[] => [{ op: "set", path: ["routes", "fast", "targets"], value: Array.from({ length: n }, (_, i) => `t${i.toString()}`) }];

type Spy = ReturnType<typeof vi.fn<Client["patchConfig"]>>;
let seen: CheckState = { kind: "idle" };
let again: () => void = () => undefined;

function Harness(props: { spy: Spy; fingerprint: string; edits: ConfigEdit[]; onRefused?: () => void; refreshNow?: () => void }) {
  const { state, checkAgain } = useDraftCheck({
    client: { patchConfig: props.spy } as unknown as Client,
    fingerprint: props.fingerprint,
    edits: props.edits,
    onRefused: props.onRefused ?? (() => undefined),
    refreshNow: props.refreshNow ?? (() => undefined),
  });
  seen = state;
  again = checkAgain;
  return <p>{state.kind}</p>;
}

/** Lets timers and the promises they start run. */
const run = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const setHidden = (hidden: boolean) => { void act(() => { Object.defineProperty(document, "hidden", { value: hidden, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }); };

beforeEach(() => { vi.useFakeTimers(); timing.pauseMs = 700; timing.minIntervalMs = 2000; seen = { kind: "idle" }; });
afterEach(() => { cleanup(); vi.useRealTimers(); setHidden(false); });

describe("checking the draft by itself", () => {
  it("sends nothing for an empty draft or one over the limit", async () => {
    const spy = vi.fn<Client["patchConfig"]>().mockResolvedValue(patch);
    const { rerender } = render(<Harness spy={spy} fingerprint="fp1" edits={[]} />);
    await run(10_000);
    expect(spy).not.toHaveBeenCalled();
    expect(seen.kind).toBe("idle");
    rerender(<Harness spy={spy} fingerprint="fp1" edits={Array.from({ length: 65 }, () => edit(1)[0] as ConfigEdit)} />);
    await run(10_000);
    expect(spy).not.toHaveBeenCalled();
  });

  it("waits for the draft to stop changing, then sends it once", async () => {
    const spy = vi.fn<Client["patchConfig"]>().mockResolvedValue(patch);
    render(<Harness spy={spy} fingerprint="fp1" edits={edit(1)} />);
    expect(seen.kind).toBe("waiting");
    await run(600);
    expect(spy).not.toHaveBeenCalled();
    await run(200);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[0]).toBe("fp1");
    expect(seen.kind).toBe("loads");
    await run(10_000);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("sends one request for a burst of ten choices, for the last draft", async () => {
    const spy = vi.fn<Client["patchConfig"]>().mockResolvedValue(patch);
    const { rerender } = render(<Harness spy={spy} fingerprint="fp1" edits={edit(1)} />);
    for (let n = 2; n <= 10; n += 1) { await run(200); rerender(<Harness spy={spy} fingerprint="fp1" edits={edit(n)} />); }
    await run(1000);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[1]).toEqual(edit(10));
  });

  it("does not show an answer for an older draft, and checks the current one next, no sooner than the interval", async () => {
    let resolve: (p: ConfigPatch) => void = () => undefined;
    const spy = vi.fn<Client["patchConfig"]>().mockImplementationOnce(() => new Promise<ConfigPatch>((r) => { resolve = r; })).mockResolvedValue(patch);
    const { rerender } = render(<Harness spy={spy} fingerprint="fp1" edits={edit(1)} />);
    await run(700);
    expect(seen.kind).toBe("checking");
    rerender(<Harness spy={spy} fingerprint="fp1" edits={edit(2)} />);
    await run(5000);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(seen.kind).toBe("waiting");
    await act(async () => { resolve(patch); await vi.advanceTimersByTimeAsync(0); });
    expect(seen.kind).toBe("waiting");
    await run(2100);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1]?.[1]).toEqual(edit(2));
    expect(seen.kind).toBe("loads");
  });

  it("never sends two requests closer than the interval", async () => {
    const spy = vi.fn<Client["patchConfig"]>().mockResolvedValue(patch);
    const { rerender } = render(<Harness spy={spy} fingerprint="fp1" edits={edit(1)} />);
    await run(700);
    expect(spy).toHaveBeenCalledTimes(1);
    rerender(<Harness spy={spy} fingerprint="fp1" edits={edit(2)} />);
    await run(900);
    expect(spy).toHaveBeenCalledTimes(1);
    await run(1200);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("sends nothing while the page is hidden and checks when it is shown", async () => {
    const spy = vi.fn<Client["patchConfig"]>().mockResolvedValue(patch);
    setHidden(true);
    render(<Harness spy={spy} fingerprint="fp1" edits={edit(1)} />);
    await run(10_000);
    expect(spy).not.toHaveBeenCalled();
    expect(seen.kind).toBe("waiting");
    setHidden(false);
    await run(800);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("a refusal", () => {
  it("is the gateway's words, and nothing more is sent until the draft changes", async () => {
    const spy = vi.fn<Client["patchConfig"]>().mockRejectedValue(new ApiError(422, "config_rejected", "route `a` names unknown target `b`"));
    const { rerender } = render(<Harness spy={spy} fingerprint="fp1" edits={edit(1)} />);
    await run(800);
    expect(seen).toEqual({ kind: "refused", aboutDraft: true, message: "route `a` names unknown target `b`" });
    await run(30_000);
    expect(spy).toHaveBeenCalledTimes(1);
    rerender(<Harness spy={spy} fingerprint="fp1" edits={edit(2)} />);
    await run(2800);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("that is not about the draft can be asked for again", async () => {
    const spy = vi.fn<Client["patchConfig"]>().mockRejectedValueOnce(new Error("network down")).mockResolvedValue(patch);
    render(<Harness spy={spy} fingerprint="fp1" edits={edit(1)} />);
    await run(800);
    expect(seen).toMatchObject({ kind: "refused", aboutDraft: false });
    void act(() => { again(); });
    await run(2800);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(seen.kind).toBe("loads");
  });

  it("on a stale fingerprint says so, reads the configuration again and checks against the new fingerprint", async () => {
    const refresh = vi.fn();
    const spy = vi.fn<Client["patchConfig"]>().mockRejectedValueOnce(new ApiError(409, "stale_fingerprint", "the file changed", null, "fp9")).mockResolvedValue(patch);
    const { rerender } = render(<Harness spy={spy} fingerprint="fp1" edits={edit(1)} refreshNow={refresh} />);
    await run(800);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(seen).toMatchObject({ kind: "refused", aboutDraft: false });
    rerender(<Harness spy={spy} fingerprint="fp9" edits={edit(1)} refreshNow={refresh} />);
    await run(2800);
    expect(spy.mock.calls[1]?.[0]).toBe("fp9");
  });

  it("from a credential the gateway no longer accepts returns to sign-in and sends nothing more", async () => {
    const refused = vi.fn();
    const spy = vi.fn<Client["patchConfig"]>().mockRejectedValue(new ApiError(401, null, "no"));
    render(<Harness spy={spy} fingerprint="fp1" edits={edit(1)} onRefused={refused} />);
    await run(800);
    expect(refused).toHaveBeenCalledTimes(1);
    await run(10_000);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
