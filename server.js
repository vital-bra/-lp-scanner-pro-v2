'use strict';

const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

const DEFAULT_WALLET = '0xe0adc98b28b8ef7faec86dd1d7141340fec0a65c';
const RPCS = [
  'https://rpc.hyperliquid.xyz/evm',
  'https://rpc.hyperlend.finance',
  'https://hyperliquid-json-rpc.stakely.io'
];

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function isAddress(value) {
  return /^0x[a-fA-F0-9]{40}$/.test(String(value || '').trim());
}

function shortAddress(address) {
  if (!isAddress(address)) return '-';
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function weiHexToEth(hex) {
  try {
    const wei = BigInt(hex || '0x0');
    const whole = wei / 10n ** 18n;
    const frac = wei % (10n ** 18n);
    const fracStr = frac.toString().padStart(18, '0').slice(0, 6).replace(/0+$/, '');
    return Number(`${whole.toString()}.${fracStr || '0'}`);
  } catch {
    return 0;
  }
}

async function rpcCall(url, method, params, timeoutMs = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
      signal: controller.signal
    });
    const json = await res.json();
    if (!res.ok || json.error) throw new Error(json.error?.message || `HTTP ${res.status}`);
    return json.result;
  } finally {
    clearTimeout(timer);
  }
}

async function callWithFallback(method, params) {
  const attempts = [];
  for (const rpc of RPCS) {
    try {
      const result = await rpcCall(rpc, method, params);
      return { ok: true, rpc, result, attempts };
    } catch (error) {
      attempts.push({ rpc, ok: false, error: error.message || String(error) });
    }
  }
  return { ok: false, rpc: null, result: null, attempts };
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    app: 'LP Scanner Pro',
    version: '2.1.0-clean',
    runtime: 'node',
    time: new Date().toISOString()
  });
});

app.get('/api/rpc-status', async (_req, res) => {
  const results = [];
  for (const rpc of RPCS) {
    try {
      const block = await rpcCall(rpc, 'eth_blockNumber', []);
      results.push({ rpc, ok: true, block });
    } catch (error) {
      results.push({ rpc, ok: false, error: error.message || String(error) });
    }
  }
  res.json({ ok: results.some((x) => x.ok), results });
});

app.post('/api/scan', async (req, res) => {
  const wallet = String(req.body?.wallet || DEFAULT_WALLET).trim();
  if (!isAddress(wallet)) {
    return res.status(400).json({ ok: false, error: 'Wallet non valido. Inserisci un indirizzo EVM 0x di 42 caratteri.' });
  }

  const balanceCall = await callWithFallback('eth_getBalance', [wallet, 'latest']);
  const blockCall = await callWithFallback('eth_blockNumber', []);
  const nativeBalance = balanceCall.ok ? weiHexToEth(balanceCall.result) : null;

  // v2.1 clean is a stable backend foundation: it validates wallet and checks live RPC connectivity.
  // DEX LP adapters will be added one by one on this stable base.
  res.json({
    ok: true,
    wallet,
    shortWallet: shortAddress(wallet),
    chain: 'HyperEVM',
    live: balanceCall.ok || blockCall.ok,
    rpc: balanceCall.rpc || blockCall.rpc,
    latestBlock: blockCall.ok ? parseInt(blockCall.result, 16) : null,
    nativeBalance,
    totalUsd: null,
    pools: [],
    adapters: [
      { name: 'Project X', status: 'planned', note: 'Adapter LP dedicato in sviluppo' },
      { name: 'HyperSwap', status: 'planned', note: 'Adapter LP dedicato in sviluppo' },
      { name: 'Felix', status: 'planned', note: 'Adapter LP dedicato in sviluppo' }
    ],
    diagnostics: {
      balanceAttempts: balanceCall.attempts,
      blockAttempts: blockCall.attempts,
      message: balanceCall.ok ? 'Backend live e RPC raggiungibile.' : 'Backend attivo, ma RPC HyperEVM non raggiungibile da questo ambiente.'
    },
    updatedAt: new Date().toISOString()
  });
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`LP Scanner Pro listening on port ${PORT}`);
  });
}

module.exports = { app, isAddress, weiHexToEth };
