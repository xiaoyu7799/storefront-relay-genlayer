import './style.css';
import { createAccount } from 'genlayer-js';
import { getAddress } from 'viem';
import { client, createClient, studionet, formatEther, rpc, chainHex, explorer, execution, refusal, read, studioFees, fundDemo } from './chain.js';

const $ = id => document.getElementById(id);
const node = (tag, text, className) => {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
};
const link = (text, href) => Object.assign(node('a', text), { href, target: '_blank', rel: 'noopener noreferrer' });
const button = (text, run, disabled = false) => Object.assign(node('button', text), { onclick: run, disabled });
const providers = new Map();
const demos = new Map();
const storageKey = 'storefront-relay.pending.v1';
let wallet;
let transaction;
let action;
let busy = false;
let record;
let generation = 0;
let address;
let publicReceipts = {};
let startupError;
const markets = { us: 'United States', gb: 'United Kingdom', ca: 'Canada', au: 'Australia', jp: 'Japan', de: 'Germany', fr: 'France', sg: 'Singapore', kr: 'South Korea', br: 'Brazil', in: 'India', mx: 'Mexico' };
for (const [code, name] of Object.entries(markets)) {
  const label = node('label');
  label.append(Object.assign(node('input'), { type: 'checkbox', name: 'markets', value: code }), name);
  $('markets').append(label);
}
const explanations = {
  PENDING: 'The campaign partner can now check the selected storefronts.',
  READY: 'Every storefront lists the requested version under the same bundle. The partner can recheck and release.',
  RELEASED: 'All storefront checks passed again at release. The launch manifest is ready to use.',
  BLOCKED: 'At least one storefront is missing the app, lists another version, or reported a different bundle. The partner can recheck as Apple rolls out the build.',
  SOURCE_UNAVAILABLE: 'At least one catalog response was unusable. The partner can retry.',
};
const labels = { PENDING: 'Pending', READY: 'Ready', RELEASED: 'Released', BLOCKED: 'Blocked', SOURCE_UNAVAILABLE: 'Source unavailable' };
const observations = { MATCH: 'Version matched', ABSENT: 'App absent', VERSION_MISMATCH: 'Version mismatch', SOURCE_UNAVAILABLE: 'Source unavailable' };

function notice(message, hash, followUp) {
  $('notice').replaceChildren(document.createTextNode(message));
  if (hash) $('notice').append(' ', link('Transaction', explorer + '/tx/' + hash));
  if (followUp) $('notice').append(' ', followUp);
}

function renderProviders() {
  const target = $('providers');
  target.replaceChildren();
  for (const [name, known] of [['MetaMask', /metamask/i], ['OKX Wallet', /okx|okex/i]]) {
    const match = [...providers.values()].find(item => known.test(item.info.rdns + ' ' + item.info.name));
    const fallback = name === 'OKX Wallet' ? window.okxwallet ?? window.ethereum?.providers?.find(p => p.isOkxWallet || p.isOKExWallet)
      : window.ethereum?.providers?.find(p => p.isMetaMask && !p.isOkxWallet) ?? (window.ethereum?.isMetaMask && !window.ethereum?.isOkxWallet ? window.ethereum : undefined);
    const provider = match?.provider ?? fallback;
    target.append(button(name, () => connect(name, provider)));
  }
}

window.addEventListener('eip6963:announceProvider', event => {
  const item = event.detail;
  if (!item?.provider?.request || !item.info?.uuid) return;
  providers.set(item.info.uuid, item);
  renderProviders();
});
window.dispatchEvent(new Event('eip6963:requestProvider'));

function disconnect() {
  const old = wallet;
  wallet = undefined;
  old?.unsubscribe?.();
  walletView();
}

async function walletView() {
  const selected = wallet;
  $('wallet-open').textContent = selected ? selected.name : 'Connect Wallet';
  $('wallet-open').disabled = busy;
  $('switch').hidden = !selected?.provider || selected.chain === chainHex;
  $('fill-demo').hidden = !selected?.account;
  $('fund').hidden = !selected?.account;
  $('identity').textContent = selected ? `${selected.name} · ${selected.address} · ${selected.chain === chainHex ? 'Stable Studionet (61999)' : 'Wrong network'}` : 'No wallet connected.';
  $('commission-open').disabled = !address || busy;
  renderRecord();
  if (selected?.chain !== chainHex) return;
  try {
    const balance = await client.getBalance({ address: selected.address });
    if (wallet === selected) $('identity').append(` · ${formatEther(balance)} GEN`);
  } catch {
    if (wallet === selected) $('identity').append(' · Balance unavailable');
  }
}

async function refreshWallet(selected, accounts) {
  const [list, chain] = await Promise.all([
    accounts ?? selected.provider.request({ method: 'eth_accounts' }),
    selected.provider.request({ method: 'eth_chainId' }),
  ]);
  if (wallet !== selected) return;
  if (!list.length) return disconnect();
  selected.address = getAddress(list[0]);
  selected.chain = chain;
  await walletView();
}

async function connect(name, provider) {
  if (!provider) {
    $('wallet-note').textContent = `${name} extension is unavailable in this browser.`;
    return;
  }
  try {
    const accounts = await provider.request({ method: 'eth_requestAccounts' });
    if (!accounts.length) throw Error('Wallet did not give account access.');
    disconnect();
    const selected = { name, provider, address: getAddress(accounts[0]) };
    wallet = selected;
    const update = list => refreshWallet(selected, list).catch(() => wallet === selected && disconnect());
    const chainChanged = () => update();
    const ended = () => wallet === selected && disconnect();
    if (provider.on && provider.removeListener) {
      provider.on('accountsChanged', update);
      provider.on('chainChanged', chainChanged);
      provider.on('disconnect', ended);
      selected.unsubscribe = () => {
        provider.removeListener('accountsChanged', update);
        provider.removeListener('chainChanged', chainChanged);
        provider.removeListener('disconnect', ended);
      };
    }
    await refreshWallet(selected, accounts);
    $('wallet-note').textContent = '';
  } catch (error) {
    if (wallet?.provider === provider && !wallet.chain) disconnect();
    $('wallet-note').textContent = error.message || 'Wallet connection failed.';
  }
}

function demo(role) {
  if (!demos.has(role)) demos.set(role, createAccount());
  return demos.get(role);
}

for (const control of document.querySelectorAll('[data-demo]')) control.onclick = () => {
  disconnect();
  const account = demo(control.dataset.demo);
  wallet = { name: 'Demo ' + control.dataset.demo.toLowerCase(), account, address: account.address, chain: chainHex };
  $('wallet-note').textContent = '';
  walletView();
};
$('wallet-open').onclick = () => { renderProviders(); walletView(); $('wallet').showModal(); };
$('disconnect').onclick = disconnect;
$('fund').onclick = async () => {
  const selected = wallet;
  if (!selected?.account) return;
  $('fund').disabled = true;
  try {
    await fundDemo(selected.address);
    $('wallet-note').textContent = 'Studionet test GEN is available.';
    walletView();
  } catch (error) { $('wallet-note').textContent = error.message; }
  finally { $('fund').disabled = false; }
};
$('reset').onclick = () => { if (wallet?.account) disconnect(); demos.clear(); $('wallet-note').textContent = 'Demo signing keys discarded.'; };
$('switch').onclick = async () => {
  const selected = wallet;
  if (!selected?.provider) return;
  try {
    const provider = selected.provider;
    const switchChain = () => provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainHex }] });
    try { await switchChain(); }
    catch (error) {
      if (error.code !== 4902) throw error;
      await provider.request({ method: 'wallet_addEthereumChain', params: [{
        chainId: chainHex, chainName: 'Stable Studionet', rpcUrls: [rpc],
        nativeCurrency: studionet.nativeCurrency, blockExplorerUrls: [explorer],
      }] });
      await switchChain();
    }
    await refreshWallet(selected);
    $('wallet-note').textContent = '';
  } catch (error) { $('wallet-note').textContent = error.message || 'Network switch failed.'; }
};
for (const control of document.querySelectorAll('[data-close]')) control.onclick = () => $(control.dataset.close).close();
$('fill-demo').onclick = () => { $('commission-form').elements.recipient.value = demo('Partner').address; };

function requireWallet() {
  if (!wallet) { notice('Connect a wallet to continue.'); $('wallet-open').click(); return false; }
  if (wallet.chain !== chainHex) { notice('Select Stable Studionet before writing.'); $('wallet-open').click(); return false; }
  return true;
}
function preview(fn, args, purpose) {
  if (busy || !address || !requireWallet()) return;
  action = { fn, args, purpose, wallet, signer: wallet.address, ticket: record?.id };
  $('sign-details').textContent = `${purpose}\n${wallet.name} · ${wallet.address}\nStable Studionet · 61999`;
  $('sign').showModal();
}
$('commission-open').onclick = () => { if (requireWallet()) $('commission').showModal(); };
$('commission-form').onsubmit = event => {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  const edition = String(fields.get('edition')).trim();
  let recipient;
  try { recipient = getAddress(fields.get('recipient')); } catch { notice('Enter a valid campaign partner address.'); return; }
  if (!edition || recipient.toLowerCase() === wallet?.address.toLowerCase() || /^0x0{40}$/.test(recipient)) {
    $('commission').close();
    notice('Enter a campaign name and a different, nonzero partner address.');
    return;
  }
  const object = BigInt(fields.get('object'));
  const version = String(fields.get('version'));
  const regions = fields.getAll('markets');
  if (regions.length < 2 || regions.length > 3) {
    event.currentTarget.querySelector('legend').textContent = 'Select two or three storefronts to continue';
    return;
  }
  $('commission').close();
  preview('open_ticket', [edition, recipient, object, version, regions.join(',')], `Open “${edition}” for App Store ID ${object}, version ${version}, markets ${regions.join(', ')}. Assign ${recipient}.`);

};

function exportTicket(data) {
  const payload = {
    chainId: 61999, contract: address, ticketId: data.id, state: data.state, campaign: data.edition,
    publisher: data.editor, partner: data.recipient, appId: data.object, version: data.version,
    storefronts: data.observations.map(row => ({ ...row, url: `https://apps.apple.com/${row.market}/app/id${data.object}` })),
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  Object.assign(node('a'), { href: url, download: 'launch-' + data.id + '.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderRecord() {
  const panel = $('proof');
  if (!record) {
    panel.replaceChildren(node('h3', 'Select a release ticket'), node('p', startupError || 'Choose a recent ticket or enter its ID to inspect the latest finalized state.'));
    return;
  }
  const data = record;
  const selected = wallet?.address?.toLowerCase();
  const partner = selected === data.recipient.toLowerCase();
  const publisher = selected === data.editor.toLowerCase();
  const steps = node('ol', undefined, 'steps');
  ['Ticket opened', 'Catalog checked', 'Campaign released'].forEach((text, i) => {
    const done = i === 0 || (i === 1 && data.checks > 0) || (i === 2 && data.state === 'RELEASED');
    steps.append(node('li', text, done ? 'done' : ''));
  });
  const facts = node('dl', undefined, 'facts');
  for (const [key, value] of [['Publisher', data.editor], ['Partner', data.recipient], ['App ID', data.object], ['Target version', data.version], ['Your role', partner ? 'Campaign partner' : publisher ? 'Publisher' : 'Read-only visitor']]) {
    facts.append(node('dt', key), node('dd', String(value)));
  }
  const locations = node('ul', undefined, 'locations');
  for (const code of data.markets) {
    const row = data.observations.find(item => item.market === code);
    const item = node('li');
    item.append(link(markets[code] + '', `https://apps.apple.com/${code}/app/id${data.object}`),
      node('span', row ? observations[row.state] + (row.version ? ' · ' + row.version : '') : 'Awaiting check'));
    locations.append(item);
  }
  const actions = node('div', undefined, 'actions');
  if (partner && data.state !== 'RELEASED') {
    actions.append(button(data.checks ? 'Check again' : 'Check storefronts', () => preview('verify', [BigInt(data.id)], 'Check the storefronts on ticket #' + data.id), busy || wallet.chain !== chainHex));
    if (data.state === 'READY') actions.append(button('Release campaign', () => preview('release', [BigInt(data.id)], 'Recheck and release ticket #' + data.id), busy || wallet.chain !== chainHex));
  }
  if (data.state === 'RELEASED') actions.append(button('Export launch manifest', () => exportTicket(data)));
  const permalink = new URL(location.href);
  permalink.searchParams.set('ticket', data.id);
  permalink.hash = 'desk';
  actions.append(link('Open ticket link', permalink.href));
  if (!partner && data.state !== 'RELEASED') actions.append(node('p', 'The assigned campaign partner can check and release this ticket.'));
  panel.replaceChildren(node('span', 'Ticket #' + data.id + ' · ' + (labels[data.state] ?? data.state), 'pill'),
    node('h3', data.edition, 'record-title'), steps, node('p', explanations[data.state]), facts, locations, actions);
  const publishedHash = publicReceipts[data.id];
  const hash = data.state === 'RELEASED' && publishedHash
    ? publishedHash : transaction?.ticket === data.id ? transaction.hash : publishedHash;
  if (hash) {
    const receipt = node('p');
    receipt.append(link(data.state === 'RELEASED' && hash === publishedHash ? 'Release transaction' : 'Ticket transaction', explorer + '/tx/' + hash));
    panel.append(receipt);
  }
}

async function load(preferred, opened) {
  if (!address) throw Error(startupError || 'Contract configuration is unavailable.');
  const run = ++generation;
  const count = BigInt(await read(address, 'count'));
  const id = preferred ? BigInt(preferred) : count;
  if (preferred && (id < 1n || id > count)) throw Error('That release ticket does not exist in finalized state.');
  const recent = Array.from({ length: Number(count < 6n ? count : 6n) }, (_, i) => count - BigInt(i));
  const ids = id && !recent.includes(id) ? [id, ...recent] : recent;
  const tickets = await Promise.all(ids.map(async key => ({ ...JSON.parse(await read(address, 'ticket', [key])), id: String(key) })));
  if (run !== generation) return;
  if (opened) {
    const matches = tickets.filter(p => BigInt(p.id) > BigInt(opened.previousCount) &&
      p.editor.toLowerCase() === opened.publisher.toLowerCase() &&
      p.recipient.toLowerCase() === opened.partner.toLowerCase() &&
      p.edition === opened.name && String(p.object) === opened.appId &&
      p.version === opened.version && p.markets.join(',') === opened.markets);
    if (matches.length !== 1) throw Error('The new ticket could not be uniquely located.');
    record = matches[0];
  } else record = tickets.find(p => p.id === String(id));
  $('queue').replaceChildren(...tickets.map(p => {
    const item = button('#' + p.id + ' · ' + p.edition, () => select(p.id));
    item.className = 'queue-item';
    item.setAttribute('aria-current', String(p.id === record?.id));
    return item;
  }));
  renderRecord();
}
async function select(id) {
  try { await load(id); }
  catch (error) { notice(error.message, transaction?.hash); }
}
$('refresh').onclick = () => select(record?.id);
$('find').onsubmit = event => { event.preventDefault(); select($('ticket-id').value); };

function remember(entry) {
  transaction = entry;
  try { localStorage.setItem(storageKey, JSON.stringify(entry)); } catch { /* Private browser settings can disable storage. */ }
}
function readback(entry) {
  return load(entry.ticket, entry.opened).then(() => {
    remember({ ...entry, phase: 'complete', ticket: entry.ticket ?? record?.id });
    renderRecord();
    notice('Execution succeeded. Finalized state read back.', entry.hash);
  }).catch(() => {
    notice('Execution succeeded. Finalized state could not be read. Refresh state before submitting again.', entry.hash,
      button('Retry finalized read', () => readback(entry)));
  });
}
async function follow(entry) {
  try {
    const receipt = await client.waitForTransactionReceipt({ hash: entry.hash, waitUntil: 'finalized', retries: 48, interval: 5000, fullTransaction: true });
    if (receipt.statusName !== 'FINALIZED') throw Error('Finality not confirmed');
    if (execution(receipt) !== 'SUCCESS') {
      remember({ ...entry, phase: 'failed' });
      await load(entry.ticket).catch(() => {});
      const reason = refusal(receipt);
      notice(reason ? reason + '. Review the current ticket before trying again.' : 'Finalized without successful execution. Check the receipt and ticket state before trying again.', entry.hash);
      return;
    }
    remember({ ...entry, phase: 'executed' });
    await readback(entry);
  } catch {
    notice('Finalized receipt is still unconfirmed. Check its status before signing another write.', entry.hash,
      button('Check receipt again', () => follow(entry)));
  }
}
$('sign-confirm').onclick = async () => {
  $('sign').close();
  if (busy || !action) return;
  if (transaction?.phase === 'executed') {
    notice('The last transaction succeeded. Read finalized state first.', transaction.hash, button('Retry finalized read', () => readback(transaction)));
    return;
  }
  if (transaction?.phase === 'pending') {
    notice('A submitted transaction is awaiting confirmation.', transaction.hash, button('Check receipt again', () => follow(transaction)));
    return;
  }
  const { fn, args, wallet: selected, signer, ticket } = action;
  try {
    busy = true;
    walletView();
    if (wallet !== selected || wallet.address !== signer) throw Error('Wallet changed. Review the transaction again.');
    const assertSelected = async () => {
      const [accounts, network] = await Promise.all(['eth_accounts', 'eth_chainId'].map(method => selected.provider.request({ method })));
      if (wallet !== selected || accounts[0]?.toLowerCase() !== signer.toLowerCase() || network !== chainHex) throw Error('Wallet account or network changed. Review again.');
    };
    if (selected.provider) await assertSelected();
    const provider = selected.provider && {
      async request(request) {
        if (request.method === 'eth_sendTransaction' || request.method === 'eth_signTransaction') await assertSelected();
        return selected.provider.request(request);
      },
    };
    notice('Checking the selected wallet and network…', transaction?.hash);
    const fees = await studioFees(signer);
    let opened;
    if (fn === 'open_ticket') {
      const [name, partner, appId, version, markets] = args;
      opened = { name, partner, appId: String(appId), version, markets, publisher: signer,
        previousCount: String(await read(address, 'count')) };
    }
    if (wallet !== selected || selected.address !== signer) throw Error('Wallet changed. Review the transaction again.');
    const signerClient = createClient({ chain: studionet, account: selected.account ?? signer, provider });
    notice('Waiting for wallet signature…', transaction?.hash);
    const hash = await signerClient.writeContract({ address, functionName: fn, args, fees });
    const entry = { hash, phase: 'pending', ticket: opened ? null : ticket, opened };
    remember(entry);
    notice('Submitted. Waiting for consensus and finality…', hash);
    await follow(entry);
  } catch (error) {
    notice(error.code === 4001 ? 'Signature declined.' : (error.message || 'The transaction could not be submitted.'), transaction?.hash);
  } finally { busy = false; walletView(); }
};

try {
  const response = await fetch(import.meta.env.BASE_URL + 'deployment.json');
  if (!response.ok) throw Error('No deployment has been configured for this build.');
  const config = await response.json();
  address = getAddress(config.address);
  publicReceipts = config.receipts ?? {};
  $('contract-link').href = explorer + '/address/' + address;
  $('contract-link').hidden = false;
  const requested = new URLSearchParams(location.search).get('ticket') ?? config.defaultTicket;
  if (requested && /^[1-9][0-9]{0,77}$/.test(requested)) {
    try { await load(requested); }
    catch (error) { notice(error.message); await load(); }
  } else await load();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (/^0x[0-9a-f]{64}$/i.test(saved?.hash)) {
      transaction = saved;
      renderRecord();
      if (saved.phase === 'pending') notice('A submitted transaction needs a finalized receipt.', saved.hash, button('Check receipt', () => follow(saved)));
      else if (saved.phase === 'executed') await readback(saved);
      else notice('Last transaction in this browser.', saved.hash);
    }
  } catch { /* A missing or invalid browser receipt does not affect chain state. */ }
} catch (error) {
  startupError = error.message;
  notice(startupError);
}
walletView();
