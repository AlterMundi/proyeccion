import {readFileSync, writeFileSync} from 'node:fs';

const records = readFileSync(new URL('../.daimon/log.jsonl', import.meta.url), 'utf8')
  .trim().split('\n').map(line => JSON.parse(line));
const output = '# Proyección status\n\nGenerated from the project log.\n'
  + ['Live', 'Next'].map(kind => {
    const record = records.findLast(entry => entry.kind === kind);
    if (!record) throw new Error('Missing project status: ' + kind);
    return '\n## ' + kind + '\n\n' + record.text + '\n';
  }).join('');
const filename = new URL('../STATE.md', import.meta.url);
if (process.argv.includes('--check')) {
  if (readFileSync(filename, 'utf8') !== output) throw new Error('Refresh STATE.md with node tools/render-state.js');
} else writeFileSync(filename, output);
