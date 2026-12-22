/** The generated OpenAPI types (`schema.d.ts`, regenerate with `npm run api:types`): import API shapes from here instead of writing `any`. */
import type { components } from '#lib/api/schema';

export type ApiSchemas = components['schemas'];
export type ExamApi = ApiSchemas['ExamResponse'];
export type ExamSummaryApi = ApiSchemas['ExamSummaryResponse'];
export type ExamVersionApi = ApiSchemas['ExamVersionResponse'];
export type ExamMcGroupApi = ApiSchemas['ExamMcGroupResponse'];
export type ExerciseApi = ApiSchemas['ExerciseResponse'];
/** The API's nulls typed away, for mappers whose record types have no null; nulls still pass through at runtime. */
export type NoNull<T> = { [K in keyof T]: Exclude<T[K], null> };
