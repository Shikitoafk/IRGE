"""Test local photo try-on using a synthetic PNG; no real lot photo is used."""
import os
import sys
from playwright.sync_api import sync_playwright, expect

launch = {"executable_path": os.environ["CHROMIUM"]} if "CHROMIUM" in os.environ else {}
with sync_playwright() as p:
    browser = p.chromium.launch(**launch)
    for width in (320, 390, 1440):
        page = browser.new_page(viewport={"width": width, "height": 900},
                                has_touch=width < 480, accept_downloads=True)
        errors, photo_requests = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        def route(request_route):
            u = request_route.request.url
            if not u.startswith(("http://127.0.0.1:", "file:", "blob:", "data:")):
                photo_requests.append(u)
                request_route.abort()
            else:
                request_route.continue_()
        page.route("**/*", route)
        page.goto(sys.argv[1])
        description = "Нас четверо, 118 м², 3 спальни, 2 санузла, без котельной."
        def start():
            page.click("#describeOpen")
            page.fill("#houseDescription", description)
            page.click("#describeForm button[type=submit]")
            expect(page.locator("#variants button:not([hidden])")).to_have_count(5)
        start()
        page.click("#siteOpen")
        dialog = page.locator("#siteDialog")
        picker = page.locator("#siteVariant")
        expect(dialog).to_be_visible()
        expect(page.locator("#siteResult")).to_be_hidden()
        # Scenic color bands are just a deterministic stand-in for a photo.
        data = page.evaluate("""() => {
          const c=document.createElement('canvas');c.width=900;c.height=525;
          const x=c.getContext('2d');
          for (const [y,h,color] of [[0,242,'#cedee5'],[242,82,'#788774'],[324,201,'#b4af86']]) {
              x.fillStyle=color;x.fillRect(0,y,c.width,h);
          }
          return Array.from(atob(c.toDataURL().split(',')[1]), x=>x.charCodeAt(0));
        }""")
        image = dict(name="synthetic-lot.png", mimeType="image/png", buffer=bytes(data))
        file_input = page.locator("#siteFile")
        panel_network = []
        def track(request):
            if request.url.startswith(('http:', 'https:')):
                panel_network.append(request.url)
        page.on('request', track)
        file_input.set_input_files(image)
        expect(picker.locator("option")).to_have_count(5)
        expect(page.locator("#siteStatus")).to_contain_text("без повторной загрузки")
        canvas = page.locator("#siteHouse")
        expect(canvas).to_be_visible()
        assert dialog.evaluate("e=>e.scrollWidth===e.clientWidth")
        source = page.locator("#sitePhoto").get_attribute("src")
        first = canvas.evaluate("e=>e.toDataURL()")
        page.locator(".site-adjust summary").click()
        scale = page.locator("#siteScale")
        scale.focus()
        scale.press("ArrowLeft")
        scale_value = scale.input_value()
        first_adjusted = canvas.evaluate("e=>e.toDataURL()")
        assert first != first_adjusted
        picker.select_option("4")
        expect(scale).to_have_value(scale_value)
        assert page.locator("#sitePhoto").get_attribute("src") == source
        assert canvas.evaluate("e=>e.toDataURL()") != first_adjusted
        expect(page.locator("#variants [data-v='0']")).to_have_attribute("aria-pressed", "true")
        with page.expect_download() as download:
            page.click("#siteSave")
        assert download.value.suggested_filename == "IRGE-uchastok-5.png"
        with open(download.value.path(), "rb") as f:
            assert f.read(8) == b"\x89PNG\r\n\x1a\n"
        page.click("#siteUse")
        expect(dialog).to_be_hidden()
        expect(page.locator("#siteOpen")).to_be_focused()
        expect(page.locator("#variants [data-v='4']")).to_have_attribute("aria-pressed", "true")
        page.click("#engineerPreview")
        expect(page.locator("#engineerVariant")).to_have_text("Вариант 5")
        page.keyboard.press("Escape")
        page.click("#siteOpen")
        expect(picker).to_have_value("4")
        assert page.locator("#sitePhoto").get_attribute("src") == source
        if os.environ.get("QA_SCREENSHOTS"):
            dialog.screenshot(path=f"/tmp/irge-site-photo-{width}.png")
        page.click("#siteRemove")
        expect(page.locator("#siteResult")).to_be_hidden()
        expect(file_input).to_be_focused()
        file_input.set_input_files(image)
        expect(canvas).to_be_visible()
        page.remove_listener('request', track)
        assert not panel_network, panel_network
        page.keyboard.press("Escape")
        page.click("#resetProject")
        start()
        page.click("#siteOpen")
        expect(page.locator("#siteResult")).to_be_hidden()
        assert not errors, errors
        assert not photo_requests, photo_requests
        print(width, "photo stays local, every variant uses the same photo, selection and ZIP preview agree, reset clears photo")
        page.close()
