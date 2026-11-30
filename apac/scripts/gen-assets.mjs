import sharp from "sharp";
import fs from "node:fs";

const SRC = "C:/Users/W3/Desktop/Projetos/WillIAn/ASSETS/WILLIAN.png";
const OUT = "assets";
const CREAM = { r: 0xf6, g: 0xf1, b: 0xde };
const BLACK = { r: 10, g: 10, b: 10 };
const DARK_BG = "#171717";

fs.mkdirSync(OUT, { recursive: true });

const { data, info } = await sharp(SRC)
  .resize(1024, 1024, { kernel: "lanczos3" })
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

const logo = Buffer.alloc(data.length);
for (let i = 0; i < data.length; i += 4) {
  const lum = Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
  logo[i] = CREAM.r;
  logo[i + 1] = CREAM.g;
  logo[i + 2] = CREAM.b;
  logo[i + 3] = lum;
}

const logoPng = await sharp(logo, { raw: { width: info.width, height: info.height, channels: 4 } })
  .png()
  .toBuffer();

await sharp(logoPng).toFile(`${OUT}/logo-transparent.png`);

await sharp(logoPng)
  .resize(640, 640, { fit: "contain", background: { ...CREAM, alpha: 0 } })
  .extend({ top: 192, bottom: 192, left: 192, right: 192, background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .toFile(`${OUT}/icon-foreground.png`);

await sharp({ create: { width: 1024, height: 1024, channels: 4, background: { ...BLACK, alpha: 1 } } })
  .png()
  .toFile(`${OUT}/icon-background.png`);

await sharp({ create: { width: 1024, height: 1024, channels: 4, background: { ...BLACK, alpha: 1 } } })
  .composite([{ input: await sharp(logoPng).resize(900, 900, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).toBuffer() }])
  .png()
  .toFile(`${OUT}/icon.png`);

await sharp({ create: { width: 1024, height: 1024, channels: 4, background: { ...BLACK, alpha: 1 } } })
  .composite([{ input: await sharp(logoPng).resize(700, 700, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).toBuffer(), left: 162, top: 162 }])
  .png()
  .toFile(`${OUT}/icon-only.png`);

const splashLogo = await sharp(logoPng)
  .resize(900, 900, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .toBuffer();

await sharp({ create: { width: 2732, height: 2732, channels: 4, background: DARK_BG } })
  .composite([{ input: splashLogo, left: 916, top: 916 }])
  .png()
  .toFile(`${OUT}/splash.png`);

await sharp({ create: { width: 2732, height: 2732, channels: 4, background: "#000000" } })
  .composite([{ input: splashLogo, left: 916, top: 916 }])
  .png()
  .toFile(`${OUT}/splash-dark.png`);

console.log("assets ok");
