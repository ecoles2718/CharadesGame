// Builds pictures/famous-art/*.webp, decks/famous-art.txt and the Met list in
// pictures/CREDITS.md from the Met's Open Access images (CC0).
// Usage, from the repo root (sharp installed outside the repo, curl available):
//   npm i --prefix /tmp/gallery-deps sharp
//   NODE_PATH=/tmp/gallery-deps/node_modules node tools/gallery/art.cjs [download-dir]
// Images: https://storage.googleapis.com/gcs-public-data--met/<objectID>/0.jpg
// Every ID is marked "Is Public Domain" in MetObjects.csv (github.com/metmuseum/openaccess).
const fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync } = require('child_process');
const sharp = require('sharp');
const slug = require('./slug.cjs');

// object ID | card title | artist or culture | date
const LIST = `
436535|Wheat Field with Cypresses|Vincent van Gogh|1889
436532|Self-Portrait with a Straw Hat|Vincent van Gogh|1887
436528|Irises|Vincent van Gogh|1890
437984|La Berceuse|Vincent van Gogh|1889
459123|Madame Roulin and Her Baby|Vincent van Gogh|1888
45434|The Great Wave|Katsushika Hokusai|c. 1830–32
11417|Washington Crossing the Delaware|Emanuel Leutze|1851
436105|The Death of Socrates|Jacques Louis David|1787
436106|Monsieur and Madame Lavoisier|Jacques Louis David|1788
437881|Young Woman with a Water Pitcher|Johannes Vermeer|c. 1662
437878|A Maid Asleep|Johannes Vermeer|c. 1656–57
435809|The Harvesters|Pieter Bruegel the Elder|1565
12127|Madame X|John Singer Sargent|1883–84
438817|The Dance Class|Edgar Degas|1874
437394|Aristotle with a Bust of Homer|Rembrandt|1653
437397|Rembrandt's Self-Portrait|Rembrandt|1660
437869|Juan de Pareja|Velázquez|1650
437654|Circus Sideshow|Georges Seurat|1887–88
438815|Madame Charpentier and Her Children|Auguste Renoir|1878
459112|Two Young Girls at the Piano|Auguste Renoir|1892
439933|The Lute Player|Valentin de Boulogne|c. 1625–26
435844|The Musicians|Caravaggio|1597
436944|The Spanish Singer|Édouard Manet|1860
435702|The Horse Fair|Rosa Bonheur|1852–55
435621|Joan of Arc|Jules Bastien-Lepage|1879
435888|Soap Bubbles|Jean Siméon Chardin|c. 1733–34
436545|The Little Boy in Red|Goya|1787–88
436575|View of Toledo|El Greco|c. 1599–1600
436579|Broken Eggs|Jean-Baptiste Greuze|1756
436622|Merrymakers at Shrovetide|Frans Hals|c. 1616–17
436819|Mäda Primavesi|Gustav Klimt|1912–13
436838|The Fortune-Teller|Georges de La Tour|1630s
436851|Elizabeth Farren|Sir Thomas Lawrence|1790
10159|Fur Traders Descending the Missouri|George Caleb Bingham|1845
10464|At the Seaside|William Merritt Chase|c. 1892
10819|The Champion Single Sculls|Thomas Eakins|1871
11122|The Gulf Stream|Winslow Homer|1899
11145|The Veteran in a New Field|Winslow Homer|1865
467642|The Unicorn in Captivity|South Netherlandish|1495–1505
547802|The Temple of Dendur|Egyptian|by AD 10
544227|William the Hippo|Egyptian|c. 1961–1878 BC
544442|Sphinx of Hatshepsut|Egyptian|c. 1473–1458 BC
544690|Head of Tutankhamun|Egyptian|c. 1328–1318 BC
544118|Egyptian Cat|Egyptian|332–30 BC
322609|Winged Lion with a Human Head|Assyrian|c. 883–859 BC
322585|Striding Lion|Babylonian|c. 604–562 BC
254587|Harp Player|Cycladic|2800–2700 BC
255408|Veiled and Masked Dancer|Greek|3rd–2nd century BC
42178|Female Dancer|Chinese|2nd century BC
313386|Smiling Figure|Veracruz|600–1000
22521|Samurai Armour|Japanese|16th–18th century
22739|Japanese Armour Mask|Myōchin Muneakira|1745
23939|Knight's Armour|Jacob Halder|1586
22860|Lion's Head Helmet|Italian|c. 1475–80
208816|Porcelain Lion|Meissen|c. 1732
501788|The Oldest Surviving Piano|Bartolomeo Cristofori|1720
503008|Stradivarius Violin|Antonio Stradivari|1711
`.trim().split('\n').map(l => l.split('|'));

const root = path.join(__dirname, '../..');
const DARK = 55; // mean brightness, 0-255
const out = path.join(root, 'pictures/famous-art');
const dl = process.argv[2] || path.join(os.tmpdir(), 'gallery-met');

(async () => {
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(dl, { recursive: true });
  for (const [id, title] of LIST) {
    const jpg = path.join(dl, id + '.jpg');
    if (!fs.existsSync(jpg)) execFileSync('curl', ['-sSf', '-o', jpg,
      `https://storage.googleapis.com/gcs-public-data--met/${id}/0.jpg`]);
    const upright = await sharp(jpg).rotate().toBuffer({ resolveWithObject: true });
    // Many photos have a black rim, so a little comes off each side.
    const [w, h] = [upright.info.width, upright.info.height];
    const rim = Math.ceil(Math.max(w, h) * 0.012);
    const small = await sharp(upright.data).extract({ left: rim, top: rim, width: w - 2 * rim, height: h - 2 * rim })
      .resize(960, 640, { fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').png().toBuffer();
    // The darkest paintings are made lighter, or nothing of them can be seen on a phone across a room.
    const { mean } = (await sharp(small).greyscale().stats()).channels[0];
    const png = mean < DARK ? await sharp(small).modulate({ brightness: Math.min(2, DARK / mean) }).png().toBuffer() : small;
    let buf, q = 82, shrink = 1;
    const { width } = await sharp(png).metadata();
    for (;;) {
      buf = await sharp(png).resize(Math.round(width * shrink)).webp({ quality: q, effort: 6 }).toBuffer();
      if (buf.length <= 70000) break;
      if (q > 58) q -= 6; else shrink *= 0.9;
    }
    fs.writeFileSync(path.join(out, slug(title) + '.webp'), buf);
  }
  fs.writeFileSync(path.join(root, 'decks/famous-art.txt'),
    LIST.map(([, t, a, d]) => `${t} | ${a} · ${d}`).join('\n') + '\n');
  const credits = path.join(root, 'pictures/CREDITS.md');
  const rows = LIST.map(([id, t, a]) => `- ${t}, ${a}: https://www.metmuseum.org/art/collection/search/${id}`);
  const text = fs.readFileSync(credits, 'utf8');
  fs.writeFileSync(credits, text.replace(/(<!-- met:start -->\n)[\s\S]*?(<!-- met:end -->)/,
    (_, a, b) => a + rows.join('\n') + '\n' + b));
  console.log(LIST.length, 'works');
})();
