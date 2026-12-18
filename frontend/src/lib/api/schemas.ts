/** The generated OpenAPI types (`schema.d.ts`, regenerate with `npm run api:types`): import API shapes from here instead of writing `any`. */
import type { components } from '#lib/api/schema';

export type ApiSchemas = components['schemas'];
export type ExamApi = ApiSchemas['ExamResponse'];
export type ExamSummaryApi = ApiSchemas['ExamSummaryResponse'];
export type ExamVersionApi = ApiSchemas['ExamVersionResponse'];
export type ExamMcGroupApi = ApiSchemas['ExamMcGroupResponse'];
export type ExerciseApi = ApiSchemas['ExerciseResponse'];
