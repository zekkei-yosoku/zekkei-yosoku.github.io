require('./no-open-meteo.cjs');
const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');
const {fixture} = require('./candidate-date-fixture.cjs');

const base = new URL(process.env.RECORD_PLACE_BASE || 'http://127.0.0.1:8992/trial/');
const grants = ['records', 'tower', 'diamond', 'pearl', 'skymap', 'multiscene'];
const building = {query:'文京シビック', name:'文京シビックセンター', latitude:35.707946, longitude:139.752216,
 category:'building', type:'civic', neighbourhood:'春日一丁目'};
const park = {query:'小石川後楽', name:'小石川後楽園', latitude:35.705370, longitude:139.749875,
 category:'leisure', type:'park', neighbourhood:'後楽一丁目'};
const destinations = [building, park];
const street = point => '東京都文京区' + point.neighbourhood;
const movedStreet = '東京都文京区小石川一丁目';
const customName = '春日の撮影位置';

async function check(browser, engine) {
 const context = await browser.newContext({viewport:{width:390,height:844},locale:'ja-JP',hasTouch:true,isMobile:true,colorScheme:'dark'});
 try {
  await context.addInitScript(fixture, grants);
  await context.route('**/*', route => {
   const url = new URL(route.request().url());
   if (url.origin === base.origin) return route.continue();
   if (url.hostname === 'msearch.gsi.go.jp') return route.fulfill({json:[]});
   if (url.hostname === 'nominatim.openstreetmap.org' && url.pathname === '/search') {
    const point = destinations.find(point => point.query === url.searchParams.get('q'));
    return route.fulfill({json:point?[{name:point.name, lat:String(point.latitude), lon:String(point.longitude),
     category:point.category, type:point.type, display_name:[point.name, point.neighbourhood, '文京区', '東京都', '日本'].join(', ')}]:[]});
   }
   if (url.hostname === 'nominatim.openstreetmap.org' && url.pathname === '/reverse') {
    const point = destinations.find(point => Math.abs(Number(url.searchParams.get('lat')) - point.latitude) < 0.00045);
    return route.fulfill({json:{address:{province:'東京都', city:'文京区', neighbourhood:point?.neighbourhood || '小石川一丁目'}}});
   }
   if (/zekkei-api|localhost:8787/.test(url.origin)) return route.fulfill({json:{
    allowed:true,tool:'records',loginId:'date-test',tools:grants,favorites:[],sightings:[],records:[],rev:1,
   }});
   return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(16000);
  await page.goto(new URL('index.html?verify=record-place-name#/records', base).href);
  await page.waitForFunction(() => typeof MyPlacesUI === 'object' && typeof startupSessionReady !== 'undefined');
  await page.evaluate(async () => {
   await startupSessionReady;
   groundAt = async () => 6.8;
   AstroNotesTerrain.groundElevation = async () => 6.8;
   RecordSync.kick = () => {};
   RecordSync.touched = () => {};
   accountSync().queuePush = () => {};
  });

  const record = page.locator('#myPlaceSheet');
  const map = page.locator('#myShapeSheet');
  const address = record.locator('#myPlaceName');
  const name = record.locator('#myNewPlaceName');
  const add = page.getByRole('button', {name:'記録を追加',exact:true});
  const save = record.getByRole('button', {name:'まとめて保存',exact:true});
  async function confirmPoint(expectedAddress) {
   await map.getByRole('button', {name:'この地点にする',exact:true}).click();
   await map.waitFor({state:'hidden'});
   await page.waitForFunction(expected => document.getElementById('myPlaceName').textContent === expected, expectedAddress);
  }
  async function selectPlace(point, {pan=false}={}) {
   await address.click();
   await map.locator('#shapePlaceSearch').fill(point.query);
   await map.locator('#shapePlaceSearchGo').click();
   await map.locator('#shapePlaceResults button').filter({has:page.getByText(point.name,{exact:true})}).click();
   if (pan) {
    const rect = await map.locator('#shapeCanvas').boundingBox();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 128, {steps:8});
    await page.mouse.up();
   }
   await confirmPoint(pan ? movedStreet : street(point));
  }
  const saved = name => page.evaluate(name => store.get('sorami.favorites', []).find(place => place.name === name), name);

  await add.click();
  await selectPlace(building);
  assert.equal(await name.inputValue(), building.name, 'the selected result fills the optional name');
  await selectPlace(building, {pan:true});
  assert.equal(await name.inputValue(), '', 'moving the pin clears an automatic name from the old position');
  await selectPlace(building);
  assert.equal(await name.inputValue(), building.name);
  await name.fill(customName);
  await selectPlace(building, {pan:true});
  assert.equal(await name.inputValue(), customName, 'moving the pin keeps an explicitly edited name');
  await save.click();
  await record.waitFor({state:'hidden'});
  assert.equal((await saved(customName))?.subtitle, movedStreet);

  await add.click();
  await selectPlace(building);
  await save.click();
  await record.waitFor({state:'hidden'});
  const point = await saved(building.name);
  assert.equal(point?.subtitle, street(building), 'the saved location keeps the address separately from its name');
  assert.equal(point?.latitude, building.latitude);
  assert.equal(point?.longitude, building.longitude);

  await add.click();
  await selectPlace(park);
  assert.equal(await name.inputValue(), park.name, 'the selected park also fills the name');
  await address.click();
  await confirmPoint(street(park));
  assert.equal(await name.inputValue(), park.name, 'confirming the same point without a new search keeps its name');
  await save.click();
  await record.waitFor({state:'hidden'});
  assert.equal((await saved(park.name))?.subtitle, street(park));
  assert.deepEqual(errors, []);
  console.log(engine + ': building and park results, reopened and moved pin, manual override and saved addresses passed');
 } finally {
  await context.close();
 }
}

(async () => {
 const requested = (process.env.RECORD_PLACE_ENGINES || 'chrome,webkit').split(',');
 for (const [name, type, options] of [['chrome',chromium,{channel:'chrome'}],['webkit',webkit,{}]]) {
  if (!requested.includes(name)) continue;
  const browser = await type.launch(options);
  try { await check(browser, name); } finally { await browser.close(); }
 }
})().catch(error => { console.error(error); process.exitCode = 1; });
