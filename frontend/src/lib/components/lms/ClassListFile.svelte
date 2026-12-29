<script lang="ts">
  /** Picks a class list: a Mebis (Moodle) CSV export or a plain list with one student per line, from a file or, with `paste`, typed or pasted (issue #209). Read in the browser only. */
  import { faFileCsv } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Field, Textarea } from "#lib/components/ui";
  import { decodeText } from "#lib/utils/decodeText";
  import { contactsFromLines, contactsFromMebisCsv, type Contact } from "#lib/lms/contacts";

  interface Props {
    disabled?: boolean;
    /** `file` (default): pick a CSV or list file; `paste`: a text box for a typed or pasted list instead. */
    mode?: "file" | "paste";
    onContacts?: (contacts: Contact[], source: string) => void;
    /** Instead of contacts: the list's raw text, for readers of other lists (grades, issue #375). */
    onText?: (text: string, source: string) => void;
    /** Overrides of the class-list wording for such readers. */
    /** The typed or pasted text; bind it to keep it while this is unmounted (another source tab). */
    text?: string;
    /** `outlined` once another button leads the dialog. */
    variant?: "solid" | "outlined";
    texts?: { fileHint?: string; pasteLabel?: string; pasteHint?: string; placeholder?: string };
  }

  let { disabled = false, mode = "file", onContacts, onText, text: pasted = $bindable(""), variant = "solid", texts = {} }: Props = $props();

  let fileInput: HTMLInputElement | undefined = $state();
  let error = $state("");

  async function picked(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    error = "";
    try {
      const text = decodeText(await file.arrayBuffer());
      if (onText) {
        if (text.trim()) onText(text, file.name);
        else error = $t("lms.file.empty");
        return;
      }
      const contacts = contactsFromMebisCsv(text) ?? contactsFromLines(text);
      if (!contacts.length) error = $t("lms.file.empty");
      else onContacts?.(contacts, file.name);
    } catch {
      error = $t("lms.file.unreadable");
    }
  }

  function applyPasted() {
    if (onText) {
      onText(pasted, $t("lms.paste.source"));
      return;
    }
    const contacts = contactsFromMebisCsv(pasted) ?? contactsFromLines(pasted);
    error = contacts.length ? "" : $t("lms.paste.empty");
    if (contacts.length) onContacts?.(contacts, $t("lms.paste.source"));
  }
</script>

<div class="flex flex-col gap-1">
  <input bind:this={fileInput} type="file" accept=".csv,.txt,text/csv,text/plain" class="hidden" onchange={picked} />
  {#if mode === "file"}
    <p class="m-0 text-sm text-muted">{texts.fileHint ?? $t("lms.file.hint")}</p>
    <div class="mt-1">
      <Button size="sm" {variant} icon={faFileCsv} {disabled} onClick={() => fileInput?.click()}>{$t("lms.file.pick")}</Button>
    </div>
  {:else}
    <div class="flex flex-col gap-2">
      <Field label={texts.pasteLabel ?? $t("lms.paste.label")} hint={texts.pasteHint ?? $t("lms.paste.hint")}>
        {#snippet children({ id })}
          <Textarea {id} rows={5} bind:value={pasted} placeholder={texts.placeholder ?? $t("lms.paste.placeholder")} {disabled} />
        {/snippet}
      </Field>
      <div>
        <Button size="sm" {variant} disabled={disabled || !pasted.trim()} onClick={applyPasted}>{$t("lms.paste.apply")}</Button>
      </div>
    </div>
  {/if}
  {#if error}<p class="m-0 text-sm text-danger-fg" role="alert">{error}</p>{/if}
</div>
