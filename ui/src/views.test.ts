import { describe, expect, it } from "vitest";
import { VIEWS, parseView, viewFragment } from "./views";
import { parseQuery } from "./query";
import { parseDecisions } from "./decisions-query";

describe("the view in the fragment", () => {
  it("names each view and opens Models for anything else", () => {
    for (const view of VIEWS) expect(parseView(`#view=${view}`)).toBe(view);
    expect(parseView("")).toBe("models");
    expect(parseView("#view=overrides")).toBe("models");
    expect(parseView("#view=%3Cscript%3E")).toBe("models");
    expect(parseView("view=quota&view=decisions")).toBe("quota");
    expect(parseView("#VIEW=quota")).toBe("models");
  });

  it("writes a view's fragment and leaves the default bare", () => {
    expect(viewFragment("models")).toBe("");
    expect(viewFragment("quota")).toBe("view=quota");
    for (const view of VIEWS) expect(parseView(viewFragment(view))).toBe(view);
  });

  it("is not read by another view, and does not read another view's parameters", () => {
    const link = "view=decisions&route=fast&outcome=ok&request=abc&window=7d&group=route";
    expect(parseQuery(link).window).toBe("7d");
    expect(parseQuery(link).route).toBe("fast"); // the Models query has its own `route`; the link above is for another view
    expect(parseDecisions("view=quota&window=7d&group=route")).toEqual(parseDecisions(""));
    expect(parseView("window=7d&route=fast")).toBe("models");
  });
});
