/* Mantém o preço visível e os dados estruturados alinhados com o catálogo. */
(async function () {
  'use strict';
  const id = location.pathname.split('/').pop().replace(/\.html$/, '');
  if (!/^[a-z0-9-]+$/.test(id)) return;
  const tag = document.getElementById('produto-jsonld');
  if (!tag) return;
  const schema = JSON.parse(tag.textContent);
  const product = schema['@graph'].find(node => node['@type'] === 'Product');
  const elements = document.querySelectorAll('.produto .preco, .barra-fixa b');
  const endpoint = 'https://ycoazbopchjxbmgxnqey.supabase.co/rest/v1/produtos';
  const url = endpoint + '?select=id,preco,sem_estoque,tam,esgotados&id=eq.' + id;
  try {
    const response = await fetch(url, { headers: { apikey: 'sb_publishable_omkx2to9vt-wEAtpVAC_Eg_hToTt9JE' } });
    if (!response.ok) return;
    const rows = await response.json();
    if (!Array.isArray(rows)) return;
    const record = rows[0];
    if (record && (record.id !== id || typeof record.sem_estoque !== 'boolean')) return;
    const price = record && typeof record.preco === 'string' ? record.preco.trim() : '';
    const match = /^R\$\s*(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})$/.exec(price);
    const reais = match ? Number(match[1].replace(/\./g, '')) : 0;
    const normalized = match && (reais > 0 || Number(match[2]) > 0) ? String(reais) + '.' + match[2] : null;
    const sizes = record && Array.isArray(record.tam) ? record.tam : [];
    const sold = new Set(record && Array.isArray(record.esgotados) ? record.esgotados : []);
    const out = record && (record.sem_estoque || (sizes.length > 0 && sizes.every(size => sold.has(size))));
    elements.forEach(element => { element.textContent = !record ? 'Indisponível no momento' : out ? 'Esgotado' : price || 'Consulte'; });
    const precoPrincipal = document.querySelector('.produto .preco');
    if (precoPrincipal && normalized && !out) {
      const aviso = document.createElement('p');
      aviso.className = 'parcelamento-preco';
      aviso.style.cssText = 'color:var(--texto2);font-size:.85rem;line-height:1.4;margin:.2rem 0 1rem';
      const texto = document.createElement('strong');
      texto.textContent = 'Até 6x sem juros no cartão';
      aviso.append(texto, document.createElement('br'), 'Consulte as parcelas disponíveis no checkout do Mercado Pago.');
      precoPrincipal.insertAdjacentElement('afterend', aviso);
    }
    if (product) {
      if (normalized) {
        product.offers = { '@type': 'Offer', url: 'https://demen.com.br/produto/' + id + '.html', priceCurrency: 'BRL', price: normalized, availability: 'https://schema.org/' + (out ? 'OutOfStock' : 'InStock') };
      } else {
        schema['@graph'] = schema['@graph'].filter(node => node !== product);
      }
      tag.textContent = JSON.stringify(schema).replace(/</g, '\\u003c');
    }
  } catch (error) {
    // Mantenha a marcação inicial se a consulta falhar.
  }
})();
