#!/usr/bin/env node
// Plain JavaScript on purpose: an older Node cannot read a .ts file and would only print a stack trace.
// Node 23 and 24.0 to 24.13.0 cannot delete a folder on Windows if there is an ü in its path. The same rule stands in package.json under "engines".
const have = process.versions.node.split('.').map(Number), need = have[0] === 22 ? [22, 23, 4] : [24, 13, 1], at = need.findIndex((n, i) => n !== have[i]);
if (at >= 0 && have[at] < need[at]) {
  console.error(`The studio needs Node 22 from 22.23.4 on, or Node 24.13.1 or newer. This is Node ${process.versions.node}. Get one of the two from https://nodejs.org`);
  process.exit(1);
}
await import('./main.ts');
