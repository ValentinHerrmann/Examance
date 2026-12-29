<script lang="ts">
  import { errorText } from '#lib/utils/errorText';
  // Stats chart in a card with SVG/PDF/PNG download; exports render an off-screen copy (renderChart.ts) at a fixed size.
  import type { Snippet } from 'svelte';
  import { t, translate } from '#lib/i18n';
  import { faDownload } from '@fortawesome/free-solid-svg-icons';
  import InfoTip from '#lib/components/help/InfoTip.svelte';
  import { Card, Menu, MenuItem } from '#lib/components/ui';
  import ColumnChart from './ColumnChart.svelte';
  import type { ChartCurve, ChartLayer, ChartMarker, ChartSpan } from './chartColumns';
  import { svgToPdf, svgToPng } from './chartExport';
  import { lowMemoryDevice } from '#lib/hardware/detect';
  import { downloadBlob } from '#lib/utils/download';
  import { slug } from '#lib/export/zip';
  import { examFileName, type ExamFileFields } from '#lib/export/fileName';
  import { renderChartSvg } from './renderChart';

  
  interface Props {
    title: string;
    subtitle?: string;
    /** How to read the chart, behind an info icon next to the title. */
    hint?: string;
    layers: ChartLayer[];
    domain: number;
    axisLabel?: string;
    plotHeight?: number;
    markers?: ChartMarker[];
    spans?: ChartSpan[];
    curve?: ChartCurve | null;
    /** Exam title, for the document title (and the file name without `exam`). */
    examTitle?: string;
    /** The exam, for the file name (issue #337). */
    exam?: ExamFileFields | null;
    /** File name part after the exam title, e.g. `notenverteilung`. */
    fileName: string;
    class?: string;
    children?: Snippet;
    /** `h2` where the card is a section of the page. */
    headingLevel?: 'h2' | 'h3';
  }

  let {
    title,
    subtitle = '',
    hint = '',
    layers,
    domain,
    axisLabel = '',
    plotHeight = 200,
    markers = [],
    spans = [],
    curve = null,
    examTitle = '',
    exam = null,
    fileName,
    class: className = '',
    children,
    headingLevel = 'h3'
  }: Props = $props();

  type ExportFormat = 'svg' | 'pdf' | 'png';
  const EXPORT_FORMATS: ExportFormat[] = ['svg', 'pdf', 'png'];

  let exporting: ExportFormat | null = $state(null);
  let exportError = $state('');
  // Low-memory devices export PNG at 4K (`defaultPngFit`); the tooltip says so.
  const pngTitleKey = lowMemoryDevice() ? 'stats.download.png4k' : 'stats.download.png';
  const titleKey = (format: ExportFormat) => (format === 'png' ? pngTitleKey : (`stats.download.${format}` as const));

  async function download(format: ExportFormat) {
    if (exporting) return;
    exporting = format;
    exportError = '';
    try {
      const docTitle = [title.replace(/^\P{L}+/u, ''), examTitle].filter(Boolean).join(', ');
      const markup = renderChartSvg({ domain, layers, markers, spans, curve, axisLabel, ariaLabel: title }, docTitle);
      const blob =
        format === 'svg'
          ? new Blob([markup], { type: 'image/svg+xml;charset=utf-8' })
          : format === 'pdf'
            ? await svgToPdf(markup, docTitle)
            : await svgToPng(markup);
      downloadBlob(blob, exam ? examFileName(exam, [fileName], format) : `${slug(examTitle, 'exam')}_${fileName}.${format}`);
    } catch (err) {
      exportError = translate('stats.download.failed', { message: errorText(err) });
    } finally {
      exporting = null;
    }
  }
</script>

<Card class={className}>
  <div class="mb-3 flex items-start justify-between gap-2">
    <div class="min-w-0 flex-1">
      <svelte:element this={headingLevel} class="m-0 flex items-center gap-1 text-lg font-semibold text-content">{title}{#if hint}<InfoTip text={hint} />{/if}</svelte:element>
      {#if subtitle}
        <p class="mt-1 text-xs text-muted">{subtitle}</p>
      {/if}
    </div>
    <Menu label={$t('stats.download.group')} icon={faDownload} busy={exporting !== null} showLabel={false} triggerClass="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-md border-0 bg-transparent px-2.5 text-sm text-muted hover:bg-surface-inset hover:text-content pointer-coarse:min-h-11 pointer-coarse:min-w-11">
      {#each EXPORT_FORMATS as format}
        <MenuItem icon={faDownload} disabled={exporting !== null} onSelect={() => void download(format)}>{$t(titleKey(format))}</MenuItem>
      {/each}
    </Menu>
  </div>
  {#if exportError}
    <p class="mb-2 text-sm text-danger-fg" role="alert">{exportError}</p>
  {/if}
  <ColumnChart {domain} {plotHeight} {layers} {markers} {spans} {curve} {axisLabel} ariaLabel={title} />
  {@render children?.()}
</Card>
