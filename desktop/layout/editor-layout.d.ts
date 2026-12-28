import type { Invoke } from '../documents';

export interface IdentityIndex {
  elements: { sentence?: number; id: string; uuid: string }[];
  sentences: { uuid: string }[];
}
export class EditorLayout {
  identity?: IdentityIndex;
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

export interface ReviewedEdit {
  objects: unknown[];
  order: ({ uuid: string; edges: (string | null)[] } | null)[];
}

export function importEsdm(
  text: string,
  view: 'shared' | 'occurrences',
  previous?: {
    identity?: IdentityIndex;
    source: unknown;
    objects: unknown[];
    order?: ReviewedEdit['order'];
    pins: Set<string>;
  },
): Promise<{
  pins: Set<string>;
  identity: IdentityIndex;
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

export function proposeChanges(
  origin: ImportedStory,
  identity: IdentityIndex,
  current: unknown,
  pins: Set<string>,
  changes: unknown,
): Promise<
  ReviewedEdit & {
    preview: { contents: string; identity: IdentityIndex };
    moved: string[];
    text: string;
    source: unknown;
    sentences: number;
  }
>;

export function draftStory(params: Record<string, unknown>): Promise<string>;
