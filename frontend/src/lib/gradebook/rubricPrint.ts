/** Downloads printed criterion sheets (issue #387) with the labels in the UI language; the drawing lives in the pure `rubricPdf.ts`. */
import { translate, type TranslationKey } from '#lib/i18n';
import { slug } from '#lib/export/zip';
import { downloadBlob } from '#lib/utils/download';
import { renderRubricPdf, type RubricPdfLabels, type RubricPdfSheet } from './rubricPdf';

function labels(): RubricPdfLabels {
  const l = (key: string) => translate(`rubrics.pdf.${key}` as TranslationKey);
  return {
    criterion: l('criterion'),
    description: l('description'),
    factor: l('factor'),
    weight: l('weight'),
    points: l('points'),
    grade: l('grade'),
    total: l('total'),
    finalGrade: l('finalGrade'),
    student: l('student'),
    comment: l('comment'),
    level: (level) => translate('rubrics.pdf.level', { level }),
  };
}

/** Renders *sheets* into one PDF and saves it as `<name>.pdf`. */
export async function downloadRubricPdf(sheets: readonly RubricPdfSheet[], name: string): Promise<void> {
  const bytes = await renderRubricPdf(sheets, labels());
  downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${slug(name, 'criterion_sheet')}.pdf`);
}
