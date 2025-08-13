import sharp from 'sharp';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const src = `${__dirname}/../icons/dobby.svg`;
const sizes = [16, 48, 128];

for (const s of sizes) {
  const out = `${__dirname}/../icons/${s}.png`;
  await sharp(src).resize(s, s).png().toFile(out);
  console.log('✓ icon', s, out);
}
