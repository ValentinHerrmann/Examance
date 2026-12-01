<script lang="ts" module>
  /** One step of the recommended grading order (issue #236); `status` is a short count, absent when unknown. */
  export interface WorkflowStep {
    key: string;
    label: string;
    status?: string;
    done?: boolean;
    href?: string;
  }
</script>

<script lang="ts">
  // The recommended grading order as one compact row of linked steps (issue #236): MC check, AI suggestions and manual grading by exercise, full review, publishing, objections.
  import { t } from "#lib/i18n";
  import { faCheck } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";

  interface Props {
    steps: WorkflowStep[];
    class?: string;
  }

  let { steps, class: className = "" }: Props = $props();
</script>

<nav class="min-w-0 {className}" aria-label={$t("grading.start.workflowLabel")}>
  <ol class="m-0 flex list-none flex-wrap gap-2 p-0">
    {#each steps as step, i (step.key)}
      <li class="min-w-0">
        <svelte:element
          this={step.href ? "a" : "span"}
          href={step.href}
          class="flex min-h-11 items-center gap-2 rounded-md border border-line bg-surface-raised px-2.5 py-1 text-sm text-content no-underline {step.href ? 'hover:border-primary' : ''}"
        >
          <span class="flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold {step.done ? 'bg-success/20 text-success-fg' : 'bg-surface-inset text-muted'}">
            {#if step.done}<Icon icon={faCheck} />{:else}{i + 1}{/if}
          </span>
          <span class="font-medium">{step.label}</span>
          {#if step.status}<span class="text-xs text-muted">{step.status}</span>{/if}
        </svelte:element>
      </li>
    {/each}
  </ol>
</nav>
