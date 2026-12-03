"""Chromium smoke test for IRGE's shared-scale plan comparison.
Run with: python qa-compare.py http://127.0.0.1:8080
Set CHROMIUM if using a system Chromium instead of Playwright's default.
"""
import os, sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

url=sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8080"
launch={"executable_path": os.environ["CHROMIUM"]} if "CHROMIUM" in os.environ else {}
snaps=os.environ.get("QA_SCREENSHOTS")
description="Нас четверо, 120 м², 3 спальни, 2 санузла, без котельной."

with sync_playwright() as p:
    browser=p.chromium.launch(**launch)
    for width in (1440, 820, 390, 320):
        ctx=browser.new_context(viewport={"width":width,"height":900},has_touch=width<500,
                                reduced_motion="reduce",accept_downloads=True)
        page=ctx.new_page()
        errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.goto(url,wait_until="networkidle")
        expect(page.locator("#welcome")).to_be_visible()
        page.click("#describeOpen")
        page.fill("#houseDescription",description)
        page.click("#describeForm button[type=submit]")
        expect(page.locator("#variants button:not([hidden])")).to_have_count(5)
        expect(page.locator("#drawing")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth===innerWidth")
        assert page.locator("#variants").bounding_box()["y"] < page.locator(".viewport").bounding_box()["y"]
        assert min(b.bounding_box()["width"] for b in page.locator("#variants button:not([hidden])").all()) >= 90
        if width<=900:
            assert page.locator("#variants").evaluate("e=>e.scrollWidth>e.clientWidth")
        page.locator("#compareOpen").focus()
        page.keyboard.press("Enter")
        compare=page.locator("#compareDialog")
        expect(compare).to_be_visible()
        expect(page.locator("#pairLeft")).to_be_focused()
        expect(page.locator("#pairLeft")).to_have_value("0")
        expect(page.locator("#pairRight")).to_have_value("1")
        assert page.locator("#pairRight option[value='0']").evaluate("el=>el.disabled")
        page.select_option("#pairRight","4")
        expect(page.locator("#pairRightHead")).to_have_text("Вариант 5")
        assert page.locator("#pairLeft option[value='4']").evaluate("el=>el.disabled")
        expect(page.locator("#pairPlans svg")).to_have_count(2)
        expect(page.locator("#pairStats tr")).to_have_count(7)
        assert compare.evaluate("(e)=>e.scrollWidth===e.clientWidth")
        page.check("#pairDiff")
        assert page.locator('#pairStats tr[data-different="false"]:visible').count()==0
        page.uncheck("#pairDiff")
        expect(page.locator("#pairStats tr:visible")).to_have_count(7)
        dims=page.evaluate("options.map(p=>[p.width,p.depth])")
        bounds=page.locator("#pairPlans svg").evaluate_all("""ss=>ss.map(s=>{
          const r=[...s.querySelectorAll('rect')].map(e=>['x','y','width','height'].map(k=>+e.getAttribute(k)));
          return [Math.max(...r.map(e=>e[0]+e[2]))-Math.min(...r.map(e=>e[0])),
                  Math.max(...r.map(e=>e[1]+e[3]))-Math.min(...r.map(e=>e[1]))];
        })""")
        for axis in (0,1):
            assert abs(bounds[0][axis]/dims[0][axis]-bounds[1][axis]/dims[4][axis])<.005
        if snaps and width in (390,1440):
            page.screenshot(path=str(Path(snaps)/f"night-pair-{width}.png"))
        page.keyboard.press("Escape")
        expect(compare).not_to_be_visible()
        expect(page.locator("#compareOpen")).to_be_focused()
        page.click("#compareOpen")
        page.select_option("#pairRight","4")
        page.click("#pairUseRight")
        expect(page.locator('[data-v="4"]')).to_have_attribute("aria-pressed","true")
        expect(page.locator('[data-v="4"]')).to_be_focused()
        expect(page.locator("#to2d")).to_have_attribute("aria-pressed","true")
        # Plan selection is restored in a fresh page.
        page.reload(wait_until="networkidle")
        expect(page.locator('[data-v="4"]')).to_have_attribute("aria-pressed","true")
        expect(page.locator('[data-v="4"]')).to_be_visible()
        page.click("#to3d")
        expect(page.locator("#view")).to_be_visible()
        page.click("#tourOpen")
        expect(page.locator("#tourDialog")).to_be_visible()
        page.click("#tourFree")
        expect(page.locator("#tourFree")).to_have_attribute("aria-pressed","true")
        page.keyboard.press("Escape")
        page.click("#siteOpen")
        expect(page.locator("#siteDialog")).to_be_visible()
        page.keyboard.press("Escape")
        page.click("#engineerPreview")
        expect(page.locator("#engineerDialog")).to_be_visible()
        expect(page.locator("#engineerVariant")).to_have_text("Вариант 5")
        with page.expect_download() as download:
            page.click("#engineerPack")
        assert download.value.suggested_filename=="IRGE-plan-5-engineer.zip"
        page.keyboard.press("Escape")
        expect(page.locator("#engineerPreview")).to_be_focused()
        if snaps and width in (390,1440):
            page.evaluate("window.scrollTo(0,0)")
            page.screenshot(path=str(Path(snaps)/f"night-result-{width}.png"))
        assert not errors, errors
        print(f"{width}px: 5 variants; exact shared scale; keyboard and focus; no page/dialog overflow; 2D/3D and plan 5 export")
        ctx.close()
