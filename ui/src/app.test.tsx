import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./app";
import { ApiError, type Client } from "./api/client";
import { clearCredential } from "./api/session";

const principal = { id: "gary", scopes: ["read"] } as Awaited<ReturnType<Client["whoami"]>>;

function fake(overrides: Partial<Client> = {}): Client {
  return {
    whoami: () => Promise.resolve(principal),
    contractVersion: () => Promise.resolve("1"),
    stats: () => Promise.reject(new Error("not used")),
    series: () => Promise.reject(new Error("not used")),
    config: () => Promise.resolve({ targets: {} }),
    quota: () => Promise.reject(new Error("not used")),
    decisions: () => Promise.reject(new Error("not used")),
    health: () => Promise.reject(new Error("not used")),
    exchangeToken: () => Promise.reject(new Error("not used")), overrides: () => Promise.reject(new Error("not used")), configuration: () => Promise.reject(new Error("not used")), previewOverride: () => Promise.reject(new Error("not used")), createOverride: () => Promise.reject(new Error("not used")), endOverride: () => Promise.reject(new Error("not used")), patchConfig: () => Promise.reject(new Error("not used")), writeConfig: () => Promise.reject(new Error("not used")),
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  clearCredential();
});

describe("the shell", () => {
  it("goes straight in when the API already accepts us (a credential held by humpyard ui)", async () => {
    render(<App client={fake()} />);
    expect(await screen.findByText("gary")).toBeTruthy();
    expect(screen.queryByText("Sign in")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the humpyard mark in the header as a decorative file from its own origin", async () => {
    const { container } = render(<App client={fake()} />);
    await screen.findByText("gary");
    const logo = container.querySelector("header img.logo");
    // Decorative (the name is beside it), and a file rather than a data: URI, which the page's policy would refuse.
    expect(logo?.getAttribute("alt")).toBe("");
    expect(logo?.getAttribute("src")).toMatch(/\.svg$/);
    expect(logo?.getAttribute("src")?.startsWith("data:")).toBe(false);
  });

  it("asks for a credential when the API refuses us", async () => {
    const refuse = () => Promise.reject(new ApiError(401, "admin_credential_invalid", "Invalid admin credential."));
    render(<App client={fake({ whoami: refuse })} />);
    expect(await screen.findByLabelText("Admin credential")).toBeTruthy();
  });

  it("reports a wrong credential in the API's words and keeps nothing", async () => {
    const refuse = () => Promise.reject(new ApiError(401, "admin_credential_invalid", "Invalid admin credential."));
    render(<App client={fake({ whoami: refuse })} />);
    fireEvent.input(await screen.findByLabelText("Admin credential"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByText("Sign in"));
    expect((await screen.findByRole("alert")).textContent).toBe("Invalid admin credential.");
    expect(sessionStorage.length).toBe(0);
  });

  it("keeps an accepted credential for the session and shows the data", async () => {
    const whoami = vi
      .fn<Client["whoami"]>()
      .mockRejectedValueOnce(new ApiError(401, null, "no"))
      .mockResolvedValue(principal);
    render(<App client={fake({ whoami })} />);
    fireEvent.input(await screen.findByLabelText("Admin credential"), { target: { value: "right" } });
    fireEvent.click(screen.getByText("Sign in"));
    expect(await screen.findByText("gary")).toBeTruthy();
    expect(sessionStorage.length).toBe(1);
    expect(localStorage.length).toBe(0);
  });

  it("forgets the credential on sign-out", async () => {
    sessionStorage.setItem("humpyard.admin.credential", "right");
    render(<App client={fake()} />);
    fireEvent.click(await screen.findByText("Sign out"));
    expect(await screen.findByLabelText("Admin credential")).toBeTruthy();
    expect(sessionStorage.length).toBe(0);
  });

  it("warns about a newer gateway, naming both versions, and still shows the data", async () => {
    render(<App client={fake({ contractVersion: () => Promise.resolve("2") })} />);
    const notice = await screen.findByRole("status");
    expect(notice.textContent).toContain("version 2");
    expect(notice.textContent).toContain("built for 1");
    expect(screen.getByText("gary")).toBeTruthy();
  });

  it("warns, and still shows the data, when the version cannot be read", async () => {
    const broken = () => Promise.reject(new ApiError(500, null, "boom"));
    render(<App client={fake({ contractVersion: broken })} />);
    expect((await screen.findByRole("status")).textContent).toContain("could not be read");
    expect(screen.getByText("gary")).toBeTruthy();
  });

  it("says so when the gateway cannot be reached, and tries again on request", async () => {
    const whoami = vi
      .fn<Client["whoami"]>()
      .mockRejectedValueOnce(new ApiError(0, null, "The admin API could not be reached."))
      .mockResolvedValue(principal);
    render(<App client={fake({ whoami })} />);
    expect((await screen.findByRole("alert")).textContent).toBe("The admin API could not be reached.");
    fireEvent.click(screen.getByText("Try again"));
    await waitFor(() => { expect(screen.getByText("gary")).toBeTruthy(); });
  });

  it("asks for humpyard ui's access token when it holds the credential, and goes in once it is exchanged", async () => {
    const whoami = vi
      .fn<Client["whoami"]>()
      .mockRejectedValueOnce(new ApiError(401, "ui_token_required", "Enter the access token."))
      .mockResolvedValue(principal);
    const exchangeToken = vi.fn<Client["exchangeToken"]>().mockResolvedValue(undefined);
    render(<App client={fake({ whoami, exchangeToken })} />);
    fireEvent.input(await screen.findByLabelText("Access token"), { target: { value: "tok" } });
    fireEvent.click(screen.getByText("Continue"));
    expect(await screen.findByText("gary")).toBeTruthy();
    expect(exchangeToken).toHaveBeenCalledWith("tok");
    expect(sessionStorage.length).toBe(0);
  });

  it("reports a wrong access token in the service's words", async () => {
    const need = () => Promise.reject(new ApiError(401, "ui_token_required", "Enter the access token."));
    const exchangeToken = () => Promise.reject(new ApiError(401, "ui_token_invalid", "That is not the access token."));
    render(<App client={fake({ whoami: need, exchangeToken })} />);
    fireEvent.input(await screen.findByLabelText("Access token"), { target: { value: "bad" } });
    fireEvent.click(screen.getByText("Continue"));
    expect((await screen.findByRole("alert")).textContent).toBe("That is not the access token.");
  });

  it("signs in from a token in the address (humpyard up) and takes it out of the address first", async () => {
    window.history.replaceState(null, "", "/#window=7d&token=linked-token");
    const whoami = vi
      .fn<Client["whoami"]>()
      .mockRejectedValueOnce(new ApiError(401, "ui_token_required", "Enter the access token."))
      .mockResolvedValue(principal);
    const exchangeToken = vi.fn<Client["exchangeToken"]>().mockResolvedValue(undefined);
    render(<App client={fake({ whoami, exchangeToken })} />);
    expect(await screen.findByText("gary")).toBeTruthy();
    expect(exchangeToken).toHaveBeenCalledWith("linked-token");
    expect(window.location.href).not.toContain("linked-token");
    expect(window.location.hash).toBe("#window=7d");
    window.history.replaceState(null, "", "/");
  });

  it("asks for the token when the one in the address is wrong", async () => {
    window.history.replaceState(null, "", "/#token=stale");
    const need = () => Promise.reject(new ApiError(401, "ui_token_required", "Enter the access token."));
    const exchangeToken = () => Promise.reject(new ApiError(401, "ui_token_invalid", "That is not the access token."));
    render(<App client={fake({ whoami: need, exchangeToken })} />);
    expect(await screen.findByLabelText("Access token")).toBeTruthy();
    expect(window.location.href).not.toContain("stale");
    window.history.replaceState(null, "", "/");
  });
});

describe("the views", () => {
  beforeEach(() => { window.history.replaceState(null, "", "#"); });

  it("opens the Models view without a view in the link, and the tabs switch views through the fragment", async () => {
    const decisions = vi.fn<Client["decisions"]>().mockResolvedValue([]);
    const quota = vi.fn<Client["quota"]>().mockResolvedValue({ object: "quota", providers: {} });
    render(<App client={fake({ decisions, quota })} />);
    expect(await screen.findByText("gary")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Models" }).getAttribute("aria-current")).toBe("page");
    expect(decisions).not.toHaveBeenCalled();
    expect(quota).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Quota" }));
    expect(await screen.findByText(/No provider names a quota source/)).toBeTruthy();
    expect(window.location.hash).toBe("#view=quota");
    expect(decisions).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Decisions" }));
    await waitFor(() => { expect(decisions).toHaveBeenCalled(); });
    expect(window.location.hash).toContain("view=decisions");
  });

  it("opens the Overrides view from its tab, reading the overrides only then", async () => {
    const overrides = vi.fn<Client["overrides"]>().mockResolvedValue([]);
    render(<App client={fake({ overrides })} />);
    expect(await screen.findByText("gary")).toBeTruthy();
    expect(overrides).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Overrides" }));
    await waitFor(() => { expect(overrides).toHaveBeenCalledWith(false, expect.anything()); });
    expect(window.location.hash).toBe("#view=overrides");
    expect(await screen.findByText(/No override is in force/)).toBeTruthy();
  });

  it("opens the Config view from its tab, reading the configuration for it only then", async () => {
    const configuration = vi.fn<Client["configuration"]>().mockResolvedValue({ config: { fingerprint: "abc123def456" }, targets: {} });
    render(<App client={fake({ configuration })} />);
    expect(await screen.findByText("gary")).toBeTruthy();
    expect(configuration).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Config" }));
    await waitFor(() => { expect(configuration).toHaveBeenCalledTimes(1); });
    expect(window.location.hash).toBe("#view=config");
    expect(await screen.findByText("abc123def456")).toBeTruthy();
  });

  it("opens the view a link names, and Models for an unknown one", async () => {
    window.history.replaceState(null, "", "#view=quota");
    const quota = vi.fn<Client["quota"]>().mockResolvedValue({ object: "quota", providers: {} });
    const decisions = vi.fn<Client["decisions"]>().mockResolvedValue([]);
    render(<App client={fake({ quota, decisions })} />);
    expect(await screen.findByText(/No provider names a quota source/)).toBeTruthy();
    expect(decisions).not.toHaveBeenCalled();
    cleanup();
    window.history.replaceState(null, "", "#view=nonsense");
    render(<App client={fake({ quota, decisions })} />);
    expect((await screen.findByRole("button", { name: "Models" })).getAttribute("aria-current")).toBe("page");
  });

  it("has no tabs on the sign-in screen", async () => {
    render(<App client={fake({ whoami: () => Promise.reject(new ApiError(401, null, "no")) })} />);
    await waitFor(() => { expect(screen.queryByText("Connecting…")).toBeNull(); });
    expect(screen.queryByRole("button", { name: "Quota" })).toBeNull();
  });
});
