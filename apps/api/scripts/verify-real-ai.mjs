#!/usr/bin/env node
/**
 * Live check of the configured AI providers through the public API.
 * Needs a running API with real keys (AI_PROVIDER=auto|baseten) and BILLING_MODE=dev.
 * Spends real provider tokens and 1 image from the WaveSpeedAI balance.
 *
 * Usage: API_URL=http://localhost:3001 npm run verify:ai -w @promoai/api
 */
const base = (process.env.API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
const failures = [];

function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

async function req(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

function usageMap(billing) {
  const out = {};
  for (const item of billing.usage.items) out[item.key] = item.used;
  return out;
}

function looksLikeJsonObject(text) {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{')) return false;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

async function main() {
  const healthRes = await req('GET', '/health');
  const health = healthRes.json;
  console.log('Health:', JSON.stringify(health.providers));
  check('health: server is up', healthRes.status === 200 && health.ok === true);
  check('health: Baseten key accepted', health.providers?.baseten?.keyAccepted === true, health.providers?.baseten?.model);
  check('health: WaveSpeedAI key accepted', health.providers?.wavespeed?.keyAccepted === true, health.providers?.wavespeed?.model);

  const reg = await req('POST', '/auth/register', {
    email: `verify-${Date.now()}@test.dev`,
    password: 'check-pass-123',
    name: 'Анна',
    locale: 'ru',
  });
  if (reg.status !== 201) throw new Error(`register failed: ${reg.status} ${JSON.stringify(reg.json)}`);
  const token = reg.json.accessToken;
  await req('PUT', '/business-profile', {
    name: 'Coffee House',
    industry: 'Кофейня',
    description: 'Свежий кофе и завтраки',
    audience: 'Офисные сотрудники рядом',
    tone: 'friendly',
    advantages: ['Свежая обжарка', 'Быстрая доставка'],
    city: 'Москва',
  }, token);

  const before = usageMap((await req('GET', '/billing/me', undefined, token)).json);
  console.log(`Usage before: aiRequests=${before.aiRequests}, imagesPerMonth=${before.imagesPerMonth}`);

  // 1. Text generation (content item) — one AI request.
  let t = Date.now();
  const text = await req('POST', '/content-items/generate', { type: 'post', channel: 'instagram', topic: 'Запуск осеннего меню' }, token);
  check('text: POST /content-items/generate returns 201', text.status === 201, `${((Date.now() - t) / 1000).toFixed(1)}s`);
  if (text.status === 201) {
    console.log(`  title: ${text.json.item.title}`);
    console.log(`  body: ${String(text.json.item.body).replace(/\s+/g, ' ').slice(0, 200)}...`);
  }
  const afterText = usageMap((await req('GET', '/billing/me', undefined, token)).json);
  console.log(`Usage after text: aiRequests=${afterText.aiRequests}, imagesPerMonth=${afterText.imagesPerMonth}`);
  check('billing: aiRequests +1 after text', afterText.aiRequests - before.aiRequests === 1, `${before.aiRequests} -> ${afterText.aiRequests}`);
  check('billing: imagesPerMonth unchanged after text', afterText.imagesPerMonth === before.imagesPerMonth, `${afterText.imagesPerMonth}`);

  // 2. Ad variants (text AI) — one more AI request.
  t = Date.now();
  const ad = await req('POST', '/ad-projects', {
    title: 'Осеннее меню',
    platform: 'instagram',
    goal: 'sales',
    product: 'Тыквенный латте',
    audience: 'Офисные сотрудники',
    offer: '2 по цене 1',
  }, token);
  check('ads: POST /ad-projects returns 201', ad.status === 201, `${((Date.now() - t) / 1000).toFixed(1)}s`);
  if (ad.status !== 201) throw new Error(`ad project failed: ${JSON.stringify(ad.json).slice(0, 500)}`);
  const { project, variants } = ad.json;
  console.log(`  variants: ${variants.length}, first headline: ${variants[0].headline}`);
  const afterAds = usageMap((await req('GET', '/billing/me', undefined, token)).json);
  console.log(`Usage after ad variants: aiRequests=${afterAds.aiRequests}, imagesPerMonth=${afterAds.imagesPerMonth}`);
  check('billing: aiRequests +1 after ad variants', afterAds.aiRequests - afterText.aiRequests === 1, `${afterText.aiRequests} -> ${afterAds.aiRequests}`);

  // 3. Ad image (WaveSpeedAI) — one image.
  t = Date.now();
  const img = await req('POST', `/ad-projects/${project.id}/variants/${variants[0].id}/image`, { variantId: variants[0].id, style: 'photo' }, token);
  check('image: POST variant image returns 200', img.status === 200, `${((Date.now() - t) / 1000).toFixed(1)}s`);
  if (img.status !== 200) throw new Error(`image failed: ${JSON.stringify(img.json).slice(0, 500)}`);
  const imageUrl = img.json.variant.imageUrl;
  console.log(`  image: ${imageUrl}`);
  try {
    const head = await fetch(imageUrl, { headers: { range: 'bytes=0-1023' } });
    check('image: URL is reachable', head.ok && (head.headers.get('content-type') ?? '').startsWith('image/'), `HTTP ${head.status}, ${head.headers.get('content-type')}`);
    await head.arrayBuffer();
  } catch (e) {
    check('image: URL is reachable', false, e.message);
  }
  const afterImage = usageMap((await req('GET', '/billing/me', undefined, token)).json);
  console.log(`Usage after image: aiRequests=${afterImage.aiRequests}, imagesPerMonth=${afterImage.imagesPerMonth}`);
  check('billing: imagesPerMonth +1 after image', afterImage.imagesPerMonth - afterAds.imagesPerMonth === 1, `${afterAds.imagesPerMonth} -> ${afterImage.imagesPerMonth}`);
  check('billing: aiRequests unchanged after image', afterImage.aiRequests === afterAds.aiRequests, `${afterImage.aiRequests}`);

  // 4. Assistant chat — one AI request, plain text answer.
  const conv = await req('POST', '/conversations', {}, token);
  const msg = await req('POST', `/conversations/${conv.json.conversation.id}/messages`, { content: 'Дай одну идею для поста про осенний латте' }, token);
  const reply = msg.json?.assistantMessage?.content ?? '';
  check('assistant: reply returns 200', msg.status === 200, `${reply.length} chars`);
  check('assistant: reply is plain text, not JSON', reply.length > 0 && !looksLikeJsonObject(reply));
  console.log(`  reply: ${reply.replace(/\s+/g, ' ').slice(0, 180)}...`);
  const afterChat = usageMap((await req('GET', '/billing/me', undefined, token)).json);
  console.log(`Usage after chat: aiRequests=${afterChat.aiRequests}, imagesPerMonth=${afterChat.imagesPerMonth}`);
  check('billing: aiRequests +1 after assistant chat', afterChat.aiRequests - afterImage.aiRequests === 1, `${afterImage.aiRequests} -> ${afterChat.aiRequests}`);

  console.log('\nSummary (used counters):');
  console.log(`  aiRequests:     ${before.aiRequests} -> ${afterChat.aiRequests} (+${afterChat.aiRequests - before.aiRequests})`);
  console.log(`  imagesPerMonth: ${before.imagesPerMonth} -> ${afterChat.imagesPerMonth} (+${afterChat.imagesPerMonth - before.imagesPerMonth})`);

  if (failures.length > 0) {
    console.error(`\nFAILED checks (${failures.length}): ${failures.join('; ')}`);
    process.exit(1);
  }
  console.log('\nAll checks passed.');
}

main().catch((e) => {
  console.error('Verification aborted:', e.message);
  process.exit(1);
});
