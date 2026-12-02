// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PasswordResetFlow } from "./password-reset-flow";

const h = vi.hoisted(() => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
  request: vi.fn(),
  complete: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    children,
    ...rest
  }: { to: string; children: ReactNode } & Record<string, unknown>) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/lib/mobile-app", () => ({ inMobileApp: () => false }));
vi.mock("../people.auth", () => ({ requestPasswordResetFromSupabase: h.request }));
vi.mock("../people.actions", () => ({ completePasswordResetFn: h.complete }));

beforeEach(() => {
  window.history.replaceState(null, "", "/reset-password");
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const recoveryHash = "#access_token=at&refresh_token=rt&type=recovery";
const email = () => screen.getByLabelText("Email") as HTMLInputElement;
const send = () => screen.getByRole("button", { name: "Send reset link" }) as HTMLButtonElement;

async function openRequest() {
  render(<PasswordResetFlow />);
  await screen.findByRole("heading", { name: "Reset your password" });
}

describe("reset password: request", () => {
  it("draws the heading, hint, email field, button and switch link", async () => {
    await openRequest();
    expect(screen.getByText("Enter your email below")).toBeTruthy();
    expect(send()).toBeTruthy();
    const back = screen.getByRole("link", {
      name: "Do you remember your password? Sign in",
    });
    expect(back.getAttribute("href")).toBe("/login");
    // The reset screen has no legal line.
    expect(screen.queryByRole("link", { name: "Terms" })).toBeNull();
  });

  it("rejects an empty email and a malformed one without a request", async () => {
    await openRequest();
    fireEvent.click(send());
    for (const bad of ["   ", "ben", "ben@", "@x.com", "ben @x.com", "ben@x"]) {
      fireEvent.change(email(), { target: { value: bad } });
      fireEvent.click(send());
    }
    expect(h.toast.error).toHaveBeenCalledTimes(7);
    expect(h.request).not.toHaveBeenCalled();
  });

  it("sends once on a double click, then shows the link-sent state with the email", async () => {
    let resolve!: () => void;
    h.request.mockReturnValue(new Promise<void>((r) => (resolve = r)));
    await openRequest();
    fireEvent.change(email(), { target: { value: " ben@example.com " } });
    fireEvent.click(send());
    fireEvent.click(screen.getByRole("button", { name: /Sending/ }));
    expect(h.request).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("button", { name: /Sending/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    await act(async () => resolve());
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeTruthy();
    expect(h.request.mock.calls[0][0]).toBe("ben@example.com");
    expect(screen.getByText(/ben@example\.com/)).toBeTruthy();
  });

  it("keeps a very long unicode address intact", async () => {
    h.request.mockResolvedValue(undefined);
    await openRequest();
    const long = `${"ü".repeat(200)}@例え.jp`;
    fireEvent.change(email(), { target: { value: long } });
    fireEvent.click(send());
    await waitFor(() => expect(h.request).toHaveBeenCalled());
    expect(h.request.mock.calls[0][0]).toBe(long);
  });

  it("reports a failed request (offline) and lets her retry", async () => {
    h.request.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await openRequest();
    fireEvent.change(email(), { target: { value: "ben@example.com" } });
    fireEvent.click(send());
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Failed to fetch"));
    await waitFor(() => expect(send().disabled).toBe(false));
  });
});

describe("reset password: set new password", () => {
  async function openSet() {
    window.history.replaceState(null, "", `/reset-password${recoveryHash}`);
    render(<PasswordResetFlow />);
    await screen.findByRole("heading", { name: "Choose a new password" });
  }
  const pw = () => screen.getByLabelText("New password") as HTMLInputElement;
  const confirm = () => screen.getByLabelText("Confirm new password") as HTMLInputElement;
  const save = () => screen.getByRole("button", { name: "Save new password" }) as HTMLButtonElement;

  it("removes the tokens from the address bar", async () => {
    await openSet();
    expect(window.location.hash).toBe("");
  });

  it("shows a mismatch and a too-short password in the card, and sends nothing", async () => {
    await openSet();
    fireEvent.change(pw(), { target: { value: "abc" } });
    fireEvent.change(confirm(), { target: { value: "abc" } });
    fireEvent.click(save());
    expect((await screen.findByRole("alert")).textContent).toBeTruthy();
    fireEvent.change(pw(), { target: { value: "secret1" } });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(confirm(), { target: { value: "secret2" } });
    fireEvent.click(save());
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(h.complete).not.toHaveBeenCalled();
  });

  it("the eyes toggle each password field on its own", async () => {
    await openSet();
    const eyes = screen.getAllByRole("button", { name: "Show password" });
    fireEvent.click(eyes[0]);
    expect(pw().type).toBe("text");
    expect(confirm().type).toBe("password");
  });

  it("saves once on a double click and shows the success state", async () => {
    let resolve!: () => void;
    h.complete.mockReturnValue(new Promise<void>((r) => (resolve = r)));
    await openSet();
    fireEvent.change(pw(), { target: { value: "secret1" } });
    fireEvent.change(confirm(), { target: { value: "secret1" } });
    fireEvent.click(save());
    fireEvent.click(screen.getByRole("button", { name: /Saving/ }));
    expect(h.complete).toHaveBeenCalledTimes(1);
    expect(h.complete.mock.calls[0][0].data).toEqual({
      accessToken: "at",
      refreshToken: "rt",
      password: "secret1",
    });
    await act(async () => resolve());
    expect(
      await screen.findByRole("heading", { name: "Password reset successfully!" }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Or sign in here" }).getAttribute("href")).toBe(
      "/login",
    );
  });

  it("keeps a fixable server error on the form, but sends a dead link to the expired state", async () => {
    h.complete.mockRejectedValueOnce(new Error("New password must differ"));
    await openSet();
    fireEvent.change(pw(), { target: { value: "secret1" } });
    fireEvent.change(confirm(), { target: { value: "secret1" } });
    fireEvent.click(save());
    expect((await screen.findByRole("alert")).textContent).toContain("New password must differ");
    h.complete.mockRejectedValueOnce(new Error("Token has expired"));
    fireEvent.click(save());
    expect(
      await screen.findByRole("heading", { name: "This reset link has expired" }),
    ).toBeTruthy();
  });
});

describe("reset password: expired link", () => {
  it("shows the expired state for a Supabase error in the address bar and can start over", async () => {
    window.history.replaceState(
      null,
      "",
      "/reset-password#error=access_denied&error_description=Email+link+is+invalid+or+has+expired",
    );
    render(<PasswordResetFlow />);
    expect(
      await screen.findByRole("heading", { name: "This reset link has expired" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send a new link" }));
    expect(await screen.findByRole("heading", { name: "Reset your password" })).toBeTruthy();
  });
});

describe("reset password: Enter submits (real forms)", () => {
  it("request: the email field and button are one form; a submit sends one link", async () => {
    h.request.mockResolvedValue(undefined);
    await openRequest();
    const form = email().closest("form") as HTMLFormElement;
    expect(form).not.toBeNull();
    expect(form.noValidate).toBe(true);
    expect(send().type).toBe("submit");
    expect(email().autocomplete).toBe("email");
    fireEvent.change(email(), { target: { value: "ben@example.com" } });
    fireEvent.submit(form);
    fireEvent.submit(form);
    await screen.findByRole("heading", { name: "Check your email" });
    expect(h.request).toHaveBeenCalledTimes(1);
  });

  it("request: Enter on an empty field shows the message and sends nothing", async () => {
    await openRequest();
    fireEvent.submit(email().closest("form")!);
    expect(h.toast.error).toHaveBeenCalledTimes(1);
    expect(h.request).not.toHaveBeenCalled();
  });

  it("set a new password: both fields and the button are one form; a submit saves once", async () => {
    h.complete.mockResolvedValue(undefined);
    window.history.replaceState(null, "", `/reset-password${recoveryHash}`);
    render(<PasswordResetFlow />);
    await screen.findByRole("heading", { name: "Choose a new password" });
    const pw = screen.getByLabelText("New password") as HTMLInputElement;
    const confirm = screen.getByLabelText("Confirm new password") as HTMLInputElement;
    const form = pw.closest("form") as HTMLFormElement;
    expect(form).not.toBeNull();
    expect(confirm.closest("form")).toBe(form);
    expect(pw.autocomplete).toBe("new-password");
    expect(
      (screen.getByRole("button", { name: "Save new password" }) as HTMLButtonElement).type,
    ).toBe("submit");
    fireEvent.change(pw, { target: { value: "secret1" } });
    fireEvent.change(confirm, { target: { value: "secret1" } });
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(h.complete).toHaveBeenCalledTimes(1));
  });
});
