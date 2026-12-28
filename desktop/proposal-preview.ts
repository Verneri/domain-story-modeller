import type { IdentityIndex } from './layout/editor-layout.js';

interface Point {
  x: number;
  y: number;
}
interface Element extends Point {
  id: string;
  type: string;
  name: string;
  source?: string;
  target?: string;
  number?: number;
  waypoints?: Point[];
}
interface Diagram {
  objects: Element[];
  identity: IdentityIndex;
}
export interface Preview {
  proposed: { contents: string; identity: IdentityIndex };
  current?: { objects: unknown[]; identity: IdentityIndex };
  moved?: string[];
}

function svg(
  tag: string,
  attrs: Record<string, string | number> = {},
  text?: string,
) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs))
    node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

// Use the validated candidate geometry without opening a second modeler or
// touching the live command stack. Egon IDs can change between projections.
export function previewDiagram(host: HTMLElement, preview: Preview) {
  const { proposed, current } = preview;
  const views: Diagram[] = [
    {
      objects: JSON.parse(proposed.contents).domainStory.businessObjects,
      identity: proposed.identity,
    },
  ];
  if (current) views.push(current as Diagram);
  const moved = new Set(preview.moved);
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  function include({ x, y }: Point) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  const maps = views.map(({ objects, identity }) => {
    const ids = new Map(identity.elements.map((item) => [item.id, item]));
    const signatures = new Map<string, string>();
    const items = objects.flatMap((o) => {
      const item = ids.get(o.id);
      if (!item) return [];
      const row = item.sentence;
      const position =
        row !== undefined && moved.has(identity.sentences[row].uuid)
          ? row + 1
          : undefined;
      const endpoints = [
        ids.get(o.source ?? '')?.uuid,
        ids.get(o.target ?? '')?.uuid,
      ];
      signatures.set(
        item.uuid,
        JSON.stringify([o.name, o.number, ...endpoints, position]),
      );
      if (o.source) o.waypoints?.forEach(include);
      else include(o);
      return [{ o, id: item.uuid, position }];
    });
    return { items, signatures };
  });
  if (!Number.isFinite(left)) return;
  host.innerHTML = `
    <nav aria-label="Diagram preview">
      <button type="button" value="current">Current</button>
      <button type="button" value="proposed">Proposed</button>
      <span></span>
      <button type="button" value="zoom" aria-pressed="false">Actual size</button>
    </nav>
    <div tabindex="0" class="viewport"></div>`;
  const viewport = host.querySelector<HTMLElement>('.viewport')!;
  const buttons = host.querySelectorAll('button');
  buttons[0].hidden = !current;
  const width = right - left + 300,
    height = bottom - top + 240;
  const canvas = svg('svg', {
    viewBox: [left - 110, top - 80, width, height].join(' '),
    role: 'img',
  });
  viewport.append(canvas);
  function draw(index: number) {
    const color = index ? '#ad392c' : '#006c54';
    const caption = index ? 'Current' : 'Proposed';
    const note = host.querySelector('span')!;
    note.textContent = current
      ? index
        ? 'Removed or changed'
        : 'Added or changed'
      : 'New story';
    note.style.color = color;
    buttons[0].setAttribute('aria-pressed', String(index === 1));
    buttons[1].setAttribute('aria-pressed', String(index === 0));
    canvas.setAttribute('aria-label', caption + ' diagram');
    const defs = svg('defs');
    const lines = svg('g'),
      labels = svg('g'),
      nodes = svg('g');
    canvas.replaceChildren(defs, lines, labels, nodes);
    for (const ink of [color, '#53717d']) {
      const marker = svg('marker', {
        id: 'dsm-tip-' + ink.slice(1),
        markerWidth: 6,
        markerHeight: 6,
        refX: 6,
        refY: 3,
        orient: 'auto',
      });
      marker.append(svg('path', { d: 'M0 0 L6 3 L0 6 Z', fill: ink }));
      defs.append(marker);
    }
    function label(
      group: SVGElement,
      x: number,
      y: number,
      text: string,
      ink: string,
    ) {
      const short = text.length > 25 ? text.slice(0, 24) + '…' : text;
      const el = svg(
        'text',
        {
          x,
          y,
          fill: ink,
          'text-anchor': 'middle',
          'font-size': 16,
          'font-weight': 600,
          stroke: 'white',
          'stroke-width': 5,
          'paint-order': 'stroke',
        },
        short,
      );
      el.append(svg('title', {}, text));
      group.append(el);
    }
    const { items, signatures } = maps[index];
    const other = maps[1 - index]?.signatures;
    for (const { o, id, position } of items) {
      const changed = other?.get(id) !== signatures.get(id);
      const ink = changed ? color : '#53717d';
      const stroke = { stroke: ink, 'stroke-width': changed ? 4 : 2 };
      if (o.source) {
        const points = o.waypoints;
        if (!points || points.length < 2) continue;
        const path = svg('polyline', {
          ...stroke,
          fill: 'none',
          points: points.map((p) => p.x + ',' + p.y).join(' '),
          'marker-end': 'url(#dsm-tip-' + ink.slice(1) + ')',
        });
        lines.append(path);
        // Position labels before attaching the dialog. WebKit cannot measure
        // detached SVG geometry reliably.
        let longest = -1,
          mid = points[0];
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1],
            b = points[i];
          const length = Math.hypot(b.x - a.x, b.y - a.y);
          if (length > longest) {
            longest = length;
            mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          }
        }
        const text = [position ? 'Row ' + position : '', o.number, o.name]
          .filter(Boolean)
          .join(' · ');
        if (text) label(labels, mid.x, mid.y - 10, text, ink);
      } else {
        const actor = o.type.startsWith('domainStory:actor');
        const x = o.x + 40,
          y = o.y + (actor ? 40 : 27);
        const fill = changed ? (index ? '#ffede8' : '#ddf7ee') : '#f2f6f8';
        nodes.append(
          actor
            ? svg('circle', { ...stroke, cx: x, cy: y, r: 38, fill })
            : svg('rect', {
                ...stroke,
                x: o.x,
                y: o.y,
                width: 80,
                height: 54,
                rx: 6,
                fill,
              }),
        );
        nodes.append(
          svg('path', {
            d: actor
              ? 'M-17 17 Q-17 -2 0 -2 Q17 -2 17 17 M-9 -13 a9 9 0 1 0 18 0 a9 9 0 1 0 -18 0'
              : 'M-12 -17 H6 L12 -11 V17 H-12 Z M-6 -4 H6 M-6 4 H6',
            transform: 'translate(' + x + ' ' + y + ')',
            fill: 'none',
            stroke: ink,
            'stroke-width': 3,
          }),
        );
        label(nodes, x, y + (actor ? 61 : 49), o.name, ink);
      }
    }
  }
  buttons[0].onclick = () => draw(1);
  buttons[1].onclick = () => draw(0);
  buttons[2].onclick = () => {
    const zoom = buttons[2].getAttribute('aria-pressed') !== 'true';
    buttons[2].setAttribute('aria-pressed', String(zoom));
    canvas.style.width = zoom ? width + 'px' : '100%';
    canvas.style.height = zoom ? height + 'px' : '100%';
  };
  draw(0);
}
