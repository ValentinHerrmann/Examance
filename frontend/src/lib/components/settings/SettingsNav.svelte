<script lang="ts">
  /** Topic navigation of the settings page: from `lg` a column of links with the open topic's cards below it, on smaller screens one select. Links, not tabs: each topic has its own address. */
  import { Select } from "#lib/components/ui";
  import { t } from "#lib/i18n";
  import { cardLabel, topicAnchor, type SettingsTopicId, type VisibleTopic } from "#lib/settings/sections";

  interface Props {
    topics: VisibleTopic[];
    open: SettingsTopicId;
    /** Topics other than the open one that hold something not saved. */
    unsaved: readonly SettingsTopicId[];
    /** The select's choice; links navigate by themselves. */
    onSelect: (id: SettingsTopicId) => void;
    /** A link to the address already open: the browser does nothing then. */
    onAgain: () => void;
  }

  let { topics, open, unsaved, onSelect, onAgain }: Props = $props();

  function clicked(event: MouseEvent, anchor: string) {
    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && location.hash === `#${anchor}`) onAgain();
  }

  const label = (id: SettingsTopicId) => $t(`settings.topics.${id}`);
  const row = "block rounded-md py-2 text-sm no-underline transition-colors hover:bg-surface-inset hover:text-content pointer-coarse:min-h-11";
</script>

<nav aria-label={$t("settings.pageTitle")} class="sticky top-6 hidden w-56 shrink-0 self-start lg:block">
  <ul class="m-0 flex list-none flex-col gap-1 p-0">
    {#each topics as topic (topic.id)}
      {@const current = topic.id === open}
      <li>
        <a
          href="#{topicAnchor(topic.id)}"
          aria-current={current ? "page" : undefined}
          onclick={(e) => clicked(e, topicAnchor(topic.id))}
          class="{row} px-3 {current ? 'bg-surface-inset font-semibold text-content' : 'text-muted'}"
        >
          {label(topic.id)}
          {#if unsaved.includes(topic.id)}<span class="block text-xs font-normal text-danger-fg">{$t("settings.unsaved")}</span>{/if}
        </a>
        {#if current && topic.cards.length > 1}
          <ul class="m-0 mt-1 flex list-none flex-col p-0">
            {#each topic.cards as card (card)}
              <li><a href="#{card}" onclick={(e) => clicked(e, card)} class="{row} pr-3 pl-6 text-muted">{$t(cardLabel(card))}</a></li>
            {/each}
          </ul>
        {/if}
      </li>
    {/each}
  </ul>
</nav>

<div class="sticky top-0 z-10 -mx-3 mb-3 bg-surface-base px-3 py-2 lg:absolute lg:m-0 lg:p-0">
  <div class="flex items-center gap-3 lg:hidden">
    <label for="settings-topic" class="shrink-0 text-sm font-semibold text-content">{$t("settings.topic")}</label>
    <Select id="settings-topic" class="min-w-0 flex-1" value={open} onchange={(e) => onSelect(e.currentTarget.value as SettingsTopicId)}>
      {#each topics as topic (topic.id)}
        <option value={topic.id}>{label(topic.id)}{unsaved.includes(topic.id) ? ` (${$t("settings.unsaved")})` : ""}</option>
      {/each}
    </Select>
  </div>
  <!-- Announced everywhere; seen on small screens, where the select shows only the open topic. -->
  <p role="status" class="m-0 text-sm text-danger-fg lg:sr-only {unsaved.length ? 'mt-1' : ''}">
    {unsaved.length ? $t("settings.unsavedIn", { topics: unsaved.map(label).join(", ") }) : ""}
  </p>
</div>
