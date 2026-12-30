export type FieldErrors = Record<string, string[]>;

export interface ActionState {
  ok: boolean;
  error: string | null;
  message?: string;
  fieldErrors?: FieldErrors;
}
