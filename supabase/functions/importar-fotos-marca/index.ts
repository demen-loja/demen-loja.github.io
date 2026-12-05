const ORIGINS = new Set(['https://demen.com.br','https://www.demen.com.br']);
const CK = { host: 'www.calvinklein.com.br', images: ['calvinklein.vteximg.com.br','calvinklein.vtexassets.com'], name: /^calvin klein\b/i };
const RESERVA = { host: 'www.usereserva.com', images: ['lojausereserva.vteximg.com.br','lojausereserva.vtexassets.com'], name: /^reserva$/i };
const BRANDS = new Map([['calvinklein.com.br',CK],[CK.host,CK],['usereserva.com',RESERVA],[RESERVA.host,RESERVA]]);
function source(value) {
  if (typeof value !== 'string' || value.length > 1000) return null;
  try {
    const u = new URL(value.trim());
    const b = BRANDS.get(u.hostname);
    const p = /^\/([a-z0-9_-]{2,250})\/p\/?$/i.exec(u.pathname);
    const ids = [...u.searchParams].filter(([k]) => /^idsku$|^skuid$/i.test(k)).map(([,v])=>v);
    if (!b || !p || u.protocol !== 'https:' || u.port || u.username || u.password || ids.length > 1 || (ids.length && !/^\d{1,14}$/.test(ids[0]))) return null;
    return {b, slug:p[1].toLowerCase(), sku:ids[0] || ''};
  } catch { return null; }
}
function gallery(products, {b,slug,sku}) {
  const exact = Array.isArray(products) ? products.filter(p => p && p.linkText?.toLowerCase() === slug && b.name.test(p.brand)) : [];
  if (exact.length !== 1) return null;
  const p = exact[0];
  const items = Array.isArray(p.items) ? p.items : [];
  const item = sku ? items.find(x => String(x.itemId) === sku) : items.find(x => Array.isArray(x.images) && x.images.length);
  if (!item) return null;
  const urls = new Map();
  for (const img of (Array.isArray(item.images) ? item.images : [])) {
    try {
      const u = new URL(img.imageUrl);
      const m = /^\/arquivos\/ids\/(\d{1,16})\/[A-Za-z0-9_.%(),+-]+\.(?:jpe?g|png|webp)$/i.exec(u.pathname);
      if (m && u.protocol === 'https:' && b.images.includes(u.hostname) && !u.port && !u.username && !u.password) {
        u.hash = ''; const v = u.searchParams.get('v'); u.search = '';
        if (/^\d{1,24}$/.test(v ?? '')) u.searchParams.set('v',v);
        if (!urls.has(m[1])) urls.set(m[1],u.href);
      }
    } catch { /* skip malformed images */ }
    if (urls.size === 8) break;
  }
  return urls.size ? {nome:String(p.productName || '').slice(0,160), referencia:String(p.productReference || '').slice(0,64), fotos:[...urls.values()]} : null;
}
async function limitedJson(stream, max) {
  const reader = stream?.getReader();
  if (!reader) throw Error('no body');
  const dec = new TextDecoder(); let bytes = 0, value = '';
  try {
    while (true) {
      const {done, value:chunk} = await reader.read();
      if (done) break;
      bytes += chunk.length;
      if (bytes > max) { await reader.cancel(); throw Error('too large'); }
      value += dec.decode(chunk,{stream:true});
    }
    return JSON.parse(value + dec.decode());
  } finally { reader.releaseLock(); }
}
Deno.serve(async req => {
  const origin = req.headers.get('Origin') || '';
  const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin'};
  if (ORIGINS.has(origin)) Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info'});
  const reply = (status,data) => new Response(JSON.stringify(data),{status,headers});
  if (origin && !ORIGINS.has(origin)) return reply(403,{erro:'Origem não permitida.'});
  if (req.method === 'OPTIONS') return new Response(null,{status:204,headers});
  if (req.method !== 'POST') return reply(405,{erro:'Método não permitido.'});
  const bearer = req.headers.get('Authorization') || '';
  if (!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(bearer) || bearer.length > 8192) return reply(401,{erro:'Entre no painel novamente.'});
  try {
    const auth = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/rpc/eh_admin', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(5000), body:'{}',
      headers:{apikey:Deno.env.get('SUPABASE_ANON_KEY'),Authorization:bearer,'Content-Type':'application/json'}
    });
    if (auth.status === 401) return reply(401,{erro:'Entre no painel novamente.'});
    if (!auth.ok || (await auth.json()) !== true) return reply(403,{erro:'Entre no painel com o código do autenticador.'});
  } catch { return reply(503,{erro:'Não deu para verificar sua sessão. Tente novamente.'}); }
  let entry;
  try { entry = source((await limitedJson(req.body,4096))?.url); }
  catch { return reply(400,{erro:'Link inválido.'}); }
  if (!entry) return reply(400,{erro:'Cole o link direto de uma peça no site brasileiro da Calvin Klein ou da Reserva.'});
  try {
    const endpoint = new URL('/api/catalog_system/pub/products/search/'+entry.slug+'/p','https://'+entry.b.host);
    const result = await fetch(endpoint, {redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
    if (result.status === 404) return reply(404,{erro:'A marca não encontrou essa peça.'});
    if (!result.ok) throw Error('catalog response');
    const data = gallery(await limitedJson(result.body,2_000_000), entry);
    return data ? reply(200,data) : reply(404,{erro:'Não encontrei fotos para essa versão no site da marca.'});
  } catch { return reply(502,{erro:'A marca não respondeu agora. Tente novamente ou adicione as fotos pelo aparelho.'}); }
});
