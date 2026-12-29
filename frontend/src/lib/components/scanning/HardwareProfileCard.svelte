<script lang="ts">
  import type { HardwareProfile } from "#lib/hardware/detect";
  import { t } from "#lib/i18n";
  import { Badge } from "#lib/components/ui";
  import InfoTip from "#lib/components/help/InfoTip.svelte";

  interface Props {
    hwProfile: HardwareProfile;
    inConstrainedMode?: boolean;
  }

  let { hwProfile, inConstrainedMode = false }: Props = $props();

  let ram = $derived(hwProfile.estimatedRAMGB === null ? $t("scanning.hardwareCard.ramUnknown") : `${hwProfile.estimatedRAMGB} GB`);
  let details = $derived(
    [
      `${$t("scanning.hardwareCard.cpuCores")} ${hwProfile.logicalCores}`,
      `${$t("scanning.hardwareCard.ramEstimate")} ${ram}`,
      `${$t("scanning.hardwareCard.wasmSimd")} ${$t(hwProfile.simdSupported ? "scanning.hardwareCard.supported" : "scanning.hardwareCard.notSupported")}`,
    ].join(" · "),
  );
</script>

<!-- It only explains the speed: visible while the device slows the processing down, otherwise behind the info icon. -->
{#if inConstrainedMode}
  <Badge size="xs" severity="warning">{$t("scanning.hardwareCard.modeConstrained")}</Badge>
  <span class="text-xs">{details}</span>
{:else}
  <InfoTip text={`${details} · ${$t("scanning.hardwareCard.modeParallel")}`} label={$t("scanning.hardwareCard.title")} />
{/if}
