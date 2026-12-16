// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ManagerAuthFlow } from "./manager-auth-flow";

const h = vi.hoisted(() => ({
  navigate: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
  openAppScreen: vi.fn(() => false),
  inApp: false,
  session: {} as Record<string, unknown>,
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
  useNavigate: () => h.navigate,
}));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/lib/mobile-app", () => ({
  inMobileApp: () => h.inApp,
  openAppScreen: h.openAppScreen,
}));
vi.mock("../hooks/use-session", () => ({ useSession: () => h.session }));
vi.mock("../people.auth", () => ({
  ExistingAccountError: class ExistingAccountError extends Error {},
}));
vi.mock("./household-switcher", () => ({
  JoinHouseholdForm: () => <div>join form</div>,
}));

const logIn = vi.fn();
const signUp = vi.fn();

beforeEach(() => {
  localStorage.clear();
  h.session = { status: "anon", logIn, signUp, logOut: vi.fn(), joinHousehold: vi.fn() };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.inApp = false;
  h.openAppScreen.mockReturnValue(false);
});

const email = () => screen.getByLabelText("Email") as HTMLInputElement;
const pw = () => screen.getByLabelText("Password", { exact: true }) as HTMLInputElement;
const signIn = () => screen.getByRole("button", { name: /^Sign in$/ }) as HTMLButtonElement;

function fill(e: string, p: string) {
  fireEvent.change(email(), { target: { value: e } });
  fireEvent.change(pw(), { target: { value: p } });
}

describe("sign in screen", () => {
  it("draws the heading, fields, forgot link, switch link and legal line", () => {
    render(<ManagerAuthFlow page="login" />);
    expect(screen.getByRole("heading", { name: "Let’s sign in" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Forgot?" }).getAttribute("href")).toBe(
      "/reset-password",
    );
    expect(screen.getByRole("button", { name: "New here? Create an account" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Terms" }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: "Privacy Policy" }).getAttribute("href")).toBe(
      "/privacy",
    );
    expect(screen.queryByText(/log in/i)).toBeNull();
  });

  it("tabs Email, Password, Show password, then Forgot?", () => {
    render(<ManagerAuthFlow page="login" />);
    const forgot = screen.getByRole("link", { name: "Forgot?" });
    const eye = screen.getByRole("button", { name: "Show password" });
    expect(email().compareDocumentPosition(pw()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pw().compareDocumentPosition(eye) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(eye.compareDocumentPosition(forgot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the confirmation-sent notice for ?sent=true", () => {
    render(<ManagerAuthFlow page="login" confirmationSent />);
    expect(screen.getByRole("status").textContent).toContain(
      "We sent a confirmation link to your email. Open it before you sign in.",
    );
  });

  it("has no notice without ?sent=true", () => {
    render(<ManagerAuthFlow page="login" />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("refuses an empty form and a whitespace-only email without calling the server", () => {
    render(<ManagerAuthFlow page="login" />);
    fireEvent.click(signIn());
    fill("   ", "secret1");
    fireEvent.click(signIn());
    expect(h.toast.error).toHaveBeenCalledTimes(2);
    expect(logIn).not.toHaveBeenCalled();
  });

  // PC manual test 2026-12-02 F5: a typo used to go to the server and come back
  // as "Invalid login credentials". The reset form and the app already check.
  it.each(["not-an-email", "a@b", "a b@c.com", "@c.com", "a@.com ", "a@@b.com"])(
    "refuses the malformed email %j with a message and no request",
    (bad) => {
      render(<ManagerAuthFlow page="login" />);
      fill(bad, "secret1");
      fireEvent.click(signIn());
      expect(h.toast.error).toHaveBeenCalledWith(
        "That email looks wrong. Check it again, e.g. ben@gmail.com.",
      );
      expect(logIn).not.toHaveBeenCalled();
    },
  );

  it("lets her fix a refused email and sign in", async () => {
    logIn.mockResolvedValue("needs_bootstrap");
    render(<ManagerAuthFlow page="login" />);
    fill("ben@gmail", "secret1");
    fireEvent.click(signIn());
    expect(logIn).not.toHaveBeenCalled();
    fill("  ben@gmail.com  ", "secret1");
    fireEvent.click(signIn());
    await waitFor(() =>
      expect(logIn).toHaveBeenCalledWith({ email: "ben@gmail.com", password: "secret1" }),
    );
  });

  it("sends very long and unicode input intact", async () => {
    logIn.mockResolvedValue("needs_bootstrap");
    render(<ManagerAuthFlow page="login" />);
    const longEmail = `${"a".repeat(300)}@例え.テスト`;
    const unicodePassword = `パスワード🔑${"ñ".repeat(500)}`;
    fill(longEmail, unicodePassword);
    fireEvent.click(signIn());
    await waitFor(() =>
      expect(logIn).toHaveBeenCalledWith({ email: longEmail, password: unicodePassword }),
    );
  });

  it("submits once on a double click and shows progress meanwhile", async () => {
    let resolve!: (v: string) => void;
    logIn.mockReturnValue(new Promise<string>((r) => (resolve = r)));
    render(<ManagerAuthFlow page="login" />);
    fill("ben@example.com", "secret1");
    const btn = signIn();
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(logIn).toHaveBeenCalledTimes(1);
    const busy = screen.getByRole("button", { name: /Signing in/ }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(email().disabled).toBe(true);
    await act(async () => resolve("needs_bootstrap"));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Sign in$/ })).toBeTruthy());
  });

  it("shows a wrong password as an error and lets her try again", async () => {
    logIn.mockRejectedValueOnce(new Error("Invalid login credentials"));
    render(<ManagerAuthFlow page="login" />);
    fill("ben@example.com", "wrong-pass");
    fireEvent.click(signIn());
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Invalid login credentials"));
    await waitFor(() => expect(signIn().disabled).toBe(false));
    logIn.mockResolvedValueOnce("needs_bootstrap");
    fireEvent.click(signIn());
    await waitFor(() => expect(logIn).toHaveBeenCalledTimes(2));
  });

  it("survives a network failure (offline) and re-enables the button", async () => {
    logIn.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<ManagerAuthFlow page="login" />);
    fill("ben@example.com", "secret1");
    fireEvent.click(signIn());
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Failed to fetch"));
    await waitFor(() => expect(signIn().disabled).toBe(false));
  });

  it("tells an unconfirmed email to confirm first and keeps the notice", async () => {
    logIn.mockResolvedValueOnce("confirmation_pending");
    render(<ManagerAuthFlow page="login" />);
    fill("ben@example.com", "secret1");
    fireEvent.click(signIn());
    await waitFor(() => expect(screen.getByRole("status")).toBeTruthy());
  });

  it("sends a member account to the app screen instead of the dashboard", async () => {
    logIn.mockResolvedValueOnce("helper");
    render(<ManagerAuthFlow page="login" />);
    fill("ana@example.com", "secret1");
    fireEvent.click(signIn());
    // Member-side reference, page 5 "04 Use the app" (3 December 2026).
    const heading = await screen.findByRole("heading", { name: "Your household is on your phone" });
    expect(heading).toBeTruthy();
    expect(h.navigate).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        "Member accounts open in the Linara app. Your tasks, pay, and rest days are waiting there.",
      ),
    ).toBeTruthy();
    const open = screen.getByRole("link", { name: "Open the Linara app" });
    expect(open.getAttribute("href")).toBe("linaramobile://sign-in");
    // The help line, with its bold part, reads as one sentence.
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === "P" &&
          el.textContent ===
            "Can't access the app? Ask your household manager to send you a code or invite link.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Your Linara is in the app/)).toBeNull();
    // Back to sign in returns to the form, still without leaving the page.
    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    await waitFor(() => expect(signIn()).toBeTruthy());
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("goes to sign-up from the switch link on the web and to the app's own screen inside it", () => {
    const { unmount } = render(<ManagerAuthFlow page="login" />);
    fireEvent.click(screen.getByRole("button", { name: "New here? Create an account" }));
    expect(h.navigate).toHaveBeenCalledWith({ to: "/signup", search: {} });
    unmount();
    h.inApp = true;
    h.openAppScreen.mockReturnValue(true);
    h.navigate.mockClear();
    render(<ManagerAuthFlow page="login" />);
    fireEvent.click(screen.getByRole("button", { name: "New here? Create an account" }));
    expect(h.openAppScreen).toHaveBeenCalledWith("create-account");
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("goes to the dashboard when already signed in", () => {
    h.session = { ...h.session, status: "authed" };
    render(<ManagerAuthFlow page="login" />);
    expect(h.navigate).toHaveBeenCalledWith({ to: "/manager/pass", replace: true });
  });
});

// F6: the page a signed-out deep link asked for, checked again here so a
// caller that forgets to validate still cannot send her off-site.
describe("after signing in, the return path", () => {
  it("goes to a valid one, query and hash kept, replacing /login", () => {
    h.session = { ...h.session, status: "authed" };
    render(<ManagerAuthFlow page="login" returnTo="/manager/money?helper=abc#pay" />);
    expect(h.navigate).toHaveBeenCalledTimes(1);
    expect(h.navigate).toHaveBeenCalledWith({
      href: "/manager/money?helper=abc#pay",
      replace: true,
    });
  });

  it("goes there once the sign-in itself succeeds", async () => {
    logIn.mockImplementation(async () => {
      h.session = { ...h.session, status: "authed" };
      return "authed";
    });
    const { rerender } = render(<ManagerAuthFlow page="login" returnTo="/manager/people" />);
    fill("ben@example.com", "secret1");
    fireEvent.click(signIn());
    await waitFor(() => expect(logIn).toHaveBeenCalledTimes(1));
    rerender(<ManagerAuthFlow page="login" returnTo="/manager/people" />);
    expect(h.navigate).toHaveBeenCalledWith({ href: "/manager/people", replace: true });
    expect(h.navigate).not.toHaveBeenCalledWith(expect.objectContaining({ to: "/manager/pass" }));
  });

  it.each([
    "//evil.com",
    "/\\evil.com",
    "https://evil.com/manager/pass",
    "javascript:alert(1)",
    "/manager/../../login",
    "/manager/%2e%2e/x",
    "/manager//evil.com",
    "/manager/pass@evil.com",
    "/login?next=/manager/pass",
    "",
  ])("falls back to Today for the hostile %j, never navigating by href", (hostile) => {
    h.session = { ...h.session, status: "authed" };
    render(<ManagerAuthFlow page="login" returnTo={hostile} />);
    expect(h.navigate).toHaveBeenCalledTimes(1);
    expect(h.navigate).toHaveBeenCalledWith({ to: "/manager/pass", replace: true });
  });

  it("does not navigate anywhere before the session is signed in", () => {
    render(<ManagerAuthFlow page="login" returnTo="/manager/people" />);
    expect(h.navigate).not.toHaveBeenCalled();
  });
});

describe("create account screen", () => {
  it("shows both options with their hints and the legal line", () => {
    render(<ManagerAuthFlow page="signup" />);
    expect(screen.getByRole("heading", { name: "Create an account" })).toBeTruthy();
    expect(screen.getByText("Which one are you?")).toBeTruthy();
    expect(screen.getByRole("button", { name: /I run a household/ }).textContent).toContain(
      "Set up your home, then invite your members.",
    );
    expect(screen.getByRole("button", { name: /I’m a household member/ }).textContent).toContain(
      "Use an invite code from your manager.",
    );
    expect(screen.getByRole("link", { name: "Terms" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Have an account? Sign in" })).toBeTruthy();
  });

  it("'I run a household' opens the manager sign-up steps", () => {
    render(<ManagerAuthFlow page="signup" />);
    fireEvent.click(screen.getByRole("button", { name: /I run a household/ }));
    expect(h.navigate).toHaveBeenCalledWith({ to: "/signup", search: { step: "household" } });
    expect(h.openAppScreen).not.toHaveBeenCalled();
  });

  it("'I'm a household member' opens the member step on the web", () => {
    render(<ManagerAuthFlow page="signup" />);
    fireEvent.click(screen.getByRole("button", { name: /I’m a household member/ }));
    expect(h.navigate).toHaveBeenCalledWith({ to: "/signup", search: { step: "kasambahay" } });
  });

  it("'I'm a household member' sends the app's kasambahay message inside the app", () => {
    h.inApp = true;
    h.openAppScreen.mockReturnValue(true);
    render(<ManagerAuthFlow page="signup" />);
    fireEvent.click(screen.getByRole("button", { name: /I’m a household member/ }));
    expect(h.openAppScreen).toHaveBeenCalledWith("kasambahay");
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("'Have an account? Sign in' goes to /login, or the app's sign-in inside the app", () => {
    const { unmount } = render(<ManagerAuthFlow page="signup" />);
    fireEvent.click(screen.getByRole("button", { name: "Have an account? Sign in" }));
    expect(h.navigate).toHaveBeenCalledWith({ to: "/login" });
    unmount();
    h.navigate.mockClear();
    h.inApp = true;
    h.openAppScreen.mockReturnValue(true);
    render(<ManagerAuthFlow page="signup" />);
    fireEvent.click(screen.getByRole("button", { name: "Have an account? Sign in" }));
    expect(h.openAppScreen).toHaveBeenCalledWith("sign-in");
    expect(h.navigate).not.toHaveBeenCalled();
  });
});

describe("household sign-up step", () => {
  const confirm = () => screen.getByLabelText("Confirm password") as HTMLInputElement;

  it("keeps its heading and asks only for the account", () => {
    render(<ManagerAuthFlow page="signup" step="household" />);
    expect(screen.getByRole("heading", { name: "Set up your household" })).toBeTruthy();
    expect(screen.queryByText("Your name", { exact: true })).toBeNull();
    expect(confirm()).toBeTruthy();
  });

  it("rejects mismatched and too-short passwords before any request", () => {
    render(<ManagerAuthFlow page="signup" step="household" />);
    fireEvent.change(email(), { target: { value: "ben@example.com" } });
    fireEvent.change(pw(), { target: { value: "secret1" } });
    fireEvent.change(confirm(), { target: { value: "secret2" } });
    fireEvent.click(screen.getByRole("button", { name: "Create household" }));
    fireEvent.change(pw(), { target: { value: "abc" } });
    fireEvent.change(confirm(), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Create household" }));
    expect(h.toast.error).toHaveBeenCalledTimes(2);
    expect(signUp).not.toHaveBeenCalled();
  });

  it("both password fields have their own eye", () => {
    render(<ManagerAuthFlow page="signup" step="household" />);
    const eyes = screen.getAllByRole("button", { name: "Show password" });
    expect(eyes).toHaveLength(2);
    fireEvent.click(eyes[1]);
    expect(confirm().type).toBe("text");
    expect(pw().type).toBe("password");
  });

  it("creates the account once on a double click", async () => {
    let resolve!: (v: string) => void;
    signUp.mockReturnValue(new Promise<string>((r) => (resolve = r)));
    render(<ManagerAuthFlow page="signup" step="household" />);
    fireEvent.change(email(), { target: { value: "ben@example.com" } });
    fireEvent.change(pw(), { target: { value: "secret1" } });
    fireEvent.change(confirm(), { target: { value: "secret1" } });
    const btn = screen.getByRole("button", { name: "Create household" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(signUp).toHaveBeenCalledTimes(1);
    await act(async () => resolve("authed"));
  });

  it("goes to /login?sent=true after sign-up needs email confirmation", async () => {
    signUp.mockResolvedValue("confirmation_pending");
    render(<ManagerAuthFlow page="signup" step="household" />);
    fireEvent.change(email(), { target: { value: "ben@example.com" } });
    fireEvent.change(pw(), { target: { value: "secret1" } });
    fireEvent.change(confirm(), { target: { value: "secret1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create household" }));
    await waitFor(() =>
      expect(h.navigate).toHaveBeenCalledWith({ to: "/login", search: { sent: true } }),
    );
  });

  it("in the app, tells the app to show sign-in with the confirm-email notice", async () => {
    h.inApp = true;
    h.openAppScreen.mockReturnValue(true);
    signUp.mockResolvedValue("confirmation_pending");
    render(<ManagerAuthFlow page="signup" step="household" />);
    fireEvent.change(email(), { target: { value: "ben@example.com" } });
    fireEvent.change(pw(), { target: { value: "secret1" } });
    fireEvent.change(confirm(), { target: { value: "secret1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create household" }));
    await waitFor(() => expect(h.openAppScreen).toHaveBeenCalledWith("sign-in", "confirm-email"));
    expect(h.navigate).not.toHaveBeenCalled();
  });
});

describe("household member screen (step=kasambahay)", () => {
  it("says the household is in one place, with the app button and the way back", () => {
    render(<ManagerAuthFlow page="signup" step="kasambahay" />);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.textContent).toBe("The household in one place");
    expect(
      screen.getByText(
        "Linara helps household members stay organised. Tasks, pay, and schedules are waiting there.",
      ),
    ).toBeTruthy();
    const open = screen.getByRole("link", { name: /Open the Linara app/ });
    expect(open.getAttribute("href")).toBe("linaramobile://sign-in");
    expect(screen.getByText("code or invite link").tagName).toBe("STRONG");
    expect(screen.getByRole("button", { name: "Back to sign in" })).toBeTruthy();
  });

  it("opens the app's member screen from the button inside the app, and never navigates", () => {
    h.inApp = true;
    h.openAppScreen.mockReturnValue(true);
    render(<ManagerAuthFlow page="signup" step="kasambahay" />);
    fireEvent.click(screen.getByRole("link", { name: /Open the Linara app/ }));
    expect(h.openAppScreen).toHaveBeenCalledWith("kasambahay");
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("Back to sign in goes to /login", () => {
    render(<ManagerAuthFlow page="signup" step="kasambahay" />);
    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(h.navigate).toHaveBeenCalledWith({ to: "/login" });
  });
});

describe("Enter submits (real forms)", () => {
  const formOf = (el: HTMLElement) => el.closest("form") as HTMLFormElement | null;

  it("sign in: both fields and the button sit in one form, and the button submits it", () => {
    render(<ManagerAuthFlow page="login" />);
    const form = formOf(email());
    expect(form).not.toBeNull();
    expect(formOf(pw())).toBe(form);
    expect(signIn().type).toBe("submit");
    expect(form!.noValidate).toBe(true);
    // The eye button must not submit the form when pressed.
    expect((screen.getByRole("button", { name: "Show password" }) as HTMLButtonElement).type).toBe(
      "button",
    );
  });

  it("sign in: a submit (what Enter in a field sends) signs in once", async () => {
    logIn.mockResolvedValue("needs_bootstrap");
    render(<ManagerAuthFlow page="login" />);
    fill("ben@example.com", "secret1");
    fireEvent.submit(formOf(email())!);
    await waitFor(() =>
      expect(logIn).toHaveBeenCalledWith({ email: "ben@example.com", password: "secret1" }),
    );
    expect(logIn).toHaveBeenCalledTimes(1);
  });

  it("sign in: Enter then a click, or two Enters, send one request while it is out", async () => {
    let resolve!: (v: string) => void;
    logIn.mockReturnValue(new Promise<string>((r) => (resolve = r)));
    render(<ManagerAuthFlow page="login" />);
    fill("ben@example.com", "secret1");
    const form = formOf(email())!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    fireEvent.click(screen.getByRole("button", { name: /Signing in/ }));
    expect(logIn).toHaveBeenCalledTimes(1);
    await act(async () => resolve("needs_bootstrap"));
  });

  it("sign in: Enter on an empty form shows the message and sends nothing", () => {
    render(<ManagerAuthFlow page="login" />);
    fireEvent.submit(formOf(email())!);
    expect(h.toast.error).toHaveBeenCalledTimes(1);
    expect(logIn).not.toHaveBeenCalled();
  });

  it("sign in: asks the browser for the right autocomplete values", () => {
    render(<ManagerAuthFlow page="login" />);
    expect(email().autocomplete).toBe("username");
    expect(pw().autocomplete).toBe("current-password");
  });

  it("sign up: the same form, with new-password on both password fields", async () => {
    signUp.mockResolvedValue("authed");
    render(<ManagerAuthFlow page="signup" step="household" />);
    expect(email().autocomplete).toBe("email");
    expect(pw().autocomplete).toBe("new-password");
    expect((screen.getByLabelText("Confirm password") as HTMLInputElement).autocomplete).toBe(
      "new-password",
    );
    fireEvent.change(email(), { target: { value: "ben@example.com" } });
    fireEvent.change(pw(), { target: { value: "secret1" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "secret1" } });
    expect(
      (screen.getByRole("button", { name: "Create household" }) as HTMLButtonElement).type,
    ).toBe("submit");
    fireEvent.submit(formOf(email())!);
    await waitFor(() => expect(signUp).toHaveBeenCalledTimes(1));
  });

  it("finish setting up: Enter in the name field saves once", async () => {
    const finishBootstrap = vi.fn().mockResolvedValue(undefined);
    h.session = { status: "needs_bootstrap", finishBootstrap, logOut: vi.fn() };
    render(<ManagerAuthFlow page="login" />);
    const name = screen.getByLabelText("Your name") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Ben Santos" } });
    const form = name.closest("form")!;
    expect(form).not.toBeNull();
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(finishBootstrap).toHaveBeenCalledTimes(1));
    expect(finishBootstrap).toHaveBeenCalledWith({
      fullName: "Ben Santos",
      householdName: undefined,
    });
  });
});

describe("between signing in and the app", () => {
  it("keeps the form on screen, locked, so it can slide away and cannot be sent twice", () => {
    const { rerender, container } = render(<ManagerAuthFlow page="login" />);
    fill("hal@example.com", "secret-1");
    h.session = { ...h.session, status: "authed" };
    rerender(<ManagerAuthFlow page="login" />);
    expect(container.querySelector('[data-public="auth"]')).toBeTruthy();
    expect(email().value).toBe("hal@example.com");
    expect(email().disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(
      true,
    );
    expect(h.navigate).toHaveBeenCalledWith({ to: "/manager/pass", replace: true });
  });

  it("keeps the setup form too, not the sign-in form", () => {
    h.session = { ...h.session, status: "needs_bootstrap", token: "t" };
    const { rerender } = render(<ManagerAuthFlow page="signup" />);
    const title = screen.getByRole("heading").textContent;
    h.session = { ...h.session, status: "authed" };
    rerender(<ManagerAuthFlow page="signup" />);
    expect(screen.getByRole("heading").textContent).toBe(title);
  });

  it("never shows a form to someone already signed in", () => {
    h.session = { ...h.session, status: "loading" };
    const { rerender, container } = render(<ManagerAuthFlow page="login" />);
    expect(container.querySelector("form")).toBeNull();
    h.session = { ...h.session, status: "authed" };
    rerender(<ManagerAuthFlow page="login" />);
    expect(container.querySelector("form")).toBeNull();
  });
});
