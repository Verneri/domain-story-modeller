"""Reproduce the two layout measurements from the pinned experiment 013 files."""

import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

import yaml

ROOT = Path(__file__).resolve().parent
SOURCE = Path(sys.argv[1]) / 'experiments/013-it-project-discovery'
STEM = 'supplier-led-project-initiative'


def read(suffix, blob):
    data = (SOURCE / (STEM + suffix)).read_bytes()
    actual = hashlib.sha1(f'blob {len(data)}\0'.encode() + data).hexdigest()
    if actual != blob:
        raise ValueError(f'Unexpected source revision for {suffix}: {actual}')
    return data


def occurrences(doc):
    # These are disposable layout keys within this one revision.
    actors, nodes, edges = set(), {}, []
    for i, sentence in enumerate(doc['sentences']):
        def ref(r):
            if 'actor' in r:
                actors.add(r['actor'])
                return 'a-' + r['actor']
            key = f'w-{i}-' + r['workObject']
            nodes[key] = dict(id=key, type='domainStory:workObjectDocument')
            return key

        for obj in sentence.get('workObjects', []):
            ref({'workObject': obj['name']})
        for j, edge in enumerate(sentence['edges']):
            edges.append(dict(id=f'e-{i}-{j}', type='domainStory:activity',
                              source=ref(edge['from']), target=ref(edge['to']),
                              number=sentence['sequenceNumber']))
    for actor in sorted(actors):
        nodes['a-' + actor] = dict(id='a-' + actor, type='domainStory:actorPerson')
    return list(nodes.values()) + edges


def measure(name, objects, directory):
    path = directory / (name + '.json')
    path.write_text(json.dumps({'dst': objects}))
    result = json.loads(subprocess.check_output(['node', ROOT / 'full.mjs', path]))
    geometry = []
    for obj in result['dst']:
        if 'id' not in obj:
            continue
        row = {k: obj[k] for k in ('id', 'x', 'y', 'source', 'target') if k in obj}
        if 'source' in obj:
            row['waypoints'] = [dict(x=p['x'], y=p['y']) for p in obj['waypoints']]
        geometry.append(row)
    geometry.sort(key=lambda o: o['id'])
    nodes = [o for o in geometry if 'x' in o]
    width, height = [max(n[k] for n in nodes) - min(n[k] for n in nodes) + 80
                     for k in ('x', 'y')]
    print(name, len(nodes), 'nodes', len(geometry)-len(nodes), 'edges',
          width, height, width*height, 'node bounding box area', flush=True)
    rows = ',\n'.join('  '+json.dumps(row, separators=(',', ':')) for row in geometry)
    artifact = ROOT / 'evidence' / (name + '.json')
    artifact.write_text('{"dst":[\n' + rows + '\n]}\n')
    subprocess.run(['node', ROOT / 'metrics.mjs', artifact], check=True)


with tempfile.TemporaryDirectory() as tmp:
    shared = json.loads(read('.egn', '18f879db67f9f5c8f272e49ec7dda04d3dc59ed8'))
    doc = yaml.safe_load(read('.esdm.yaml', '0eab3bb02e3cd122ffb9e936f405cbb4bd1a46e0'))
    measure('shared', shared['dst'], Path(tmp))
    measure('occurrences', occurrences(doc), Path(tmp))
