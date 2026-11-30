import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createAccount } from 'genlayer-js';
import { client, createClient, execution, read, studionet, studioFees, fundDemo } from '../src/chain.js';

const source = await readFile(new URL('../contracts/storefront_relay.py', import.meta.url), 'utf8');
const evidenceUrl = new URL('../evidence/studionet.json', import.meta.url);
const [editor, production, outsider] = Array.from({ length: 3 }, () => createAccount());
const signer = account => createClient({ chain: studionet, account });
const evidence = {
  chainId: 61999,
  signing: 'SDK local accounts generated for this process',
  sourceSha256: createHash('sha256').update(source).digest('hex'),
  wallets: { editor: editor.address, production: production.address, outsider: outsider.address },
  transactions: [],
};
let pendingWrite = Promise.resolve();
const save = () => {
  const snapshot = JSON.stringify(evidence, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2);
  pendingWrite = pendingWrite.then(() => writeFile(evidenceUrl, snapshot + '\n'));
  return pendingWrite;
};
async function record(label, hash) {
  const entry = { label, hash };
  evidence.transactions.push(entry);
  console.log(label, hash);
  await save();
  const receipt = await client.waitForTransactionReceipt({
    hash, waitUntil: 'finalized', interval: 6000, retries: 55, fullTransaction: true,
  });
  entry.receipt = receipt;
  entry.execution = execution(receipt);
  const leader = receipt.consensus_data?.leader_receipt;
  entry.result = (Array.isArray(leader) ? leader[0] : leader)?.result;
  console.log(label, receipt.statusName, entry.execution);
  await save();
  assert.equal(receipt.statusName, 'FINALIZED');
  return entry;
}
async function write(label, actor, fn, args, check, expected = 'SUCCESS') {
  const entry = await record(label, await signer(actor).writeContract({ address, functionName: fn, args, fees: await studioFees(actor.address) }));
  entry.latestFinal = await check();
  await save();
  assert.equal(entry.execution, expected);
  return entry.latestFinal;
}
const count = async () => String(await read(evidence.address, 'count'));
const ticket = async id => JSON.parse(await read(evidence.address, 'ticket', [BigInt(id)]));
const storage = await readFile(evidenceUrl, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return '';
});
if (storage) throw Error('Existing acceptance evidence. Preserve it and resume by transaction hash.');
assert.equal(await client.request({ method: 'eth_chainId' }), '0xf22f');
const gasPrice = await client.request({ method: 'eth_gasPrice' });
assert.equal(BigInt(gasPrice), 0n, 'Acceptance is restricted to zero-cost Studionet transactions');
const catalog = 'https://itunes.apple.com/lookup?entity=software&id=284882215&country=';
const versions = await Promise.all(['us', 'gb'].map(async market => {
  const response = await fetch(catalog + market);
  assert.equal(response.status, 200);
  const { results } = await response.json();
  return results.find(row => row.trackId === 284882215)?.version;
}));
assert.match(versions[0], /^\d+(\.\d+)*$/);
assert.equal(versions[0], versions[1], 'Baseline application versions differ across storefronts');
evidence.baselineVersion = versions[0];
for (const account of [editor, production, outsider]) await fundDemo(account.address);
const deployment = await record('Deploy', await signer(editor).deployContract({ code: source, args: [], fees: await studioFees(editor.address) }));
assert.equal(deployment.execution, 'SUCCESS');
const address = deployment.receipt.data?.contract_address ?? deployment.receipt.recipient;
assert.match(address, /^0x[0-9a-f]{40}$/i);
evidence.address = address;
deployment.latestFinal = await count();
await save();
assert.equal(deployment.latestFinal, '0');

await writeFile(new URL('../public/deployment.json', import.meta.url), JSON.stringify({ address, deploymentHash: deployment.hash }, null, 2) + '\n');

const good = ['North Atlantic campaign', production.address, 284882215n, versions[0], 'us,gb'];
const bad = ['Stale creative build', production.address, 284882215n, '0.0.1', 'us,gb'];
assert.equal(await write('Open current-version ticket', editor, 'open_ticket', good, count), '1');
const goodPath = async () => {
  assert.equal((await write('Check matching storefronts', production, 'verify', [1n], () => ticket(1))).state, 'READY');
  assert.equal((await write('Release campaign', production, 'release', [1n], () => ticket(1))).state, 'RELEASED');
};
const otherPath = async () => {
  assert.equal(await write('Open stale-version ticket', editor, 'open_ticket', bad, count), '2');
  const entry = await record('Reject unassigned checker', await signer(outsider).writeContract({
    address, functionName: 'verify', args: [2n], fees: await studioFees(outsider.address),
  }));
  entry.latestFinal = await ticket(2);
  await save();
  assert.equal(entry.execution, 'ERROR');
  assert.equal(entry.result?.payload, 'Only the assigned campaign partner can check or release');
  assert.equal(entry.latestFinal.state, 'PENDING');
  assert.equal(entry.latestFinal.checks, 0);
};
const workflows = await Promise.allSettled([goodPath(), otherPath()]);
for (const result of workflows) if (result.status === 'rejected') throw result.reason;

assert.equal((await write('Block mismatched version', production, 'verify', [2n], () => ticket(2))).state, 'BLOCKED');
for (const [label, id, state, checks, reason] of [
  ['Reject blocked release', 2n, 'BLOCKED', 1, 'Every storefront must pass before the campaign can be released'],
  ['Reject repeat release', 1n, 'RELEASED', 2, 'This campaign has already been released'],
]) {
  const entry = await record(label, await signer(production).writeContract({
    address, functionName: 'release', args: [id], fees: await studioFees(production.address),
  }));
  entry.latestFinal = await ticket(id);
  await save();
  assert.equal(entry.execution, 'ERROR');
  assert.equal(entry.result?.payload, reason);
  assert.equal(entry.latestFinal.state, state);
  assert.equal(entry.latestFinal.checks, checks);
}
