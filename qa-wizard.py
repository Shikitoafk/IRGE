import os
from playwright.sync_api import sync_playwright,expect
from PIL import Image
from io import BytesIO
import sys
with sync_playwright() as p:
 browser=p.chromium.launch(**({'executable_path':os.environ['CHROMIUM']} if 'CHROMIUM' in os.environ else {}))
 for width in [1440,390]:
  page=browser.new_page(viewport={'width':width,'height':844},has_touch=width==390,accept_downloads=True)
  req=[];errors=[]
  page.on('request',lambda r:req.append((r.method,r.url,r.post_data)))
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(sys.argv[1])
  assert page.locator('#welcome').evaluate('el=>el.scrollWidth===el.clientWidth')
  for name in ('Четверо','120 м²','Три','Два','Не нужна'):
   page.locator('#introChoices').get_by_role('button',name=name,exact=True).click()
   page.click('#introNext')
  expect(page.locator('#variants button:not([hidden])')).to_have_count(5)
  expect(page.locator('#drawing')).to_be_visible()
  assert ('3 из базы' in page.locator('#planOrigin').inner_text())
  assert not errors, errors
  if sys.argv[1].startswith('file:'):
   print(width,'offline HTML wizard and five results verified');continue
  req.clear()
  page.click('#siteOpen')
  img=BytesIO(); Image.new('RGB',(640,400),(202,208,165)).save(img,format='PNG')
  page.set_input_files('#siteFile', {'name':'test-plot.png','mimeType':'image/png','buffer':img.getvalue()})
  expect(page.locator('#siteResult')).to_be_visible()
  page.eval_on_selector('#siteX',"""e=>{e.value=60;e.dispatchEvent(new Event('input'));}""")
  with page.expect_download() as dl: page.click('#siteSave')
  assert dl.value.suggested_filename=='IRGE-uchastok-1.png'
  assert not [r for r in req if r[0]=='POST'], req
  page.keyboard.press('Escape')
  page.click('#costEstimate > summary')
  expect(page.locator('#budgetFootprint')).to_be_visible()
  req.clear()
  page.locator('#budgetForm [name=ceiling]').fill('23000000')
  page.locator('#budgetForm [name=city]').fill('Астана')
  page.select_option('[name=scope]','warm-shell')
  page.select_option('[name=material]','gasblock')
  for field,value in [('materialsLow','60000'),('materialsHigh','80000'),('laborLow','30000'),('laborHigh','40000')]:
   page.locator('[name='+field+']').fill(value)
  page.click('#budgetForm button[type=submit]')
  expect(page.locator('#budgetGrandTotal')).to_contain_text('₸')
  assert not [r for r in req if r[0]=='POST']
  assert not errors, errors
  print(width,'5-step wizard, local plot PNG, budget calculation and privacy verified')
  page.close()
