import type { Invoke } from '../documents';

export class EditorLayout {
  readonly pins: Set<string>;
  mark(modeler: unknown, pins: Set<string>): void;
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
  previous?: { source: unknown; objects: unknown[]; pins: Set<string> },
): Promise<{
  pins: Set<string>;
  source: unknown;
  sentences: { number: number; line: number }[];
  trace: Map<string, { path: string; line: number }[]>;
  contents: string;
}>;

export interface ImportedStory {
  source: unknown;
  filename: string;
  text: string;
  view: 'shared' | 'occurrences';
  baseline: unknown;
  sentences: { number: number; line: number }[];
  trace: Map<string, { path: string; line: number }[]>;
}
export function exportEsdm(
  origin: ImportedStory,
  current: unknown,
): Promise<string>;
