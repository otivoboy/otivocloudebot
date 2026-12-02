import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { DerivBotEngine } from './server/derivEngine.ts';
import type { BotSettings } from './src/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.use(express.json({ limit: '25mb' }));

const engine = new DerivBotEngine();

// SSE stream for real-time account balance, ticks, trades, session, and logs
app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  sendEvent('snapshot', engine.getSnapshot());

  const unsubscribe = engine.subscribe((event, payload) => {
    sendEvent(event, payload);
  });

  const keepAlive = setInterval(() => {
    res.write(': keepalive\n\n');
  }, 20_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unsubscribe();
  });
});

app.get('/api/snapshot', (_req, res) => {
  res.json(engine.getSnapshot());
});

app.post('/api/journal/log', (req, res) => {
  const { level, message } = req.body ?? {};
  const msg = typeof message === 'string' ? message.trim() : '';
  if (!msg) {
    res.status(400).json({ error: 'Log message is required.' });
    return;
  }
  const allowedLevels = new Set(['info', 'win', 'loss', 'warn', 'error']);
  const safeLevel = allowedLevels.has(String(level))
    ? (String(level) as 'info' | 'win' | 'loss' | 'warn' | 'error')
    : 'info';
  engine.addLog(safeLevel, msg);
  res.json({ ok: true });
});

app.post('/api/account/connect', async (req, res) => {
  try {
    const { token, authMode, accountId, appId, virtualToken } = req.body ?? {};
    const account = await engine.connectAccount({
      token: String(token ?? ''),
      authMode,
      accountId,
      appId,
      virtualToken,
    });
    res.json({ account });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to connect Deriv account.' });
  }
});

app.post('/api/account/refresh', async (_req, res) => {
  try {
    const account = await engine.refreshBalance();
    res.json({ account });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not refresh balance.' });
  }
});

app.post('/api/account/disconnect', async (_req, res) => {
  try {
    await engine.disconnectAccount();
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to disconnect account.' });
  }
});

app.post('/api/account/virtual-token', async (req, res) => {
  try {
    const { token, authMode, accountId, appId } = req.body ?? {};
    const virtualAccount = await engine.connectVirtualToken({
      token: String(token ?? ''),
      authMode,
      accountId,
      appId,
    });
    res.json({ virtualAccount, hasVirtualToken: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to connect virtual token.' });
  }
});

app.delete('/api/account/virtual-token', async (_req, res) => {
  try {
    await engine.disconnectVirtualToken();
    res.json({ ok: true, hasVirtualToken: false });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to remove virtual token.' });
  }
});

app.post('/api/autobot/trade', async (req, res) => {
  try {
    const {
      symbol,
      contractType,
      prediction,
      prediction2,
      stake,
      duration,
      growthRate,
      takeProfit,
      isVirtual,
      strategyName,
    } = req.body ?? {};
    const result = await engine.executeAutoBotTrade({
      symbol: String(symbol ?? ''),
      contractType,
      prediction: Number(prediction ?? 0),
      prediction2: prediction2 !== undefined ? Number(prediction2) : undefined,
      stake: Number(stake),
      duration: duration !== undefined ? Number(duration) : undefined,
      growthRate: growthRate !== undefined ? Number(growthRate) : undefined,
      takeProfit: takeProfit !== undefined ? Number(takeProfit) : undefined,
      isVirtual: Boolean(isVirtual),
      strategyName: strategyName ? String(strategyName) : undefined,
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'AutoBot trade failed.' });
  }
});

app.post('/api/market/subscribe', async (req, res) => {
  try {
    const { market } = req.body ?? {};
    await engine.startTickStream(String(market ?? 'R_100'));
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to subscribe to market.' });
  }
});

app.post('/api/markets/subscribe', async (req, res) => {
  try {
    const symbols = Array.isArray(req.body?.symbols) ? req.body.symbols.map(String) : [];
    await engine.subscribeMultiMarkets(symbols);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to subscribe to multi markets.' });
  }
});

app.get('/api/markets/active-symbols', async (_req, res) => {
  try {
    const symbols = await engine.getActiveSymbols();
    res.json({ active_symbols: symbols });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to fetch active symbols.' });
  }
});

app.get('/api/markets/contracts-for', async (req, res) => {
  try {
    const symbol = String(req.query.symbol || 'R_100');
    const available = await engine.getContractsFor(symbol);
    res.json({ symbol, available });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to fetch contract details.' });
  }
});

app.post('/api/contract/sell', async (req, res) => {
  try {
    const contractId =
      req.body?.contractId !== undefined ? String(req.body.contractId) : undefined;
    const result = await engine.sellActiveContract(contractId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to close contract early.' });
  }
});

app.get('/api/market/candles', async (req, res) => {
  try {
    const symbol = String(req.query.symbol || 'R_100');
    const granularity = req.query.granularity !== undefined ? Number(req.query.granularity) : 60;
    const count = req.query.count !== undefined ? Number(req.query.count) : 60;
    const data = await engine.fetchMarketCandles(symbol, granularity, count);
    res.json(data);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to fetch market candles.' });
  }
});

app.post('/api/bot-builder/trade', async (req, res) => {
  try {
    const body = req.body ?? {};
    const result = await engine.executeBotBuilderTrade({
      symbol: String(body.symbol || 'R_100'),
      contractType: String(body.contractType || 'CALL'),
      contractType2: body.contractType2 ? String(body.contractType2) : undefined,
      tradeType: body.tradeType ? String(body.tradeType) : undefined,
      tradeTypeCat: body.tradeTypeCat ? String(body.tradeTypeCat) : undefined,
      stake: Number(body.stake ?? 1),
      duration: body.duration !== undefined ? Number(body.duration) : undefined,
      durationUnit: body.durationUnit ? String(body.durationUnit) : undefined,
      prediction: body.prediction,
      prediction2: body.prediction2,
      barrier: body.barrier,
      barrier2: body.barrier2,
      barrierType: body.barrierType ? String(body.barrierType) : undefined,
      growthRate: body.growthRate !== undefined ? Number(body.growthRate) : undefined,
      takeProfit: body.takeProfit !== undefined ? Number(body.takeProfit) : undefined,
      stopLoss: body.stopLoss !== undefined ? Number(body.stopLoss) : undefined,
      multiplier: body.multiplier !== undefined ? Number(body.multiplier) : undefined,
      isVirtual: Boolean(body.isVirtual),
      strategyName: body.strategyName ? String(body.strategyName) : undefined,
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Bot Builder trade failed.' });
  }
});

app.post('/api/bot-builder/buy', async (req, res) => {
  try {
    const body = req.body ?? {};
    const result = await engine.buyBotBuilderContract({
      symbol: String(body.symbol || 'R_100'),
      contractType: String(body.contractType || 'CALL'),
      tradeType: body.tradeType ? String(body.tradeType) : undefined,
      tradeTypeCat: body.tradeTypeCat ? String(body.tradeTypeCat) : undefined,
      stake: Number(body.stake ?? 1),
      duration: body.duration !== undefined ? Number(body.duration) : undefined,
      durationUnit: body.durationUnit ? String(body.durationUnit) : undefined,
      prediction: body.prediction,
      barrier: body.barrier,
      barrier2: body.barrier2,
      barrierType: body.barrierType ? String(body.barrierType) : undefined,
      growthRate: body.growthRate !== undefined ? Number(body.growthRate) : undefined,
      takeProfit: body.takeProfit !== undefined ? Number(body.takeProfit) : undefined,
      stopLoss: body.stopLoss !== undefined ? Number(body.stopLoss) : undefined,
      multiplier: body.multiplier !== undefined ? Number(body.multiplier) : undefined,
      isVirtual: Boolean(body.isVirtual),
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Bot Builder open buy failed.' });
  }
});

app.get('/api/bot-builder/contract/:id', async (req, res) => {
  const status = await engine.getBotBuilderContractStatus(req.params.id);
  if (!status) {
    res.status(404).json({ error: 'Contract not found.' });
    return;
  }
  res.json(status);
});

app.post('/api/bot-builder/sell', async (req, res) => {
  try {
    const cid = String(req.body?.contractId || '');
    const result = await engine.sellBotBuilderContract(cid);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to sell contract.' });
  }
});

app.post('/api/bot-builder/proposal', async (req, res) => {
  try {
    const body = req.body ?? {};
    const quote = await engine.getBotBuilderProposalQuote({
      symbol: String(body.symbol || 'R_100'),
      contractType: String(body.contractType || 'CALL'),
      tradeType: body.tradeType ? String(body.tradeType) : undefined,
      tradeTypeCat: body.tradeTypeCat ? String(body.tradeTypeCat) : undefined,
      stake: Number(body.stake ?? 1),
      duration: body.duration !== undefined ? Number(body.duration) : undefined,
      durationUnit: body.durationUnit ? String(body.durationUnit) : undefined,
      prediction: body.prediction,
      barrier: body.barrier,
      barrierType: body.barrierType ? String(body.barrierType) : undefined,
      growthRate: body.growthRate !== undefined ? Number(body.growthRate) : undefined,
    });
    res.json(quote);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Proposal query failed.' });
  }
});

app.post('/api/ai/bot-architect', async (req, res) => {
  const apiKeys = Array.from(
    new Set(
      [
        process.env.GEMINI_API_KEY,
        process.env.GEMINI_API_KEY_2,
        process.env.GEMINI_API_KEY_3,
        process.env.VITE_GEMINI_API_KEY,
        process.env.VITE_GEMINI_API_KEY_2,
        process.env.VITE_GEMINI_API_KEY_3,
      ].filter((k): k is string => Boolean(k && k !== 'undefined' && k.trim() !== ''))
    )
  );

  if (apiKeys.length === 0) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured on the server.',
      missingKey: true,
    });
    return;
  }

  const { systemInstruction, contents } = req.body ?? {};
  if (!Array.isArray(contents) || contents.length === 0) {
    res.status(400).json({ error: 'contents array is required.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let aborted = false;
  req.on('close', () => {
    aborted = true;
  });

  const sendSse = (event: string, data: unknown) => {
    if (aborted || res.writableEnded) return;
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  const modelsToTry = ['gemini-3.1-pro-preview', 'gemini-3-flash-preview'];
  let fullText = '';
  let lastError: any = null;

  for (const modelName of modelsToTry) {
    if (aborted) break;
    for (const apiKey of apiKeys) {
      if (aborted) break;
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });

        const stream = await ai.models.generateContentStream({
          model: modelName,
          contents,
          config: {
            systemInstruction: typeof systemInstruction === 'string' ? systemInstruction : undefined,
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.HIGH,
            },
          },
        });

        let hasStartedThinking = false;
        let hasStartedAnswering = false;

        for await (const chunk of stream) {
          if (aborted) break;
          const parts = chunk.candidates?.[0]?.content?.parts ?? [];
          if (!hasStartedThinking && parts.some((p: any) => p.thought)) {
            hasStartedThinking = true;
            sendSse('thought', { active: true });
          }
          if (!hasStartedAnswering && parts.some((p: any) => typeof p.text === 'string' && !p.thought)) {
            hasStartedAnswering = true;
            sendSse('text', { started: true });
          }
          if (chunk.text) {
            fullText += chunk.text;
          }
        }

        if (fullText) {
          break;
        }
      } catch (err: any) {
        lastError = err;
        const msg = String(err?.message || '');
        if (msg.includes('404') || msg.includes('not found')) {
          break;
        }
      }
    }
    if (fullText) break;
  }

  if (!aborted) {
    if (fullText) {
      sendSse('done', { text: fullText });
    } else {
      let errorMessage = 'All API keys and models failed.';
      if (lastError) {
        try {
          const msgStr = typeof lastError.message === 'string' ? lastError.message : '';
          const idx = msgStr.indexOf('{');
          if (idx >= 0) {
            const parsed = JSON.parse(msgStr.slice(idx));
            errorMessage = parsed.error?.message || msgStr;
          } else {
            errorMessage = msgStr || errorMessage;
          }
        } catch {
          errorMessage = lastError.message || errorMessage;
        }
      }
      sendSse('error', { error: errorMessage });
    }
    res.end();
  }
});

app.post('/api/account/topup-virtual', async (req, res) => {
  try {
    const rawTarget = req.body?.target;
    const target =
      rawTarget === 'primary' || rawTarget === 'virtual' || rawTarget === 'auto'
        ? rawTarget
        : 'auto';
    const result = await engine.topupVirtualAccount(target);
    const snap = engine.getSnapshot();
    res.json({
      ...result,
      account: snap.account,
      virtualAccount: snap.virtualAccount,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Demo account reset failed.' });
  }
});

app.get('/api/settings', (_req, res) => {
  res.json({ settings: engine.getSettings() });
});

app.put('/api/settings', (req, res) => {
  try {
    const next = req.body?.settings as BotSettings;
    if (!next || typeof next !== 'object') {
      res.status(400).json({ error: 'Invalid settings payload.' });
      return;
    }
    const saved = engine.saveSettings(next);
    res.json({ settings: saved });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to save settings.' });
  }
});

app.get('/api/mt/portfolio', async (_req, res) => {
  try {
    const positions = await engine.fetchPortfolio();
    res.json({ positions });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to fetch portfolio.' });
  }
});

app.post('/api/mt/order', async (req, res) => {
  try {
    const { symbol, contractType, stake, multiplier, duration, durationUnit } = req.body ?? {};
    const position = await engine.placeManualOrder({
      symbol: String(symbol ?? ''),
      contractType: String(contractType ?? 'MULTUP'),
      stake: Number(stake),
      multiplier: multiplier !== undefined ? Number(multiplier) : undefined,
      duration: duration !== undefined ? Number(duration) : undefined,
      durationUnit: durationUnit !== undefined ? String(durationUnit) : undefined,
    });
    res.json({ position });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Order failed.' });
  }
});

app.post('/api/mt/close', async (req, res) => {
  try {
    const { contractId } = req.body ?? {};
    await engine.closePosition(String(contractId ?? ''));
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to close position.' });
  }
});

app.post('/api/session/start', async (req, res) => {
  try {
    const settings = req.body?.settings as BotSettings;
    await engine.startSession(settings);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to start trading session.' });
  }
});

app.post('/api/session/stop', async (_req, res) => {
  try {
    await engine.stopSession();
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to stop trading session.' });
  }
});

app.post('/api/session/reset', (_req, res) => {
  try {
    engine.resetStats();
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to reset stats.' });
  }
});

app.get('/api/strategies', (_req, res) => {
  res.json({ strategies: engine.listStrategies() });
});

app.post('/api/strategies', (req, res) => {
  try {
    const { name, settings } = req.body ?? {};
    const strategy = engine.saveStrategy(String(name ?? ''), settings);
    res.json({ strategy });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not save strategy.' });
  }
});

app.patch('/api/strategies/:id', (req, res) => {
  try {
    const strategy = engine.updateStrategy(req.params.id, req.body ?? {});
    res.json({ strategy });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not update strategy.' });
  }
});

app.delete('/api/strategies/:id', (req, res) => {
  try {
    engine.deleteStrategy(req.params.id);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not delete strategy.' });
  }
});

// Cloud Bots Control Endpoints (AutoBot + Analysis Tool Bots running on cloud server)
app.get('/api/cloud-bots/state', (_req, res) => {
  res.json({ cloudBots: engine.cloudBots.getSnapshot() });
});

app.put('/api/cloud-bots/autobot/config', (req, res) => {
  try {
    engine.cloudBots.updateAutoBotConfig(req.body ?? {});
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to update AutoBot cloud config.' });
  }
});

app.post('/api/cloud-bots/autobot/start', async (req, res) => {
  try {
    await engine.ensureAccountConnected();
    engine.cloudBots.startAutoBot(req.body?.config ?? req.body);
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to start cloud AutoBot.' });
  }
});

app.post('/api/cloud-bots/autobot/stop', (_req, res) => {
  try {
    engine.cloudBots.stopAutoBot();
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to stop cloud AutoBot.' });
  }
});

app.post('/api/cloud-bots/autobot/reset', (_req, res) => {
  try {
    engine.cloudBots.resetAutoBot();
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to reset cloud AutoBot.' });
  }
});

app.put('/api/cloud-bots/grid-master/config', (req, res) => {
  try {
    engine.cloudBots.updateGridMasterConfig(req.body ?? {});
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to update Grid Master config.' });
  }
});

app.post('/api/cloud-bots/grid-master/start', async (req, res) => {
  try {
    await engine.ensureAccountConnected();
    engine.cloudBots.startGridMaster(req.body ?? {});
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to start Grid Master Bot.' });
  }
});

app.post('/api/cloud-bots/grid-master/stop', (_req, res) => {
  try {
    engine.cloudBots.stopGridMaster();
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to stop Grid Master Bot.' });
  }
});

app.post('/api/cloud-bots/grid-master/reset', (_req, res) => {
  try {
    engine.cloudBots.resetGridMaster();
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to reset Grid Master session.' });
  }
});

app.post('/api/cloud-bots/frequency/start', async (req, res) => {
  try {
    await engine.ensureAccountConnected();
    engine.cloudBots.startFrequencyBot(req.body ?? {});
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to start Frequency Bot.' });
  }
});

app.post('/api/cloud-bots/frequency/stop', (_req, res) => {
  try {
    engine.cloudBots.stopFrequencyBot();
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to stop Frequency Bot.' });
  }
});

app.post('/api/cloud-bots/ai-scanner/start', async (req, res) => {
  try {
    await engine.ensureAccountConnected();
    engine.cloudBots.startAiScanner(req.body ?? {});
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to start AI Scanner Bot.' });
  }
});

app.post('/api/cloud-bots/ai-scanner/stop', (_req, res) => {
  try {
    engine.cloudBots.stopAiScanner();
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to stop AI Scanner Bot.' });
  }
});

app.post('/api/cloud-bots/ai-scanner/clear-result', (_req, res) => {
  try {
    engine.cloudBots.clearAiScannerTpSl();
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to clear AI Scanner result.' });
  }
});

app.put('/api/cloud-bots/ai-hacker/config', (req, res) => {
  try {
    engine.cloudBots.updateAiHackerConfig(req.body ?? {});
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to update AI Market Hacker config.' });
  }
});

app.post('/api/cloud-bots/ai-hacker/start', async (req, res) => {
  try {
    await engine.ensureAccountConnected();
    engine.cloudBots.startAiHacker(req.body ?? {});
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to start AI Market Hacker.' });
  }
});

app.post('/api/cloud-bots/ai-hacker/stop', (_req, res) => {
  try {
    engine.cloudBots.stopAiHacker();
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to stop AI Market Hacker.' });
  }
});

app.post('/api/cloud-bots/ai-hacker/reset', (_req, res) => {
  try {
    engine.cloudBots.resetAiHacker();
    res.json({ cloudBots: engine.cloudBots.getSnapshot() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to reset AI Market Hacker.' });
  }
});

// TpT Fast Every-Tick Independent Engine Endpoints
app.get('/api/tpt/state', (_req, res) => {
  res.json({ tptState: engine.tpt.getSnapshot() });
});

app.put('/api/tpt/config', (req, res) => {
  try {
    const tptState = engine.tpt.updateConfig(req.body?.config ?? req.body ?? {});
    res.json({ tptState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to update TpT configuration.' });
  }
});

app.post('/api/tpt/connect', async (req, res) => {
  try {
    const { token, authMode, accountId, appId } = req.body ?? {};
    const tptState = await engine.tpt.connectWithToken({
      token: String(token ?? ''),
      authMode,
      accountId,
      appId,
    });
    res.json({ tptState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to connect TpT to Deriv API.' });
  }
});

app.post('/api/tpt/connect-host', async (_req, res) => {
  try {
    const tptState = await engine.tpt.connectUsingHostAccount();
    res.json({ tptState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to sync TpT with connected account.' });
  }
});

app.post('/api/tpt/disconnect', async (_req, res) => {
  try {
    const tptState = await engine.tpt.disconnect();
    res.json({ tptState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to disconnect TpT.' });
  }
});

app.post('/api/tpt/start', async (req, res) => {
  try {
    await engine.ensureAccountConnected().catch(() => false);
    const tptState = await engine.tpt.startTrading(req.body?.config);
    res.json({ tptState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to start TpT trading.' });
  }
});

app.post('/api/tpt/stop', (_req, res) => {
  try {
    const tptState = engine.tpt.stopTrading();
    res.json({ tptState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to stop TpT trading.' });
  }
});

app.post('/api/tpt/reset', (_req, res) => {
  try {
    const tptState = engine.tpt.resetSession();
    res.json({ tptState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to reset TpT session.' });
  }
});

// AI.CL Autonomous Strategy Tester & Trader Endpoints
app.get('/api/aicl/state', (_req, res) => {
  res.json({ aiclState: engine.aicl.getSnapshot() });
});

app.put('/api/aicl/config', (req, res) => {
  try {
    const aiclState = engine.aicl.updateConfig(req.body?.config ?? req.body ?? {});
    res.json({ aiclState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to update AI.CL configuration.' });
  }
});

app.post('/api/aicl/start', async (_req, res) => {
  try {
    const aiclState = await engine.aicl.start();
    res.json({ aiclState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to start AI.CL engine.' });
  }
});

app.post('/api/aicl/stop', (_req, res) => {
  try {
    const aiclState = engine.aicl.stop();
    res.json({ aiclState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to stop AI.CL engine.' });
  }
});

app.post('/api/aicl/reset', (_req, res) => {
  try {
    const aiclState = engine.aicl.resetSession();
    res.json({ aiclState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to reset AI.CL session.' });
  }
});

app.post('/api/aicl/calibrate-reset', async (_req, res) => {
  try {
    const aiclState = await engine.aicl.triggerManualDemoResetAndCalibrate();
    res.json({ aiclState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to reset & calibrate demo account.' });
  }
});

app.post('/api/aicl/generate-variants', (_req, res) => {
  try {
    const aiclState = engine.aicl.generateVariants();
    res.json({ aiclState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to generate AI.CL variants.' });
  }
});

app.post('/api/aicl/saved/remove', (req, res) => {
  try {
    const key = typeof req.body?.key === 'string' ? req.body.key : '';
    if (!key) {
      res.status(400).json({ error: 'Strategy key is required.' });
      return;
    }
    const aiclState = engine.aicl.removeSavedBestStrategy(key);
    res.json({ aiclState });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to remove saved strategy.' });
  }
});

app.get('/favicon.ico', (_req, res) => {
  const publicLogo = path.resolve(process.cwd(), 'public/logo.png');
  const distLogo = path.resolve(process.cwd(), 'dist/logo.png');
  const logoPath = fs.existsSync(publicLogo) ? publicLogo : distLogo;
  if (fs.existsSync(logoPath)) {
    res.type('image/png').sendFile(logoPath);
  } else {
    res.status(404).end();
  }
});

async function startServer() {
  const distPath = path.resolve(process.cwd(), 'dist');
  const isProd =
    (process.env.NODE_ENV === 'production' ||
      (process.env.NODE_ENV !== 'development' &&
        process.env.npm_lifecycle_event !== 'dev')) &&
    fs.existsSync(distPath);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OTIVO AI CLOUD server running on http://0.0.0.0:${PORT}`);
  });
}

const handleShutdown = () => {
  try {
    engine.flushPersistence();
  } catch {
    // ignore shutdown flush errors
  }
  process.exit(0);
};
process.on('SIGTERM', handleShutdown);
process.on('SIGINT', handleShutdown);

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
