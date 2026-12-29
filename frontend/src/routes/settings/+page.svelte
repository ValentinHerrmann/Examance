<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import ModulesCard from "#lib/components/modules/ModulesCard.svelte";
  import SettingsNav from "#lib/components/settings/SettingsNav.svelte";
  import SettingsTopic from "#lib/components/settings/SettingsTopic.svelte";
  import CoursesTopic from "#lib/components/settings/topics/CoursesTopic.svelte";
  import DataTopic from "#lib/components/settings/topics/DataTopic.svelte";
  import DisplayTopic from "#lib/components/settings/topics/DisplayTopic.svelte";
  import GradingTopic from "#lib/components/settings/topics/GradingTopic.svelte";
  import PrintingTopic from "#lib/components/settings/topics/PrintingTopic.svelte";
  import SignInTopic from "#lib/components/settings/topics/SignInTopic.svelte";
  import StorageTopic from "#lib/components/settings/topics/StorageTopic.svelte";
  import { PageHeader, PageShell } from "#lib/components/ui";
  import { refreshCapabilities } from "#lib/db/workspace";
  import { t } from "#lib/i18n";
  import { moduleOn, moduleStates } from "#lib/modules/modules";
  import { fetchDonationAvailable } from "#lib/services/trainingDonation";
  import { resolveSettingsAnchor, SETTINGS_TOPICS, topicAnchor, visibleTopics, type SettingsTopicId } from "#lib/settings/sections";
  import { TopicPanel } from "#lib/settings/topicPanel.svelte";
  import { capabilitiesStore, featuresStore } from "#lib/stores/capabilities";
  import { awaitSessionReady, isUnlocked, sessionStore } from "#lib/stores/session";
  import { trainingDonationStore } from "#lib/stores/trainingDonation";
  import { scrollToAnchor } from "#lib/utils/scrollToAnchor";

  let serverTakesDonations = $state(false);
  let donationAvailable = $derived(serverTakesDonations && $featuresStore.training_donation === true);
  // Admins hold no exams or results (issue #58): only display, sign-in and the account's own data apply.
  let isAdmin = $derived($sessionStore.role === "admin");

  let topics = $derived(
    visibleTopics({
      admin: isAdmin,
      accountLoaded: !!$capabilitiesStore,
      moduleOn: $moduleOn,
      modulesListed: $moduleStates.length > 0,
      sharing: $featuresStore.exercise_sharing === true,
      donation: donationAvailable || $trainingDonationStore.enabled,
    }),
  );
  // The address decides the topic, so Back, a reload and links from anywhere open the right one.
  let target = $derived(resolveSettingsAnchor(page.url.hash.slice(1), topics, isAdmin));

  const panels = Object.fromEntries(SETTINGS_TOPICS.map((id) => [id, new TopicPanel()])) as Record<SettingsTopicId, TopicPanel>;
  const sections: Partial<Record<SettingsTopicId, SettingsTopic>> = $state({});
  let unsaved = $derived(topics.map((topic) => topic.id).filter((id) => id !== target.topic && panels[id].unsaved));

  onMount(async () => {
    void fetchDonationAvailable().then((ok) => (serverTakesDonations = ok));
    await awaitSessionReady();
    // The options follow the account's switches, which an admin may have just changed.
    void refreshCapabilities();
    // Keys come from the account sign-in and are never persisted: send the user to /unlock.
    if (!$isUnlocked) await goto("/unlock");
  });

  /** A card link lands on its card, a topic at the top; the next Tab continues in the content. */
  function arrive(moveFocus = true) {
    // An open dialog keeps the focus (Back while one is open).
    const focus = moveFocus && !document.querySelector('[aria-modal="true"]');
    const card = target.card && document.getElementById(target.card);
    if (!card) {
      scrollToAnchor(null);
      if (focus) sections[target.topic]?.focus();
      return;
    }
    scrollToAnchor(card.id);
    if (!focus) return;
    card.tabIndex = -1;
    card.classList.add("focus-landing");
    card.focus({ preventScroll: true });
  }

  let arrivedAt: typeof page.url | null = null;
  let cardMissing = false;
  let keepFocus = false;

  // The select keeps the focus, so arrow keys can go on through the topics.
  function selectTopic(id: SettingsTopicId) {
    keepFocus = true;
    void goto(`#${topicAnchor(id)}`, { reset: false });
  }

  // Runs after the DOM update: a hidden card has no position. A card whose data arrives later (donation) is reached then.
  $effect(() => {
    const url = page.url;
    const ready = $isUnlocked;
    const { card } = target;
    untrack(() => {
      if (!ready) return;
      const missing = !!card && !document.getElementById(card);
      if (arrivedAt === url && !(cardMissing && !missing)) return;
      const plainOpen = !arrivedAt && !url.hash;
      arrivedAt = url;
      cardMissing = missing;
      if (!plainOpen) arrive(!keepFocus);
      keepFocus = false;
    });
  });
</script>

{#if $isUnlocked}
  <PageShell width="wide">
    <PageHeader context={$t("settings.pageTitle")} title={$t(`settings.topics.${target.topic}`)} helpTopic="settings" />

    <div class="lg:flex lg:items-start lg:gap-4 xl:gap-8">
      <SettingsNav {topics} open={target.topic} {unsaved} onSelect={selectTopic} onAgain={() => arrive()} />

      <div class="min-w-0 flex-1">
        {#each topics as { id, cards } (id)}
          <SettingsTopic bind:this={sections[id]} panel={panels[id]} label={$t(`settings.topics.${id}`)} open={id === target.topic} onReleased={() => sections[target.topic]?.focus()}>
            {#if id === "features"}<ModulesCard />
            {:else if id === "grading"}<GradingTopic {cards} {donationAvailable} />
            {:else if id === "printing"}<PrintingTopic {cards} />
            {:else if id === "storage"}<StorageTopic />
            {:else if id === "courses"}<CoursesTopic {cards} />
            {:else if id === "display"}<DisplayTopic {cards} />
            {:else if id === "signIn"}<SignInTopic {cards} />
            {:else}<DataTopic {cards} admin={isAdmin} />{/if}
          </SettingsTopic>
        {/each}
      </div>
    </div>
  </PageShell>
{/if}
