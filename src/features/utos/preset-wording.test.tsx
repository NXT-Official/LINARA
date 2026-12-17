// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";
import { translate } from "@/lib/i18n/instance";
import { LocaleProvider } from "@/lib/i18n/locale-context";

import { QuickUtosLauncher } from "./components/quick-utos-launcher";
import { QUICK_UTOS_PRESETS } from "./utos.constants";
import { presetLabel } from "./utos.presets";

const rosa = { id: "h1", name: "Rosa Santos", short: "Rosa", initials: "RS" } as Helper;
afterEach(cleanup);

describe("quick request wording in Filipino", () => {
  it("draws every chip in Filipino, and still sends the text helpers' phones already get", async () => {
    const onSend = vi.fn();
    render(
      <LocaleProvider initial="fil">
        <QuickUtosLauncher
          onSend={onSend}
          helperName="Rosa"
          activeHelpers={[rosa]}
          selectedHelperId="h1"
          onSelectHelper={vi.fn()}
        />
      </LocaleProvider>,
    );
    for (const p of QUICK_UTOS_PRESETS) {
      expect(screen.queryByRole("button", { name: p })).toBeNull();
    }
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dagdag na kanin" }));
    });
    expect(onSend).toHaveBeenCalledWith("More rice");
  });

  it("leaves typed text alone, even words that are also object property names", () => {
    const t = (k: Parameters<typeof translate>[1]) => translate("fil", k);
    for (const typed of ["more rice", "More rice ", "constructor", "__proto__", "", "水"]) {
      expect(presetLabel(typed, t)).toBe(typed);
    }
  });
});
