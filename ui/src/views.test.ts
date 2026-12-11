import { describe, expect, it } from "vitest";
import { VIEWS, parseView, viewFragment } from "./views";
import { parseQuery } from "./query";
import { parseDecisions } from "./decisions-query";
import { DEFAULT_FLOW, parseFlow } from "./flow-query";
import { DEFAULT_CONFIG, parseConfig } from "./config-query";
import { DEFAULT_OVERRIDES, parseOverrides } from "./overrides-query";

describe("the view in the fragment", () => {
  it("names each view and opens Models for anything else", () => {
    for (const view of VIEWS) expect(parseView(`#view=${view}`)).toBe(view);
    expect(parseView("")).toBe("models");
    expect(parseView("#view=overridez")).toBe("models");
    expect(parseView("#view=%3Cscript%3E")).toBe("models");
    expect(parseView("view=quota&view=decisions")).toBe("quota");
    expect(parseView("#VIEW=quota")).toBe("models");
  });

  it("writes a view's fragment and leaves the default bare", () => {
    expect(viewFragment("models")).toBe("");
    expect(viewFragment("quota")).toBe("view=quota");
    expect(viewFragment("flow")).toBe("view=flow");
    for (const view of VIEWS) expect(parseView(viewFragment(view))).toBe(view);
  });

  it("is not read by another view, and does not read another view's parameters", () => {
    const link = "view=decisions&route=fast&outcome=ok&request=abc&window=7d&group=route";
    expect(parseQuery(link).window).toBe("7d");
    expect(parseQuery(link).route).toBe("fast"); // the Models query has its own `route`; the link above is for another view
    expect(parseDecisions("view=quota&window=7d&group=route")).toEqual(parseDecisions(""));
    expect(parseView("window=7d&route=fast")).toBe("models");
  });

  it("opens the Flow view, which reads only its own parameters", () => {
    expect(parseView("#view=flow")).toBe("flow");
    // Another view's parameters change nothing in the flow, and the flow's `window` is its own fixed list.
    expect(parseFlow("view=decisions&outcome=ok&since=24h&request=abc&limit=200&zone=utc")).toEqual(DEFAULT_FLOW);
    expect(parseFlow("view=flow&window=30d").window).toBe(DEFAULT_FLOW.window);
  });

  it("opens the Config view, which reads only its own parameters", () => {
    expect(parseView("#view=config")).toBe("config");
    expect(viewFragment("config")).toBe("view=config");
    expect(parseConfig("view=flow&route=fast&pick=x&window=7d&history=1&outcome=ok")).toEqual(DEFAULT_CONFIG);
    expect(parseConfig("view=config&source=everything&q=%3Cb%3E")).toEqual(DEFAULT_CONFIG);
    expect(parseOverrides("view=config&q=kilo&source=generated&zone=utc&history=1")).toEqual({ history: true, zone: "utc" });
  });

  it("opens the Overrides view, which reads only its own parameters", () => {
    expect(parseView("#view=overrides")).toBe("overrides");
    expect(viewFragment("overrides")).toBe("view=overrides");
    // Another view's parameters change nothing in it, and its own are read against fixed values.
    expect(parseOverrides("view=flow&route=fast&pick=x&window=7d&outcome=ok&since=24h&limit=200")).toEqual(DEFAULT_OVERRIDES);
    expect(parseOverrides("view=overrides&history=maybe&zone=Mars")).toEqual(DEFAULT_OVERRIDES);
  });
});
