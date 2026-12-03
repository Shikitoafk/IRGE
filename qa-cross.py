"""Use with the IRGE URL or the offline HTML file URI. Requires Playwright Chromium."""
from playwright.sync_api import sync_playwright,expect
import os,sys
url=sys.argv[1]
launch={"executable_path":os.environ["CHROMIUM"]} if "CHROMIUM" in os.environ else {}
with sync_playwright() as p:
 browser=p.chromium.launch(**launch)
 for w in (1440,390):
  page=browser.new_page(viewport={"width":w,"height":900},has_touch=w==390,accept_downloads=True)
  e=[]
  page.on("pageerror",lambda x:e.append(str(x)))
  page.goto(url)
  page.click("#describeOpen")
  page.fill("#houseDescription","Нас четверо, 118 м², 3 спальни, 2 санузла, без котельной.")
  page.click("#describeForm button[type=submit]")
  expect(page.locator("#variants button:not([hidden])")).to_have_count(5)
  branch=page.locator("#variants button").filter(has_text="Спальни отдельной зоной")
  expect(branch).to_have_count(1)
  branch.click()
  expect(page.locator("#chosenPlanTitle")).to_have_text("Спальни отдельной зоной")
  expect(page.locator("#chosenPlanNote")).to_contain_text("минуя гостиную")
  expect(page.locator("#summary")).to_contain_text("118 м²")
  page.click("#to2d")
  expect(page.locator("#plan svg")).to_contain_text("Прихожая")
  expect(page.locator("#plan svg")).to_contain_text("Распределительный холл")
  assert page.evaluate("window.innerWidth===document.documentElement.scrollWidth")
  if os.environ.get("QA_SCREENSHOTS"): page.screenshot(path=f"/tmp/irge-cross-{w}.png")
  page.click("#compareOpen")
  expect(page.locator("#pairStats")).to_contain_text("Прихожая и коридор")
  page.keyboard.press("Escape")
  page.click("#tourOpen")
  expect(page.locator("#tourCurrentPoint")).to_have_text("Сейчас: Прихожая")
  page.locator("#tourPointNext").get_by_role("button",name="Распределительный холл").click()
  page.locator("#tourPointNext").get_by_role("button",name="Спальня 1").click()
  expect(page.locator("#tourCurrentPoint")).to_have_text("Сейчас: Спальня 1")
  page.click("#tourWalk")
  bed=page.locator("#tourRooms").get_by_role("button",name="Спальня 1")
  bed.click()
  expect(bed).to_have_attribute("aria-pressed","true",timeout=12000)
  page.keyboard.press("Escape")
  downloads=[]
  page.on('download',lambda d:downloads.append(d.suggested_filename))
  page.click("#engineerPreview")
  expect(page.locator("#engineerDialog")).to_be_visible()
  expect(page.locator("#engineerSketch svg")).to_be_visible()
  expect(page.locator("#engineerMetrics")).to_contain_text("118 м²")
  assert not downloads
  assert page.locator("#engineerDialog").evaluate("e=>e.scrollWidth===e.clientWidth")
  if os.environ.get("QA_SCREENSHOTS"): page.screenshot(path=f"/tmp/irge-handoff-{w}.png")
  with page.expect_download() as dl: page.click("#engineerPack")
  import zipfile, json
  with zipfile.ZipFile(dl.value.path()) as z:
   struct=json.loads(z.read(next(n for n in z.namelist() if n.endswith(".json"))))
   assert len(z.namelist())==5 and z.testzip() is None
   assert struct["geometry"]["conceptFootprintSqM"]==118
   assert {r["name"] for r in struct["rooms"]} >= {"Прихожая","Распределительный холл"}
  page.keyboard.press("Escape")
  expect(page.locator("#engineerPreview")).to_be_focused()
  page.reload()
  expect(branch).to_have_attribute("aria-pressed","true")
  assert not e,e
  print(w,"new layout, comparison, tour/walk, engineer export and saved selection passed")
  page.close()
