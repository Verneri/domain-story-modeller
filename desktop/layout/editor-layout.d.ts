import type { Invoke } from '../documents';

export class EditorLayout {
  run(
    action: 'pin' | 'unpin' | 'arrange' | 'saveLayout' | 'loadLayout',
    modeler: unknown,
    objects: unknown[],
    invoke: Invoke,
    filename: string,
    unchanged: () => boolean,
  ): Promise<string>;
}

export function importEsdm(
  text: string,
  view: 'shared' | 'occurrences',
): Promise<{
  source: unknown;
  trace: Map<string, { path: string; line: number }[]>;
  contents: string;
}>;

export interface ImportedStory {
  filename: string;
  text: string;
  view: 'shared' | 'occurrences';
  baseline: unknown;
  trace: Map<string, { path: string; line: number }[]>;
}
export function exportEsdm(
  origin: ImportedStory,
  current: unknown,
): Promise<string>;
