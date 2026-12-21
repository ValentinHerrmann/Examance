<script lang="ts">
  import { TabPanel, Tabs } from "#lib/components/ui";

  let value = $state("one");
</script>

<Tabs items={[{ id: "one", label: "One" }, { id: "two", label: "Two" }]} {value} label="Sources" panelId="panel" onChange={(id) => (value = id)} />
<TabPanel id="panel" {value}><p>Content of {value}</p></TabPanel>
