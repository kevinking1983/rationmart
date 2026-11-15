"""
cd services/vision && python -m unittest test_reading   (needs fastapi, pillow, numpy, httpx; CI job "vision")

The vision service's logic with fake engines: no model is loaded or downloaded.
"""
import base64
import io
import math
import os
import unittest

from PIL import Image

# The models are not loaded as the service starts (the fakes below stand in for them).
os.environ["VISION_WARM"] = "off"
import app as service  # noqa: E402
from reading import BadImage, clean_text, decode_image, read_result, unit_vector


def png(width=400, height=300):
    buf = io.BytesIO()
    Image.new("RGB", (width, height), (250, 246, 232)).save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode()


def box(x0, y0, x1, y1):
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]


class Reading(unittest.TestCase):
    def test_decode(self):
        img = decode_image("data:image/png;base64," + png(3200, 1000))
        self.assertEqual(max(img.size), 1600, "large photos are scaled down")
        with self.assertRaises(BadImage):
            decode_image("not base64 at all")
        with self.assertRaises(BadImage):
            decode_image("")

    def test_lines(self):
        items = [
            [box(40, 30, 250, 70), "Toor dal", 0.95],
            [box(300, 35, 360, 72), "1 kg", 0.9],          # same written line: joined
            [box(40, 110, 190, 150), "Atta 5 kg", 0.99],
            [box(52, 205, 260, 226), "", 0.0],              # a box the reader could not read
            [box(300, 205, 330, 226), "10", 0.97],
            [box(52, 170, 254, 185), "特鲜装楼", 0.08],       # another script: unread
        ]
        lines = read_result(items, 400, 300)
        self.assertEqual([l["text"] for l in lines], ["Toor dal 1 kg", "Atta 5 kg", "", "10"])
        self.assertEqual(lines[0]["box"], [0.1, 0.1, 0.8, 0.14])
        self.assertGreater(lines[0]["confidence"], 0.9)
        self.assertEqual(len(lines[0]["words"]), 2)
        # The unread word pulls the line's confidence down.
        self.assertLess(lines[3]["confidence"], 0.2)
        self.assertEqual(read_result(None, 10, 10), [])
        self.assertEqual(clean_text("Milk  2 L 牛"), "Milk 2 L")

    def test_unit_vector(self):
        v = unit_vector([3, 4])
        self.assertEqual(v, [0.6, 0.8])
        self.assertAlmostEqual(math.sqrt(sum(x * x for x in unit_vector(range(1, 513)))), 1, places=4)
        with self.assertRaises(ValueError):
            unit_vector([0, 0])


class FakeReader:
    def __call__(self, arr):
        return [[box(10, 10, 200, 40), "Sugar 1 kg", 0.93]], [0.1]


class FakeEmbedder:
    def embed(self, images, batch_size=1):
        yield [1.0] * 512


class Service(unittest.TestCase):
    def setUp(self):
        from fastapi.testclient import TestClient

        service._reader = FakeReader()
        service._embedder = FakeEmbedder()
        self.client = TestClient(service.app)

    def test_endpoints(self):
        self.assertTrue(self.client.get("/health").json()["ok"])
        r = self.client.post("/read", json={"image": png()}).json()
        self.assertEqual((r["width"], r["height"]), (400, 300))
        self.assertEqual(r["lines"][0]["text"], "Sugar 1 kg")
        e = self.client.post("/embed", json={"image": png()}).json()
        self.assertEqual(e["dims"], 512)
        self.assertAlmostEqual(sum(x * x for x in e["vector"]), 1, places=3)
        self.assertEqual(self.client.post("/read", json={"image": "xx"}).status_code, 400)


if __name__ == "__main__":
    unittest.main()
