const base = process.argv[2];
const lib = await import('file:///' + base.replace(/\\/g,'/') + '/js/core/library.js');
for (const s of [
  'https://cdn.jsdelivr.net/gh/chanhf/zvc-lut-library@main/index.json',
  'https://github.com/chanhf/zvc-lut-library',
  'https://github.com/chanhf/zvc-lut-library/blob/main/index.json',
  'https://raw.githubusercontent.com/chanhf/zvc-lut-library/main/index.json'
]) console.log(s, '\n  ->', lib.resolveLibraryUrls(s).join('\n  -> '));
