import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import PresetImportExport from "@/components/marketplace/PresetImportExport";
import messages from "@/messages/en.json";
import es from "@/messages/es.json";
import ar from "@/messages/ar.json";
import ptBR from "@/messages/pt-BR.json";
import {
  buildPresetArtifact,
  DEFAULT_FILTERS,
  MAX_PRESET_IMPORT_BYTES,
  useInvoiceStore,
} from "@/store/invoiceStore";

const artifact = buildPresetArtifact([
  {
    id: "p1",
    name: "High yield",
    filters: DEFAULT_FILTERS,
    sort: { sortBy: "apr", sortDir: "desc" },
    createdAt: "2026-01-01T00:00:00.000Z",
  },
]);

/** A file whose reported size and read are both under the test's control. */
function fakeFile(size: number, text: () => Promise<string>) {
  const file = new File(["x"], "presets.json", { type: "application/json" });
  Object.defineProperty(file, "size", { value: size });
  const read = vi.fn(text);
  file.text = read;
  file.arrayBuffer = vi.fn();
  file.stream = vi.fn();
  return { file, read };
}

function choose(file: File) {
  fireEvent.change(screen.getByTestId("preset-import-file"), { target: { files: [file] } });
}

const alertText = async () => (await screen.findByRole("alert")).textContent;
const saved = () => useInvoiceStore.getState().savedPresets;

describe("PresetImportExport import", () => {
  beforeEach(() => {
    useInvoiceStore.setState({ savedPresets: [] });
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PresetImportExport />
      </NextIntlClientProvider>,
    );
  });

  it("imports a valid file", async () => {
    const { file, read } = fakeFile(artifact.length, async () => artifact);
    choose(file);
    expect((await screen.findByRole("status")).textContent).toBe("Imported 1 preset(s).");
    expect(read).toHaveBeenCalledTimes(1);
    expect(saved().map((p) => p.name)).toEqual(["High yield"]);
  });

  it("rejects an oversize file without reading it", async () => {
    const { file, read } = fakeFile(MAX_PRESET_IMPORT_BYTES + 1, async () => artifact);
    choose(file);
    expect(await alertText()).toBe(
      "The import is larger than 64 KiB. Choose a smaller file or paste less text.",
    );
    expect(read).not.toHaveBeenCalled();
    expect(file.arrayBuffer).not.toHaveBeenCalled();
    expect(file.stream).not.toHaveBeenCalled();
    expect(saved()).toEqual([]);
  });

  it("reads a file exactly at the cap", async () => {
    const { file, read } = fakeFile(MAX_PRESET_IMPORT_BYTES, async () =>
      artifact.padEnd(MAX_PRESET_IMPORT_BYTES),
    );
    choose(file);
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("rejects an empty file", async () => {
    const { file, read } = fakeFile(0, async () => "");
    choose(file);
    expect(await alertText()).toBe(messages.marketplace.presetImport.empty);
    expect(read).not.toHaveBeenCalled();
  });

  it("keeps the validation error for a file that is not JSON", async () => {
    choose(fakeFile(5, async () => "hello").file);
    expect(await alertText()).toBe("Invalid JSON — export presets again and retry.");
  });

  it("reports a file that cannot be read", async () => {
    choose(
      fakeFile(5, async () => {
        throw new DOMException("gone", "NotReadableError");
      }).file,
    );
    expect(await alertText()).toBe(messages.marketplace.presetImport.unreadable);
  });

  it("applies the same cap to pasted text", async () => {
    fireEvent.click(screen.getByTestId("preset-import-toggle"));
    fireEvent.change(screen.getByTestId("preset-import-paste"), {
      target: { value: "€".repeat(MAX_PRESET_IMPORT_BYTES / 2) },
    });
    fireEvent.click(screen.getByTestId("preset-import-apply"));
    expect(await alertText()).toContain("larger than 64 KiB");
  });
});

describe("PresetImportExport accessibility (#1396)", () => {
  beforeEach(() => {
    useInvoiceStore.setState({ savedPresets: [] });
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PresetImportExport />
      </NextIntlClientProvider>,
    );
  });

  it("exposes aria-expanded and aria-controls on the import toggle", () => {
    const toggle = screen.getByRole("button", { name: "Import presets" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls");

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const panel = screen.getByRole("region", {
      name: messages.marketplace.presetImport.panelLabel,
    });
    expect(toggle).toHaveAttribute("aria-controls", panel.id);

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("labels the paste field and moves focus to it when the panel opens", () => {
    const toggle = screen.getByTestId("preset-import-toggle");
    expect(
      screen.queryByLabelText(messages.marketplace.presetImport.pasteLabel),
    ).not.toBeInTheDocument();

    fireEvent.click(toggle);

    const textarea = screen.getByLabelText(
      messages.marketplace.presetImport.pasteLabel,
    );
    expect(textarea).toHaveFocus();
    expect(textarea.tagName).toBe("TEXTAREA");
    expect(textarea).toHaveAttribute("id");
  });

  it("closes the panel on Escape and returns focus to the toggle", () => {
    const toggle = screen.getByTestId("preset-import-toggle");
    fireEvent.click(toggle);
    const textarea = screen.getByLabelText(
      messages.marketplace.presetImport.pasteLabel,
    );

    fireEvent.keyDown(textarea, { key: "Escape" });

    expect(screen.queryByTestId("preset-import-panel")).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveFocus();
  });

  it("announces empty paste import errors with role alert", async () => {
    fireEvent.click(screen.getByTestId("preset-import-toggle"));
    fireEvent.click(screen.getByTestId("preset-import-apply"));

    expect(await alertText()).toBe(messages.marketplace.presetImport.empty);
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("uses the localized paste label in every locale", () => {
    cleanup();
    const locales = [
      { locale: "es" as const, messages: es },
      { locale: "ar" as const, messages: ar },
      { locale: "pt-BR" as const, messages: ptBR },
    ];

    for (const { locale, messages: localeMessages } of locales) {
      const { unmount } = render(
        <NextIntlClientProvider locale={locale} messages={localeMessages}>
          <PresetImportExport />
        </NextIntlClientProvider>,
      );

      fireEvent.click(screen.getByTestId("preset-import-toggle"));
      expect(
        screen.getByLabelText(localeMessages.marketplace.presetImport.pasteLabel),
      ).toBeInTheDocument();
      unmount();
    }
  });
});
