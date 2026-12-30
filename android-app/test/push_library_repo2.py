import base64, json, os, subprocess, tempfile, urllib.parse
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
# index.json first
files.sort(key=lambda x: (x[0] != 'index.json', x[0]))
for rel, full in files:
    data = open(full, 'rb').read()
    path = 'contents/' + urllib.parse.quote(rel)
    try:
        res = gh_api('PUT', path, {'message': f'Add {rel}', 'content': base64.b64encode(data).decode('ascii'), 'branch': 'main'})
        print('ok', rel, len(data), res.get('content',{}).get('sha','')[:10])
    except SystemExit as e:
        print('ERR', rel, e)
        raise
