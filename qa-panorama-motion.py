from playwright.sync_api import sync_playwright, expect
import sys,os
url=sys.argv[1].rstrip('/')
with sync_playwright() as p:
 options={'executable_path':os.environ['CHROMIUM']} if 'CHROMIUM' in os.environ else {}
 options['args']=['--enable-unsafe-swiftshader','--use-angle=swiftshader']
 if os.environ.get('QA_PROXY'):
  options['proxy']={'server':os.environ['HTTPS_PROXY']}
 b=p.chromium.launch(**options)
 for w in (390,1440):
  x=b.new_page(viewport={'width':w,'height':850},has_touch=w<500,ignore_https_errors=True)
  errs=[];x.on('pageerror',lambda e:errs.append(str(e)))
  x.goto(url+'/?demo=118')
  d=x.locator('#tourDialog');src=x.locator('#tourSceneSource');place=x.locator('#tourCurrentPoint');n=x.locator('#tourPointNext')
  expect(src).to_have_attribute('data-source','geometry-render',timeout=15000)
  expect(place).to_have_text('Сейчас: Перед домом')
  expect(x.locator('#tourDoorTargets').get_by_role('button',name='Перейти: Прихожая')).to_be_visible()
  for dest in ['Прихожая','Гостиная','Прихожая','Распределительный холл','Спальня 1']:
   n.get_by_role('button',name=dest,exact=True).click()
   expect(d).to_have_attribute('data-moving','true',timeout=7000)
   expect(src).to_have_attribute('data-source','motion')
   expect(place).to_have_text('Сейчас: '+dest,timeout=11000)
   expect(src).to_have_attribute('data-source','geometry-render')
  assert not errs,errs
  assert d.evaluate('e=>e.scrollWidth===e.clientWidth')
  print(w,'true intermediate movement, arrival at all exact rooms, no overflow or errors')
  x.close()
 b.close()
