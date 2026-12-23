// Builds pictures/flags/*.webp and decks/flags.txt from flag-icons (MIT).
// Usage, from the repo root (dependencies installed outside the repo):
//   npm i --prefix /tmp/gallery-deps flag-icons@7.9.0 sharp
//   NODE_PATH=/tmp/gallery-deps/node_modules node tools/gallery/flags.cjs
const fs = require('fs'), path = require('path');
const sharp = require('sharp');
const slug = require('./slug.cjs');

// ISO code | country | capital. Look-alikes are left out on purpose
// (Monaco, Chad, Ivory Coast, Luxembourg, Guinea, Nicaragua).
const LIST = `
gb|United Kingdom|London
gb-eng|England|London
gb-sct|Scotland|Edinburgh
gb-wls|Wales|Cardiff
ie|Ireland|Dublin
fr|France|Paris
de|Germany|Berlin
it|Italy|Rome
es|Spain|Madrid
pt|Portugal|Lisbon
nl|Netherlands|Amsterdam
be|Belgium|Brussels
ch|Switzerland|Bern
at|Austria|Vienna
dk|Denmark|Copenhagen
no|Norway|Oslo
se|Sweden|Stockholm
fi|Finland|Helsinki
is|Iceland|Reykjavik
pl|Poland|Warsaw
cz|Czech Republic|Prague
sk|Slovakia|Bratislava
hu|Hungary|Budapest
ro|Romania|Bucharest
bg|Bulgaria|Sofia
gr|Greece|Athens
hr|Croatia|Zagreb
si|Slovenia|Ljubljana
rs|Serbia|Belgrade
ba|Bosnia and Herzegovina|Sarajevo
al|Albania|Tirana
ee|Estonia|Tallinn
lv|Latvia|Riga
lt|Lithuania|Vilnius
ua|Ukraine|Kyiv
ru|Russia|Moscow
mt|Malta|Valletta
cy|Cyprus|Nicosia
va|Vatican City|Vatican City
tr|Turkey|Ankara
ge|Georgia|Tbilisi
am|Armenia|Yerevan
us|United States|Washington, D.C.
ca|Canada|Ottawa
mx|Mexico|Mexico City
cu|Cuba|Havana
jm|Jamaica|Kingston
bs|Bahamas|Nassau
tt|Trinidad and Tobago|Port of Spain
do|Dominican Republic|Santo Domingo
cr|Costa Rica|San José
pa|Panama|Panama City
gt|Guatemala|Guatemala City
br|Brazil|Brasília
ar|Argentina|Buenos Aires
cl|Chile|Santiago
pe|Peru|Lima
co|Colombia|Bogotá
ve|Venezuela|Caracas
ec|Ecuador|Quito
bo|Bolivia|Sucre
py|Paraguay|Asunción
uy|Uruguay|Montevideo
cn|China|Beijing
jp|Japan|Tokyo
kr|South Korea|Seoul
kp|North Korea|Pyongyang
mn|Mongolia|Ulaanbaatar
in|India|New Delhi
pk|Pakistan|Islamabad
bd|Bangladesh|Dhaka
lk|Sri Lanka|Sri Jayawardenepura Kotte
np|Nepal|Kathmandu
bt|Bhutan|Thimphu
th|Thailand|Bangkok
vn|Vietnam|Hanoi
kh|Cambodia|Phnom Penh
la|Laos|Vientiane
mm|Myanmar|Naypyidaw
my|Malaysia|Kuala Lumpur
sg|Singapore|Singapore
id|Indonesia|Jakarta
ph|Philippines|Manila
kz|Kazakhstan|Astana
ir|Iran|Tehran
iq|Iraq|Baghdad
sa|Saudi Arabia|Riyadh
ae|United Arab Emirates|Abu Dhabi
qa|Qatar|Doha
kw|Kuwait|Kuwait City
jo|Jordan|Amman
lb|Lebanon|Beirut
eg|Egypt|Cairo
ma|Morocco|Rabat
dz|Algeria|Algiers
tn|Tunisia|Tunis
ly|Libya|Tripoli
sd|Sudan|Khartoum
et|Ethiopia|Addis Ababa
so|Somalia|Mogadishu
ke|Kenya|Nairobi
ug|Uganda|Kampala
tz|Tanzania|Dodoma
ng|Nigeria|Abuja
gh|Ghana|Accra
sn|Senegal|Dakar
cm|Cameroon|Yaoundé
ao|Angola|Luanda
mz|Mozambique|Maputo
zm|Zambia|Lusaka
zw|Zimbabwe|Harare
na|Namibia|Windhoek
za|South Africa|Pretoria
mg|Madagascar|Antananarivo
au|Australia|Canberra
nz|New Zealand|Wellington
fj|Fiji|Suva
`.trim().split('\n').map(l => l.split('|'));

const root = path.join(__dirname, '../..');
const src = path.join(path.dirname(require.resolve('flag-icons/package.json')), 'flags/4x3');
const out = path.join(root, 'pictures/flags');

(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const [code, name] of LIST) {
    const png = await sharp(path.join(src, code + '.svg'), { density: 300 })
      .resize(796, 596, { fit: 'fill' }).flatten({ background: '#ffffff' })
      .extend({ top: 2, bottom: 2, left: 2, right: 2, background: '#8a8f94' }).png().toBuffer();
    let buf, q = 90;
    do { buf = await sharp(png).webp({ quality: q, effort: 6 }).toBuffer(); q -= 6; } while (buf.length > 39000);
    fs.writeFileSync(path.join(out, slug(name) + '.webp'), buf);
  }
  fs.writeFileSync(path.join(root, 'decks/flags.txt'), LIST.map(([, n, c]) => `${n} | ${c}`).join('\n') + '\n');
  console.log(LIST.length, 'flags');
})();
