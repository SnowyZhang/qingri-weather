"""生成“晴日”扩展图标（需要 Pillow）。

用法：python scripts/generate-icons.py
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "icons"
OUT.mkdir(exist_ok=True)

SIZE = 1024


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def rounded_mask(size, radius):
    mask = Image.new("L", (size, size), 0)
    rounded_rectangle(ImageDraw.Draw(mask), (0, 0, size - 1, size - 1), radius, 255)
    return mask


def rounded_rectangle(draw, box, radius, fill):
    """Pillow 8.2 之前没有 rounded_rectangle，这里用基本图形拼出一个圆角矩形。"""
    x0, y0, x1, y1 = box
    r = min(radius, (x1 - x0) // 2, (y1 - y0) // 2)
    draw.rectangle((x0 + r, y0, x1 - r, y1), fill=fill)
    draw.rectangle((x0, y0 + r, x1, y1 - r), fill=fill)
    draw.ellipse((x0, y0, x0 + 2 * r, y0 + 2 * r), fill=fill)
    draw.ellipse((x1 - 2 * r, y0, x1, y0 + 2 * r), fill=fill)
    draw.ellipse((x0, y1 - 2 * r, x0 + 2 * r, y1), fill=fill)
    draw.ellipse((x1 - 2 * r, y1 - 2 * r, x1, y1), fill=fill)


def draw_icon():
    # 天空渐变底色 + 圆角轮廓
    top, bottom = (20, 62, 107), (62, 127, 183)
    gradient = Image.new("RGB", (SIZE, SIZE))
    pixels = gradient.load()
    for y in range(SIZE):
        color = lerp(top, bottom, y / (SIZE - 1))
        for x in range(SIZE):
            # 左上到右下的轻微对角渐变
            mix = (x / (SIZE - 1) - 0.5) * 0.16
            pixels[x, y] = tuple(max(0, min(255, round(channel + mix * 80))) for channel in color)
    icon = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    icon.paste(gradient, (0, 0), rounded_mask(SIZE, 232))

    draw = ImageDraw.Draw(icon, "RGBA")
    # 太阳光晕
    glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse((420, 150, 900, 630), fill=(255, 196, 116, 85))
    glow = glow.filter(ImageFilter.GaussianBlur(70))
    icon.alpha_composite(Image.composite(glow, Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0)), rounded_mask(SIZE, 232)))

    # 太阳
    draw.ellipse((586, 250, 850, 514), fill=(255, 208, 123, 255))
    draw.ellipse((628, 292, 730, 394), fill=(255, 225, 164, 255))

    # 云朵：多个圆形与底部圆角矩形的组合
    cloud_color = (252, 249, 240, 255)
    cloud_shadow = (213, 230, 242, 235)
    draw.ellipse((160, 560, 430, 830), fill=cloud_shadow)
    draw.ellipse((282, 456, 654, 828), fill=cloud_color)
    draw.ellipse((500, 510, 826, 836), fill=cloud_color)
    rounded_rectangle(draw, (170, 668, 810, 852), 92, cloud_color)

    # 柔和的下缘阴影
    shade = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    rounded_rectangle(ImageDraw.Draw(shade), (170, 790, 810, 870), 80, (15, 56, 94, 58))
    shade = shade.filter(ImageFilter.GaussianBlur(26))
    clipped = Image.composite(shade, Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0)), rounded_mask(SIZE, 232))
    icon.alpha_composite(clipped)

    # 云朵顶部的一点暖色高光
    draw.ellipse((346, 486, 500, 572), fill=(255, 255, 255, 120))
    return icon


def main():
    icon = draw_icon()
    resample = getattr(getattr(Image, "Resampling", Image), "LANCZOS", Image.LANCZOS if hasattr(Image, "LANCZOS") else Image.ANTIALIAS)
    for size in (16, 32, 48, 128, 256):
        icon.resize((size, size), resample).save(OUT / f"icon{size}.png")
    print("已生成图标：", ", ".join(f"icon{size}.png" for size in (16, 32, 48, 128, 256)))


if __name__ == "__main__":
    main()
