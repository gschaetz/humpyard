import { cleanup, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";
import type { Decision } from "./api/client";
import { DecisionsTable } from "./decision-rows";

const d = (id: string): Decision => ({ request_id: id, ts_ms: Date.UTC(2026, 11, 5, 12, 0, 0), key: "k", route: "r", outcome: "ok", status: 200, request: {}, attempts: [], served: { target: "t" } }) as unknown as Decision;
const open = (id: string) => `#view=decisions&request=${id}`;

afterEach(cleanup);

describe("the shared decisions table", () => {
  it("writes the lines of a note under their decision as text, and adds nothing when there are none", () => {
    const { container } = render(<DecisionsTable decisions={[d("a"), d("b")]} zone="utc" open={open} note={(x) => (x.request_id === "a" ? ["timeout: slow", "<img src=x onerror=alert(1)>"] : [])} />);
    expect(screen.getByText("timeout: slow")).toBeTruthy();
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelectorAll(".decision-note")).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Open" })).toHaveLength(2);
  });

  it("is the same table without a note", () => {
    const { container } = render(<DecisionsTable decisions={[d("a")]} zone="utc" open={open} />);
    expect(container.querySelectorAll(".decision-note")).toHaveLength(0);
    expect(screen.getAllByRole("row")).toHaveLength(2);
  });
});
