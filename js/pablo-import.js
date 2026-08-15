/* Pablo Cafe menu importer
   Imports the public WooCommerce Store API into the site's Firestore collections.
   Source: https://pablocafe.net/shop/
*/
import { setDocById } from './db.js';

const SOURCE = 'https://pablocafe.net/wp-json/wc/store/v1';
const PAGE_SIZE = 100;
const slugify = (s) => String(s || '').toLowerCase().trim().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'item';
const stripHtml = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const price = (p) => Number(p || 0) / 100;
const categoryId = (name) => `pablo-cat-${slugify(name)}`;
const itemId = (id, name) => `pablo-item-${id || slugify(name)}`;
const modifierId = (productId, name) => `pablo-mod-${productId}-${slugify(name)}`;

async function api(path) {
  const res = await fetch(`${SOURCE}${path}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Pablo API ${res.status}: ${path}`);
  return res.json();
}

async function allProducts() {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const rows = await api(`/products?per_page=${PAGE_SIZE}&page=${page}`);
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return all;
}

async function allCategories() {
  const all = [];
  for (let page = 1; page <= 5; page++) {
    const rows = await api(`/products/categories?per_page=${PAGE_SIZE}&page=${page}`);
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return all;
}

function imageOf(product) {
  return product.images?.[0]?.src || '';
}

function productCategory(product) {
  const cats = product.categories || [];
  return cats.find(c => c && c.name)?.name || 'Uncategorized';
}

function productAttributes(product) {
  return (product.attributes || []).filter(a => a?.name && Array.isArray(a.options) && a.options.length);
}

export async function importPabloMenu({ progress = () => {} } = {}) {
  progress('Reading Pablo categories…');
  const sourceCategories = await allCategories();
  progress(`Found ${sourceCategories.length} Pablo categories.`);

  for (let i = 0; i < sourceCategories.length; i++) {
    const c = sourceCategories[i];
    await setDocById('categories', categoryId(c.name), {
      name: c.name,
      enabled: true,
      order: i,
      image: c.image?.src || '',
      source: 'pablocafe.net',
      sourceCategoryId: c.id
    });
  }

  progress('Reading all Pablo menu items…');
  const products = await allProducts();
  progress(`Found ${products.length} Pablo menu items.`);

  const modifierCache = new Map();
  let written = 0;
  for (const product of products) {
    const mods = [];
    for (const attr of productAttributes(product)) {
      const id = modifierId(product.id, attr.name);
      if (!modifierCache.has(id)) {
        await setDocById('modifiers', id, {
          name: attr.name,
          type: attr.options.length > 1 ? 'single' : 'single',
          required: false,
          options: attr.options.map(name => ({ name: String(name), price: 0 })),
          source: 'pablocafe.net',
          sourceProductId: product.id
        });
        modifierCache.set(id, true);
      }
      mods.push(id);
    }

    const category = productCategory(product);
    await setDocById('menu_items', itemId(product.id, product.name), {
      name: stripHtml(product.name),
      nameAr: '',
      desc: stripHtml(product.short_description || product.description || ''),
      price: price(product.prices?.price),
      category: categoryId(category),
      image: imageOf(product),
      order: written,
      available: product.is_purchasable !== false,
      popular: false,
      isNew: false,
      bestSeller: false,
      featured: false,
      tags: (product.tags || []).map(t => t.name).filter(Boolean),
      modifierIds: mods,
      source: 'pablocafe.net',
      sourceProductId: product.id,
      sourceUrl: product.permalink || 'https://pablocafe.net/shop/'
    });
    written++;
    if (written % 10 === 0 || written === products.length) progress(`Imported ${written}/${products.length} menu items…`);
  }

  // Current public promotion shown on Pablo's site.
  await setDocById('offers', 'pablo-obour-20-off', {
    title: 'Pablo Obour — 20% Off',
    desc: 'Visit Pablo Obour and get 20% off.',
    image: '',
    enabled: true,
    code: '',
    discountType: 'percentage',
    discountValue: 20,
    start: '',
    end: '',
    source: 'pablocafe.net'
  });

  // Public occasions currently listed by Pablo.
  const occasions = [
    ['romantic-dinner', 'Romantic Dinner', 'Live an unforgettable moment'],
    ['birthday-party', 'Birthday Party', 'Make your Birthday unique'],
    ['occasions', 'Occasions', 'We got you covered for all occasions']
  ];
  for (const [id, title, desc] of occasions) {
    await setDocById('occasions', `pablo-${id}`, { title, desc, image: '', source: 'pablocafe.net' });
  }

  progress(`Done — ${sourceCategories.length} categories, ${written} menu items, ${modifierCache.size} modifier groups, 1 offer and ${occasions.length} occasions imported.`);
  return { categories: sourceCategories.length, items: written, modifiers: modifierCache.size, offers: 1, occasions: occasions.length };
}

window.importPabloMenu = async function () {
  const btn = document.getElementById('pabloImportBtn');
  const status = document.getElementById('pabloImportStatus');
  if (btn) btn.disabled = true;
  if (status) status.textContent = 'Starting import…';
  try {
    const result = await importPabloMenu({ progress: msg => { if (status) status.textContent = msg; } });
    if (status) status.textContent = `✓ Imported ${result.items} items, ${result.categories} categories, ${result.modifiers} modifier groups, ${result.offers} offer and ${result.occasions} occasions.`;
    window.__toast?.('Pablo menu import completed');
  } catch (err) {
    console.error('[Pablo importer]', err);
    if (status) status.textContent = `Import failed: ${err.message}`;
    window.__toast?.('Pablo menu import failed');
  } finally {
    if (btn) btn.disabled = false;
  }
};
