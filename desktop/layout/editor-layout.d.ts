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
