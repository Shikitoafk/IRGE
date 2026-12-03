"""Browser smoke test; fixture rates are invented, not market data."""
import os, sys
from playwright.sync_api import sync_playwright, expect
url = sys.argv[1]
with sync_playwright() as pw:
 browser = pw.chromium.launch(**({'executable_path':os.environ['CHROMIUM']} if 'CHROMIUM' in os.environ else {}))
 for w in (320,1440):
  ctx=browser.new_context(viewport={'width':w,'height':900},has_touch=w<500)
  ctx.route("**/*",lambda r:r.continue_() if r.request.url.startswith(("http://127.0.0.1:","file:","data:","blob:")) else r.abort())
  page=ctx.new_page(); errors=[]; posts=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('request',lambda r:posts.append(r.post_data or '') if r.method=='POST' else None)
  page.goto(url,wait_until='networkidle')
  page.click('#describeOpen');page.fill('#houseDescription','Нас четверо, площадь 118 м², 3 спальни, 2 санузла, без котельной.')
  page.click('#describeForm button[type=submit]');expect(page.locator('#chatProgress')).to_have_text('Эскиз готов');expect(page.locator('#variants button:not([hidden])')).to_have_count(5)
  areas=page.evaluate('options.map(p=>Math.round(p.width*p.depth*100)/100)')
  assert areas[:2]==[120,120] and 118 in areas,areas
  def opened():
   page.click('#compareOpen');expect(page.locator('#compareDialog')).to_be_visible()
  def closed():
   page.keyboard.press('Escape');expect(page.locator('#compareDialog')).to_be_hidden()
  def ceiling(n):
   page.fill('[name=ceiling]',str(n));page.click('#budgetForm button[type=submit]')
  opened();expect(page.locator('#pairBudget')).to_be_hidden();closed()
  page.click('#costEstimate>summary')
  ceiling(25000000)
  opened();expect(page.locator('#pairBudget')).to_be_hidden();closed()
  page.fill('[name=city]','Условный тестовый регион')
  page.select_option('[name=scope]','warm-shell');page.select_option('[name=material]','brick')
  for k,v in {'materialsLow':120000,'materialsHigh':150000,'laborLow':80000,'laborHigh':100000}.items():
   page.fill(f'[name={k}]',str(v))
  for n,state,label in [(25000000,'overlap','Может выйти за лимит'),(30000000,'within','В пределах лимита'),(23000000,'over','Выше лимита')]:
   ceiling(n);opened()
   expect(page.locator(f'#pairBudget [data-fit={state}]')).to_have_text(label)
   expect(page.locator('#pairBudgetCap')).to_contain_text('Для обоих планов')
   expect(page.locator('#pairBudgetValues')).to_be_hidden()
   expect(page.locator('#pairBudgetSummary strong')).to_have_text('24 000 000–30 000 000 ₸')
   page.check('#pairDiff');expect(page.locator('#pairBudget')).to_be_visible()
   assert page.locator('#compareDialog').evaluate('d=>d.scrollWidth===d.clientWidth')
   closed()
  ceiling(29500000);opened()
  page.select_option('#pairRight',str(areas.index(118)))
  expect(page.locator('#pairBudgetValues [data-fit=within]')).to_be_visible()
  expect(page.locator('#pairBudgetValues [data-fit=overlap]')).to_be_visible()
  expect(page.locator('#pairBudgetSummary')).to_be_hidden()
  assert page.locator('#compareDialog').evaluate('d=>d.scrollWidth===d.clientWidth')
  closed()
  ceiling(23000000)
  page.fill('[name=materialsLow]','121000')
  opened();expect(page.locator('#pairBudget')).to_be_hidden();closed()
  page.reload(wait_until='networkidle')
  opened();expect(page.locator('#pairBudget [data-fit=over]')).to_be_visible();closed()
  if page.locator('#costEstimate').get_attribute('open') is None:
   page.click('#costEstimate>summary')
  page.click('#budgetClear');opened();expect(page.locator('#pairBudget')).to_be_hidden();closed()
  assert not errors,errors
  assert not any('Условный тестовый регион' in s or 'materialsLow' in s for s in posts)
  print(f'{w}px: no estimate, all three cap states, shared range under diff filter, dirty/clear/reload, no overflow/private inputs')
  ctx.close()
