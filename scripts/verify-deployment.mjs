import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { client, execution, read } from '../src/chain.js';

const file = path => new URL('../' + path, import.meta.url);
const config = JSON.parse(await readFile(file('public/deployment.json')));
const source = await readFile(file('contracts/storefront_relay.py'), 'utf8');
const deployed = await client.getContractCode(config.address);
assert.equal(deployed, source, 'Deployed source and repository file differ');
const sha256 = createHash('sha256').update(deployed).digest('hex');
if (process.argv[2]) await writeFile(process.argv[2], deployed);
console.log(JSON.stringify({ address: config.address, sha256, exactMatch: true }, null, 2));

const evidence = JSON.parse(await readFile(file('evidence/studionet.json')));
assert.equal(evidence.sourceSha256, sha256);
assert.equal(evidence.address, config.address);
const results = await Promise.all(evidence.transactions.map(async item => {
  const receipt = await client.getTransaction({ hash: item.hash });
  assert.equal(receipt.statusName, 'FINALIZED');
  const result = execution(receipt);
  assert.ok(item.execution);
  assert.equal(result, item.execution);
  return { hash: item.hash, label: item.label, status: receipt.statusName, execution: result };
}));
console.table(results);
for (const id of [1n, 2n]) {
  const ticket = JSON.parse(await read(config.address, 'ticket', [id]));
  console.log('latest-final', String(id), JSON.stringify(ticket));
}
