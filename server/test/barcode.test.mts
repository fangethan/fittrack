import { isBarcode, labelToItem, lookupBarcode, LookupError, packGrams, parseProduct, productUrl, type Label } from '../../mobile/src/lib/barcode.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const yoghurt = {
  status: 1,
  product: {
    code: '9300601234567',
    product_name: 'Greek Yoghurt',
    brands: 'Chobani',
    quantity: '150 g',
    nutriments: { 'energy-kcal_100g': 120, proteins_100g: 9, carbohydrates_100g: 10, fat_100g: 4.5 },
  },
};

// Parsing
const l = parseProduct(yoghurt);
assert(l?.name === 'Greek Yoghurt' && l.brand === 'Chobani' && l.kcal_100g === 120, 'kcal label parses');
const kj = parseProduct({ status: 1, product: { ...yoghurt.product, nutriments: { energy_100g: 502, proteins_100g: 9, carbohydrates_100g: 10, fat_100g: 4.5 } } });
assert(kj !== null && Math.abs(kj.kcal_100g - 120) < 0.5, 'kJ-only label converted to kcal (502 kJ -> 120 kcal)');
assert(parseProduct({ status: 1, product: { ...yoghurt.product, nutriments: { 'energy-kcal_100g': 400, proteins_100g: 9, carbohydrates_100g: 10, fat_100g: 4.5 } } }) === null, 'contradictory label (kcal far from macros) rejected');
assert(parseProduct({ status: 1, product: { ...yoghurt.product, nutriments: { 'energy-kcal_100g': 120, proteins_100g: 9, carbohydrates_100g: 10 } } }) === null, 'missing fat rejected');
assert(parseProduct({ status: 0, status_verbose: 'product not found' }) === null, 'status 0 (not found) gives null');
assert(parseProduct(null) === null && parseProduct('x') === null, 'junk gives null');

// Pack sizes
assert(packGrams('150 g') === 150, '"150 g" -> 150');
assert(packGrams('6 x 150 g') === 150, '"6 x 150 g" -> 150');
assert(packGrams('1.25 L') === 1250, '"1.25 L" -> 1250');
assert(packGrams('175mg') === null, '"175mg" -> null');
assert(packGrams(null) === null, 'no quantity -> null');

// Meal items
const item = labelToItem(l as Label);
assert(item.name === 'Chobani Greek Yoghurt', `name is brand + product (${item.name})`);
assert(item.grams === 150 && Math.round(item.calories) === 180, `one 150 g pack = 180 kcal (${item.calories})`);
assert(item.portion === '1 pack (150 g)', `portion "1 pack (150 g)" (${item.portion})`);
assert(Math.abs(item.protein_g - 13.5) < 0.01 && Math.abs(item.fat_g - 6.75) < 0.01, 'macros scaled to the pack');
const loose = labelToItem({ ...(l as Label), quantity: null });
assert(loose.grams === 100 && loose.portion === '100 g' && loose.calories === 120, 'no pack size -> 100 g');
const noBrand = labelToItem({ ...(l as Label), brand: '' });
assert(noBrand.name === 'Greek Yoghurt', 'no brand -> product name only');
const dupBrand = labelToItem({ ...(l as Label), name: 'Chobani Greek Yoghurt' });
assert(dupBrand.name === 'Chobani Greek Yoghurt', 'brand already in the name is not repeated');

// Codes
assert(isBarcode('9300601234567') && isBarcode('12345678'), 'EAN-13 and EAN-8 accepted');
assert(!isBarcode('abc') && !isBarcode('123') && !isBarcode('123456789012345'), 'non-digits, too short, too long rejected');
assert(productUrl('9300601234567') === 'https://world.openfoodfacts.org/api/v2/product/9300601234567.json?fields=code,product_name,brands,quantity,serving_quantity,nutriments', 'product URL');

// Lookup with a fake network
const res = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
let seenHeaders: HeadersInit | undefined;
const found = await lookupBarcode('9300601234567', (_url, init) => { seenHeaders = init?.headers; return res(200, yoghurt); });
assert(found?.name === 'Greek Yoghurt', 'lookup returns the label');
assert(JSON.stringify(seenHeaders).includes('FitTrack'), 'lookup identifies the app (User-Agent)');
assert((await lookupBarcode('9300601234567', () => res(404, { status: 0 }))) === null, '404 -> null (not found)');
let err: unknown = null;
try { await lookupBarcode('9300601234567', () => Promise.reject(new TypeError('Network request failed'))); } catch (e) { err = e; }
assert(err instanceof LookupError, 'network failure -> LookupError');
err = null;
try { await lookupBarcode('9300601234567', () => res(503, {})); } catch (e) { err = e; }
assert(err instanceof LookupError, 'server error (503) -> LookupError');
err = null;
try { await lookupBarcode('abc', () => res(200, yoghurt)); } catch (e) { err = e; }
assert(err instanceof LookupError, 'invalid code -> LookupError, no request');
const company = labelToItem({ ...(l as Label), brand: 'COCA-COLA SERVICES SA/NV', name: 'Coca-Cola Original' });
assert(company.name === 'Coca-Cola Original', `company-style brand whose first word is in the name is dropped (${company.name})`);

// Review fixes
import { expandUpcE, uniqueFoodName } from '../../mobile/src/lib/barcode.ts';
const la = labelToItem({ ...(l as Label), brand: 'La Espanola', name: 'Lasagne' });
assert(la.name === 'La Espanola Lasagne', `brand kept when its first word only appears inside another word (${la.name})`);
assert(expandUpcE('04252614') === '0042100005264', `UPC-E 04252614 expands to 0042100005264 (${expandUpcE('04252614')})`);
assert(expandUpcE('01234505') === '0012000003455', `UPC-E ending 0-2 expands (${expandUpcE('01234505')})`);
assert(expandUpcE('01234565') === '0012345000065', `UPC-E ending 5-9 expands (${expandUpcE('01234565')})`);
assert(expandUpcE('96385074') === null, 'EAN-8 starting 9 is not UPC-E');
assert(expandUpcE('9300601234567') === null, '13-digit code is not UPC-E');
const urls: string[] = [];
const upce = await lookupBarcode('04252614', (url) => { urls.push(String(url)); return url.toString().includes('0042100005264') ? res(200, yoghurt) : res(404, { status: 0 }); });
assert(upce !== null && urls.length === 2, 'UPC-E code retried in expanded form after a 404');
err = null;
try { await lookupBarcode('9300601234567', () => Promise.resolve(new Response('<html>maintenance</html>', { status: 200 }))); } catch (e) { err = e; }
assert(err instanceof LookupError && !/internet/i.test((err as Error).message), `non-JSON answer -> LookupError not blaming the internet (${(err as Error)?.message})`);
const jar = parseProduct({ status: 1, product: { ...yoghurt.product, quantity: '400 g', serving_quantity: 15 } });
assert(jar?.servingGrams === 15, 'serving size parsed');
const jarItem = labelToItem(jar as Label);
assert(jarItem.grams === 15 && jarItem.portion === '1 serving (15 g)', `multi-serve pack defaults to one serving (${jarItem.portion})`);
const pot = labelToItem({ ...(l as Label), servingGrams: 150 });
assert(pot.grams === 150 && pot.portion === '1 pack (150 g)', 'single-serve pack stays one pack');
const looseServing = labelToItem({ ...(l as Label), quantity: null, servingGrams: 30 });
assert(looseServing.grams === 30 && looseServing.portion === '1 serving (30 g)', 'no pack size but a serving -> one serving');
assert(uniqueFoodName('Chobani Greek Yoghurt', 900, []) === 'Chobani Greek Yoghurt', 'name kept when free');
assert(uniqueFoodName('Chobani Greek Yoghurt', 900, ['chobani greek yoghurt']) === 'Chobani Greek Yoghurt (900 g)', 'taken name gets the amount added');
assert(uniqueFoodName('Chobani Greek Yoghurt', 900, ['Chobani Greek Yoghurt', 'Chobani Greek Yoghurt (900 g)']) === 'Chobani Greek Yoghurt (900 g) 2', 'still taken -> numbered');
