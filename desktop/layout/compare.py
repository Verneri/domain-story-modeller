"""Build an offline comparison and optional editable EGN copies for experiment 013."""
import argparse
import hashlib
import json
from pathlib import Path
import re

import yaml

ROOT = Path(__file__).resolve().parent
STEM = 'supplier-led-project-initiative'
# Explicit fixture aliases. No inference about shared business identity.
ALIASES = dict(pair.split(':') for pair in """
it-seller:seller it-supplier:supplier funding-party:funding
supplier-meeting-participants:meeting_participants customer-problem:problem
project-idea:idea1 idea-conversation:idea2 cost-estimate-request:estimate
request-for-quotation:rfq customer-conversation:conversation
additional-customer-information:additional_info follow-up-conversation:follow_up
offer-acceptance-email:acceptance_email
""".split())


def measure(geometry):
    horizontal, vertical = [], []
    bends = 0
    nodes = [o for o in geometry if 'x' in o]
    area = 1
    for axis in ('x', 'y'):
        values = [n[axis] for n in nodes]
        area *= max(values) - min(values) + 80
    for edge in geometry:
        if 'source' not in edge:
            continue
        path = edge['waypoints']
        bends += len(path) - 2
        for a, b in zip(path, path[1:]):
            x, y = sorted([a['x'], b['x']]), sorted([a['y'], b['y']])
            if x[0] != x[1] and y[0] != y[1]:
                raise ValueError('Non-orthogonal route')
            (vertical if x[0] == x[1] else horizontal).append((edge['id'], x, y))
    crossings = sum(i != j and x[0] < u[0] < x[1] and w[0] < y[0] < w[1]
                    for i, x, y in horizontal for j, u, w in vertical)
    return [crossings, bends, area]


YAML_BLOB = "0eab3bb02e3cd122ffb9e936f405cbb4bd1a46e0"


def prepare(checkout, editor_dir=None):
    source = checkout / 'experiments/013-it-project-discovery'

    def read(ext, blob):
        data = (source / (STEM + ext)).read_bytes()
        if hashlib.sha1(f'blob {len(data)}\0'.encode() + data).hexdigest() != blob:
            raise ValueError(f'Unexpected revision of {STEM}{ext}')
        return data

    egn = json.loads(read('.egn', '18f879db67f9f5c8f272e49ec7dda04d3dc59ed8'))
    doc = yaml.safe_load(read('.esdm.yaml', YAML_BLOB))
    shapes = {o['id']: o for o in egn['dst'] if 'id' in o and 'source' not in o}

    def shape(name):
        key = 'shape_' + ALIASES.get(name, name)
        if key not in shapes:
            key = key.replace('-', '_')
        return shapes[key]

    shared = {o['id']: o for o in egn['dst'] if 'source' in o}
    rows = json.loads((ROOT / 'evidence/edge-map.json').read_text())
    if list(map(len, rows)) != [len(s['edges']) for s in doc['sentences']]:
        raise ValueError('Edge map does not match sentence structure')

    mapping, sentences = {}, []
    for i, sentence in enumerate(doc['sentences']):
        seq = sentence['sequenceNumber']
        links = []
        for j, edge in enumerate(sentence['edges']):
            ids = []
            for ref in (edge['from'], edge['to']):
                name = next(iter(ref.values()))
                node = shape(name)
                actor = 'actor' in ref
                if node['type'].startswith('domainStory:actor') != actor:
                    raise ValueError(name)
                view_id = ('a-' if actor else f'w-{i}-') + name
                mapping[view_id] = node['id']
                ids.append(view_id)
            original = shared.pop(rows[i][j])
            if (original.get('number') not in (None, seq) or
                    [original['source'], original['target']] != [mapping[x] for x in ids]):
                raise ValueError(f'Wrong edge mapping at sentence {i}, edge {j}')
            links.append(dict(ids=[original['id'], f'e-{i}-{j}'], ends=ids,
                              label=edge.get('label'), egnLabel=original['name']))
        sentences.append(dict(number=seq, links=links,
                              notes=[w['annotation'] for w in sentence.get('workObjects', [])
                                     if 'annotation' in w]))
    if shared:
        raise ValueError(f'Unmatched EGN arrows {list(shared)}')

    views, stats = [], []
    for k, kind in enumerate(['shared', 'occurrences']):
        geometry = json.loads((ROOT / 'evidence' / (kind + '.json')).read_text())['dst']
        indexed = {o['id']: o for o in geometry}
        expected = set(mapping if k else mapping.values())
        for s in sentences:
            for link in s['links']:
                key = link['ids'][k]
                row = indexed[key]
                ends = [row['source'], row['target']]
                if ends != [x if k else mapping[x] for x in link['ends']]:
                    raise ValueError(f'Wrong endpoints for {key}')
                expected.add(key)
        if len(indexed) != len(geometry) or set(indexed) != expected:
            raise ValueError(f'Unmapped geometry in {kind}')
        views.append(geometry)
        stats.append(measure(geometry))
    if editor_dir is not None:
        export_editor(editor_dir, egn, views, shapes, mapping, sentences)
    names = {key: obj['name'] for key, obj in shapes.items()}
    actors = [key for key, obj in shapes.items() if obj['type'].startswith('domainStory:actor')]
    return dict(views=views, stats=stats, names=names, actors=actors, mapping=mapping, sentences=sentences)


def export_editor(directory, egn, views, shapes, mapping, sentences):
    """Write independent EGN copies with a trace scoped to the pinned YAML."""
    directory.mkdir()
    trace = []
    for i, sentence in enumerate(sentences):
        for j, link in enumerate(sentence['links']):
            trace.append(dict(sentence=f'/sentences/{i}', edge=f'/sentences/{i}/edges/{j}',
                              shared=link['ids'][0], occurrences='connection_' + link['ids'][1]))

    def write(name, data):
        with (directory / name).open('x', encoding='utf-8') as out:
            json.dump(data, out, ensure_ascii=False, indent=2)
            out.write('\n')

    for k, (kind, title) in enumerate([('shared', 'Jaetut työobjektit'),
                                       ('occurrences', 'Lausekohtaiset työobjektit')]):
        def node_id(key):
            return 'shape_' + key if k else key

        routes = {o['id']: o for o in views[k] if 'source' in o}
        objects = [dict(shapes[mapping[o['id']] if k else o['id']], **o)
                   for o in views[k] if 'x' in o]
        for obj in objects:
            obj['id'] = node_id(obj['id'])
        for sentence in sentences:
            for link in sentence['links']:
                route = routes[link['ids'][k]]
                arrow = dict(route, type='domainStory:activity', pickedColor='black',
                             source=node_id(route['source']), target=node_id(route['target']),
                             name=link['label'] or '')
                points = list(route['waypoints'])
                for end in (0, -1):
                    points[end] = dict(points[end], original=points[end])
                arrow['waypoints'] = points
                if k:
                    arrow['id'] = 'connection_' + route['id']
                if link['label'] is not None:
                    arrow['number'] = sentence['number']
                objects.append(arrow)
        story = dict(version='4.0.0', title='Projektialoite – ' + title, scope={},
                     description=next(o['info'] for o in egn['dst'] if 'info' in o),
                     businessObjects=objects)
        write(kind + '.egn', dict(iconSet=egn['domain'], domainStory=story))
    write('trace.json', dict(source=STEM + '.esdm.yaml', gitBlob=YAML_BLOB, arrows=trace))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('checkout', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument("--editor-dir", type=Path, help="New directory for EGN copies and trace")
    args = parser.parse_args()
    data = prepare(args.checkout, args.editor_dir)
    template = (ROOT / 'compare.html').read_text()
    page, count = re.subn(r'(<script [^>]*id="payload">)\s*null\s*(</script>)',
                          lambda m: m[1] + json.dumps(data).replace('<', r'\u003c') + m[2],
                          template)
    if count != 1:
        raise ValueError('Missing data placeholder')
    with args.output.open('x') as out:
        out.write(page)
