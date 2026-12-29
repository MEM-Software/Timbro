const fs = require('node:fs');
const path = require('node:path');

const root = path.dirname(require.resolve('jspdf/package.json'));
fs.mkdirSync(path.join(__dirname, '../vendor'), { recursive: true });
for (const [source, target] of [
  ['dist/jspdf.umd.min.js', 'jspdf.umd.min.js'],
  ['LICENSE', 'jspdf.LICENSE']
]) {
  fs.copyFileSync(path.join(root, source), path.join(__dirname, '../vendor', target));
}
