import { readFile, writeFile } from 'node:fs/promises';

const read = name => readFile(new URL(name, import.meta.url), 'utf8');
const modules = ['tiles', 'analysis', 'engine', 'teaching', 'course', 'tile-art', 's02-table', 'lesson-copy', 'ui'];
const ids = Array.from({ length: 8 }, (_, index) => 'S0' + (index + 1));
const [template, css, scripts, ...sources] = await Promise.all([
  read('./src/page.html'), read('./src/style.css'), Promise.all(ids.map(id => read('./scenarios/' + id + '.json'))),
  ...modules.map(name => read('./src/' + name + '.mjs')),
]);
// 这些源模块按依赖排序，单文件中共用一个封闭作用域。
const code = sources.map(source => source.replace(/^import .*;\n/gm, '').replace(/^export /gm, ''));
const data = JSON.stringify(scripts.map(script => JSON.parse(script))).replace(/</g, '\\u003c');
const js = `'use strict';\n(() => {\nconst SCRIPTS = ${data};\n${code.join('\n')}\n})();`;
const output = template.replace('/* CSS */', () => css).replace('/* JS */', () => js);
await writeFile(new URL('../../public/projects/mahjong-tutorial/index.html', import.meta.url), output);
console.log('已生成 S01.html（' + Buffer.byteLength(output) + ' 字节）');

const direct = output.replace('<body>', '<body data-initial-course="S02">')
  .replace('<title>卡五星实战教学 · 八节练习</title>', '<title>卡五星 · 中盘练习</title>');
await writeFile(new URL('../../public/projects/mahjong-tutorial/S02.html', import.meta.url), direct);
console.log('已生成可直接开局的 S02.html');
