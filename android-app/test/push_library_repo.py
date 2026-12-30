import base64, json, os, subprocess, sys, tempfile
stage = r"C:\Users\ccchf\AppData\Local\Doubao\User Data\Profile 2\.doubao\agent_mode\workspace\zvc-lut-library-push"
repo = "chanhf/zvc-lut-library"
def gh_api(method, path, payload):
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf-8') as f:
        json.dump(payload, f)
        fn = f.name
    try:
        r = subprocess.run(['gh','api','-X',method,f'repos/{repo}/{path}','--input',fn], capture_output=True, text=True, encoding='utf-8')
        if r.returncode != 0:
            raise SystemExit(f'gh api {path} failed: {r.stderr}\n{r.stdout}')
        return json.loads(r.stdout)
    finally:
        os.unlink(fn)
files = []
for root, _, fs in os.walk(stage):
    for fn in fs:
        if '.git' in root.split(os.sep): continue
        full = os.path.join(root, fn)
        rel = os.path.relpath(full, stage).replace(os.sep, '/')
        files.append((rel, full))
files.sort()
# skip README if desired? keep
tree = []
for rel, full in files:
    data = open(full, 'rb').read()
    blob = gh_api('POST','git/blobs', {'content': base64.b64encode(data).decode('ascii'), 'encoding':'base64'})
    tree.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': blob['sha']})
    print('blob', rel, len(data), blob['sha'][:10])
t = gh_api('POST','git/trees', {'tree': tree})
c = gh_api('POST','git/commits', {'message': 'Add A7C LUT online library: V5 all18 + 18 single-look packs', 'tree': t['sha']})
r = gh_api('POST','git/refs', {'ref': 'refs/heads/main', 'sha': c['sha']})
print('commit', c['sha'], 'ref', r.get('ref'))
