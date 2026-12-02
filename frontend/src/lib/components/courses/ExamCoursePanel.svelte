<script lang="ts">
  /** The linked course on an exam's Students page (issue #374), in place of the class-list import: the course, the sync with preview, and that changes here stay with this exam. */
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { faArrowsRotate } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Panel } from "#lib/components/ui";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { sessionStore } from "#lib/stores/session";
  import { courseHref } from "#lib/utils/links";

  interface Props {
    courseId: string;
    /** The exam already has students: sync instead of take over. */
    hasStudents: boolean;
    disabled?: boolean;
    onSync: () => void;
  }

  let { courseId, hasStudents, disabled = false, onSync }: Props = $props();

  let title = $state("");

  onMount(async () => {
    try {
      title = (await courseRepository.getAll(get(sessionStore).sessionKey)).find((c) => c.id === courseId)?.title ?? "";
    } catch {
      title = "";
    }
  });
</script>

<Panel title={$t("courses.examPanel.title")}>
  <div class="flex min-w-0 flex-col gap-3 text-sm">
    <a href={courseHref(courseId)} class="self-start font-semibold text-accent">{title || $t("courses.picker.open")}</a>
    <p class="m-0 text-muted">{$t("courses.examPanel.body")}</p>
    <Button class="self-start" variant="outlined" icon={faArrowsRotate} {disabled} onClick={onSync}>{hasStudents ? $t("courses.sync.button") : $t("courses.sync.takeOver")}</Button>
  </div>
</Panel>
