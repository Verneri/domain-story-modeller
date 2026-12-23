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
