import { execFileSync, spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { AZAMI_GUNCELLEME } from '#paylasilan/sozlesme/ayarlar.ts';
import { paketBasliginiCoz } from '../sunucu/moduller/ayarlar/disari.ts';
import {
  BIRLESME_BICIMI, COMMIT_LISTESI_DOSYASI, COMMIT_LISTESI_EN_COK, GOC_ADI, NPM_ONBELLEGI, PAKET_UYARI_ORANI, ROBOT_SONUCU_DOSYASI, SUNUCUDA_KURULMAYAN, SURUM_DOSYASI, YAYIN_ETIKETI, commitListesiDosyasi, degisiklikleriAyikla, onbellekListesi, ortakAnahtarMetni,
  paketBoyuDurumu, paketKur, paketTaramasi, platformlariOku, robotSonucuDosyasi, sunucuKurulumu, surumAdi, surumDosyasi, surumNotu, type Kilit, type PaketJson, type Platform,
} from './paket.ts';
import { tarAc, tarOku, type TarGirdisi } from './tar-oku.ts';
import { tarYaz } from './tar-yaz.ts';

// İmzalı güncelleme paketi (.tmip) üretir (kart #886, #1562). Paket HEAD commit'inden çıkar ve npm bağımlılıklarını taşır;
// gizli anahtar depo dışında durur.
// Yayın etiketini yerelde atar ve sürüm notunu paketin yanına yazar (1565 a); push etmez: etiketi Birleştirici gönderir.
const KULLANIM = [
  'Kullanım: npm run paket -- anahtar-uret <gizli.pem>',
  '          npm run paket -- --anahtar <gizli.pem> --cikti <paket.tmip> [--yuk <dosya>] [--surum <ad>] [--not <metin>]',
  '                             [--platform win32-x64] [--klasor <boş klasör>] [--robot <koşu klasörleri>]',
  '  --yuk verilmezse yük HEAD commit\'inin `git archive` çıktısı ve lock dosyasındaki npm paketlerinin önbelleğidir (tar.gz).',
  '  --platform: sunucunun işletim sistemi ve işlemcisi (virgülle birkaç tane); yalnız onun ikilileri taşınır.',
  '  --klasor: yükü ayrıca bu klasöre açar (internetsiz kanala ilk geçiş, kurulum/guncelleme.md).',
  '  --robot: indirilen test robotu koşuları (kosu-<tur> klasörleri); sonucun özeti pakete girer, Testler ekranında görünür.',
  '  Sürüm notu çıktının yanına <çıktı>.notlar.md olarak yazılır; yayın etiketi yerelde atılır, push edilmez.',
].join('\n');

const KOK = fileURLToPath(new URL('../', import.meta.url));

function dur(ileti: string): never {
  console.error(ileti);
  process.exit(1);
}

function git(argumanlar: string[]): string {
  return execFileSync('git', ['-c', 'core.quotePath=false', ...argumanlar], { cwd: KOK, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

const satirlar = (metin: string): string[] => metin.split('\n').map((s) => s.trim()).filter((s) => s !== '');

// Gizli anahtar depoya girmez (kırmızı çizgi): depo içindeki yol reddedilir.
function depoDisi(yol: string): string {
  const tam = resolve(yol);
  const goreli = relative(KOK, tam);
  if (goreli === '' || (!goreli.startsWith('..') && !isAbsolute(goreli))) dur(`Anahtar dosyası depo içinde olamaz: ${tam}`);
  return tam;
}

const npmCli = (): string => {
  const yol = process.env['npm_execpath'];
  if (yol === undefined || yol === '') dur('npm bulunamadı; komutu "npm run paket -- ..." ile çalıştırın.');
  return yol;
};

// cacache içerik yolu: bütünlük değerinin onaltılık özeti iki düzey klasöre bölünür.
function icerikYolu(onbellek: string, butunluk: string): string {
  const [algoritma = '', ozet = ''] = butunluk.split(' ')[0]?.split('-') ?? [];
  const hex = Buffer.from(ozet, 'base64').toString('hex');
  return join(onbellek, '_cacache', 'content-v2', algoritma, hex.slice(0, 2), hex.slice(2, 4), hex.slice(4));
}

function klasorGirdileri(kok: string, onEk: string): TarGirdisi[] {
  const girdiler: TarGirdisi[] = [];
  for (const g of readdirSync(kok, { withFileTypes: true, recursive: true })) {
    const goreli = relative(kok, join(g.parentPath, g.name)).split(/[\\/]/).join('/');
    if (goreli.split('/')[0] === '_logs') continue;
    if (g.isDirectory()) girdiler.push({ yol: `${onEk}/${goreli}`, tur: 'klasor', veri: Buffer.alloc(0) });
    else if (g.isFile()) girdiler.push({ yol: `${onEk}/${goreli}`, tur: 'dosya', veri: readFileSync(join(g.parentPath, g.name)) });
    else dur(`Önbellekte beklenmeyen girdi: ${goreli}`);
  }
  return girdiler.sort((a, b) => (a.yol < b.yol ? -1 : a.yol > b.yol ? 1 : 0));
}

// Robot koşularının özetini koşunun kendi aracı çıkarır; o klasör pakete girmediği için burada yalnız çıktısı okunur.
function robotOku(klasor: string | undefined, commit: string): Buffer | null {
  if (klasor === undefined) {
    console.log('UYARI: robot sonucu verilmedi (--robot); Testler ekranı "bu sürüm için sonuç yok" yazar.');
    return null;
  }
  const { veri, sonuc } = robotSonucuDosyasi(execFileSync(process.execPath, [join(KOK, 'ekran-testleri/benzetim/paket-ozeti.ts'), resolve(klasor)], { cwd: KOK, encoding: 'utf8' }));
  const baska = sonuc.kosular.filter((k) => k.commit === null || !commit.startsWith(k.commit)).map((k) => k.ad);
  if (baska.length > 0) console.log(`UYARI: bu robot koşuları paketin commit'inde yapılmadı, ekranda kendi sürümleriyle görünür: ${baska.join(', ')}`);
  return veri;
}

// Yük: HEAD'in ağacı, sunucuya göre budanmış package.json ve lock, lock'taki npm paketlerinin önbelleği (kart #1562).
// Önbellek bu makinede npm kayıt adresinden toplanır; sunucu internete çıkmaz. Her tarball'ın içeriği lock'taki bütünlük
// değeriyle önbellekte bulunmazsa paket yazılmaz.
function yukKur(
  platformlar: readonly Platform[], kimlik: { commit: string; surum: string; tarih: string }, robot: Buffer | null,
): { yuk: Buffer; tarball: number; onbellekBayt: number; cikan: string[] } {
  const zaman = new Date(kimlik.tarih);
  const agac = tarOku(execFileSync('git', ['archive', '--format=tar.gz', 'HEAD'], { cwd: KOK, maxBuffer: 1024 * 1024 * 1024 }));
  for (const ad of [SURUM_DOSYASI, COMMIT_LISTESI_DOSYASI, ROBOT_SONUCU_DOSYASI]) if (agac.some((g) => g.yol === ad)) dur(`HEAD'de ${ad} var; bu ad paketin kendi kaydına ayrılmıştır.`);
  const commitler = satirlar(git(['rev-list', '-n', String(COMMIT_LISTESI_EN_COK), 'HEAD']));
  const commitListesi = commitListesiDosyasi(kimlik.commit, commitler, git(['rev-parse', '--is-shallow-repository']).trim() === 'true');
  if (commitListesi === null) console.log('UYARI: depo kopyası sığ; pakete commit listesi konmadı. Sorunlar ekranı düzeltmenin bu sürümde olup olmadığını bilemez. Tam liste için: git fetch --unshallow');
  const oku = (yol: string): unknown => {
    const g = agac.find((x) => x.yol === yol);
    if (g === undefined) dur(`HEAD'de ${yol} yok.`);
    return JSON.parse(g.veri.toString('utf8'));
  };
  const { paketJson, kilit, cikan } = sunucuKurulumu(oku('package.json') as PaketJson, oku('package-lock.json') as Kilit, SUNUCUDA_KURULMAYAN);
  const tarballlar = onbellekListesi(kilit, platformlar);
  const onbellek = mkdtempSync(join(tmpdir(), 'tmip-npm-'));
  try {
    for (let i = 0; i < tarballlar.length; i += 100) {
      const adresler = tarballlar.slice(i, i + 100).map((t) => t.adres);
      execFileSync(process.execPath, [npmCli(), 'cache', 'add', ...adresler, '--cache', onbellek], { cwd: onbellek, stdio: ['ignore', 'ignore', 'inherit'] });
      console.log(`npm önbelleği: ${String(Math.min(i + 100, tarballlar.length))}/${String(tarballlar.length)}`);
    }
    const eksik = tarballlar.filter((t) => !existsSync(icerikYolu(onbellek, t.butunluk)));
    if (eksik.length > 0) dur(`Önbellekte lock'taki bütünlükle bulunmayan paket: ${eksik.slice(0, 5).map((t) => t.yol).join(', ')}`);
    const onbellekGirdileri = klasorGirdileri(onbellek, NPM_ONBELLEGI);
    const json = (deger: unknown): Buffer => Buffer.from(`${JSON.stringify(deger, null, 2)}\n`, 'utf8');
    const girdiler = [
      ...agac.map((g) => (g.yol === 'package.json' ? { ...g, veri: json(paketJson) } : g.yol === 'package-lock.json' ? { ...g, veri: json(kilit) } : g)),
      { yol: SURUM_DOSYASI, tur: 'dosya' as const, veri: surumDosyasi(kimlik) },
      ...(commitListesi === null ? [] : [{ yol: COMMIT_LISTESI_DOSYASI, tur: 'dosya' as const, veri: commitListesi }]),
      ...(robot === null ? [] : [{ yol: ROBOT_SONUCU_DOSYASI, tur: 'dosya' as const, veri: robot }]),
      { yol: NPM_ONBELLEGI, tur: 'klasor' as const, veri: Buffer.alloc(0) },
      ...onbellekGirdileri,
    ];
    return {
      yuk: gzipSync(tarYaz(girdiler, zaman)), tarball: tarballlar.length,
      onbellekBayt: onbellekGirdileri.reduce((t, g) => t + g.veri.length, 0), cikan,
    };
  } finally {
    rmSync(onbellek, { recursive: true, force: true });
  }
}

// Açık taraması HEAD'in lock dosyasıyla bu makinede koşar (sunucu internete çıkmaz). npm, açık bulunca sıfırdan farklı çıkış
// kodu verir; sonuç çıkış koduna değil çıktıya göre okunur. Çıktı okunamazsa tarama "yapılamadı" olur, paket durmaz (2163-1 a).
function auditCiktisi(ekler: readonly string[]): string | null {
  const s = spawnSync(process.execPath, [npmCli(), 'audit', '--json', ...ekler], { cwd: KOK, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return s.error === undefined && typeof s.stdout === 'string' && s.stdout.trim() !== '' ? s.stdout : null;
}

function anahtarUret(yol: string): void {
  const hedef = depoDisi(yol);
  if (existsSync(hedef)) dur(`Anahtar dosyası zaten var: ${hedef}`);
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  // 'wx': var olan anahtarın üstüne yazılmaz; eski anahtarla imzalı paketler sahipsiz kalırdı.
  writeFileSync(hedef, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600, flag: 'wx' });
  console.log(`Gizli anahtar: ${hedef}`);
  console.log('Sunucunun .env dosyasına:');
  console.log(`TMIV2_GUNCELLEME_ANAHTARI=${ortakAnahtarMetni(publicKey)}`);
}

interface PaketSecenekleri {
  anahtar: string; cikti: string; yuk: string | undefined; surum: string | undefined; not: string | undefined;
  platform: string; klasor: string | undefined; robot: string | undefined;
}

function paketYap(s: PaketSecenekleri): void {
  if (existsSync(resolve(s.cikti))) dur(`Çıktı dosyası zaten var: ${resolve(s.cikti)}`);
  const notDosyasi = `${resolve(s.cikti)}.notlar.md`;
  if (existsSync(notDosyasi)) dur(`Sürüm notu dosyası zaten var: ${notDosyasi}`);
  if (s.klasor !== undefined && existsSync(resolve(s.klasor)) && readdirSync(resolve(s.klasor)).length > 0) dur(`Klasör boş değil: ${resolve(s.klasor)}`);
  const platformlar = platformlariOku(s.platform);
  if (satirlar(git(['status', '--porcelain', '--untracked-files=no'])).length > 0) dur('Çalışma ağacında commit\'lenmemiş değişiklik var; paket HEAD\'den çıkar.');
  const gizli = createPrivateKey(readFileSync(depoDisi(s.anahtar)));
  const commit = git(['rev-parse', 'HEAD']).trim();
  const tarih = new Date(git(['show', '-s', '--format=%cI', 'HEAD']).trim()).toISOString();
  const etiketler = satirlar(git(['tag', '--list', `${YAYIN_ETIKETI}*`]));
  const surum = s.surum ?? surumAdi(new Date(), etiketler);
  if (etiketler.includes(`${YAYIN_ETIKETI}${surum}`)) dur(`${YAYIN_ETIKETI}${surum} etiketi zaten var.`);
  const gocler = satirlar(git(['ls-tree', '--name-only', 'HEAD', 'sunucu/gocler/']))
    .map((y) => y.slice('sunucu/gocler/'.length))
    .filter((ad) => GOC_ADI.test(ad));
  // Önceki yayın: HEAD'in geçmişindeki en yeni yayın etiketi. Yoksa son 50 birleşme yazılır.
  const onceki = satirlar(git(['tag', '--merged', 'HEAD', '--list', `${YAYIN_ETIKETI}*`, '--sort=-creatordate']))[0] ?? null;
  const aralik = onceki === null ? ['-n', '50', 'HEAD'] : [`${onceki}..HEAD`];
  // --merges konmaz: main'e PR'lar sıkıştırılarak da girer, o commit'ler birleşme değildir.
  const gunluk = git(['log', '--first-parent', `--format=${BIRLESME_BICIMI}`, ...aralik]);
  const degisiklikler = degisiklikleriAyikla(gunluk);
  const oncekiGocler = new Set(onceki === null ? [] : satirlar(git(['ls-tree', '--name-only', onceki, 'sunucu/gocler/']))
    .map((y) => y.slice('sunucu/gocler/'.length)));
  const kurulan = s.yuk === undefined ? yukKur(platformlar, { commit, surum, tarih }, robotOku(s.robot, commit)) : null;
  const yuk = kurulan === null ? readFileSync(resolve(s.yuk ?? '')) : kurulan.yuk;
  const not = s.not === undefined || s.not.trim() === '' ? null : s.not.trim();

  const oncekiYayin = onceki === null ? null : onceki.slice(YAYIN_ETIKETI.length);
  const tarama = paketTaramasi(new Date().toISOString(), auditCiktisi(['--omit=dev']), auditCiktisi([]));
  const paket = paketKur({ surum, commit, tarih, gocler, not, degisiklikler, oncekiYayin, tarama }, yuk, gizli);
  const mb = (bayt: number): string => (bayt / 1048576).toFixed(1);
  const boy = paketBoyuDurumu(paket.length, AZAMI_GUNCELLEME);
  if (boy === 'asti') dur(`Paket ${mb(paket.length)} MB; sunucu en çok ${mb(AZAMI_GUNCELLEME)} MB kabul eder. Paket yazılmadı.`);
  // Sunucunun okuyacağı gibi geri okunur: üretici ile doğrulayıcı ayrışırsa paket yazılmaz.
  const cozum = paketBasliginiCoz(paket, createPublicKey(gizli));
  if ('red' in cozum) dur(`Üretilen paket doğrulanmadı (${cozum.red}); paket yazılmadı.`);
  writeFileSync(resolve(s.cikti), paket, { flag: 'wx' });
  const yeniGocler = gocler.filter((ad) => !oncekiGocler.has(ad));
  writeFileSync(notDosyasi, surumNotu({ surum, commit, tarih, oncekiYayin, yeniGocler, not, gunluk }), { flag: 'wx' });
  // Etiket paketle aynı anda atılır: atılmazsa sonraki paketin değişiklik listesi ve sürüm notu bu yayını da taşır.
  git(['tag', '-a', `${YAYIN_ETIKETI}${surum}`, commit, '-m', `Yayin ${surum}`]);

  console.log(`Paket: ${resolve(s.cikti)} (${paket.length} bayt)`);
  if (boy === 'uyari') {
    console.log(`UYARI: paket ${mb(paket.length)} MB, sunucu sınırının (${mb(AZAMI_GUNCELLEME)} MB) %${String(PAKET_UYARI_ORANI * 100)}'ini aştı.`);
  }
  console.log(`Sürüm ${surum}, commit ${commit.slice(0, 7)}, ${gocler.length} göç, ${degisiklikler.length} değişiklik`
    + (onceki === null ? ' (önceki yayın etiketi yok; son 50 birleşme)' : ` (${onceki} sonrası)`));
  if (kurulan !== null) {
    console.log(`npm: ${String(kurulan.tarball)} paket (${s.platform}), önbellek ${(kurulan.onbellekBayt / 1048576).toFixed(1)} MB; `
      + `sunucuya kurulmayan: ${SUNUCUDA_KURULMAYAN.join(', ')} (${String(kurulan.cikan.length)} lock girdisi)`);
  }
  if (s.klasor !== undefined) {
    console.log(`Yük açıldı: ${resolve(s.klasor)} (${String(tarAc(yuk, resolve(s.klasor)))} dosya)`);
  }
  const sayilar = (x: { kritik: number; yuksek: number; orta: number; dusuk: number }): string =>
    `${String(x.kritik)} kritik, ${String(x.yuksek)} yüksek, ${String(x.orta)} orta, ${String(x.dusuk)} düşük`;
  console.log(tarama.durum === 'tamam'
    ? `Açık taraması: canlı ${sayilar(tarama.canli)}; bütün ağaç ${sayilar(tarama.tum)}`
    : 'Açık taraması YAPILAMADI: paket yazıldı, Güncelleme sekmesinde "Yapılamadı" görünür.');
  console.log(`Sürüm notu: ${notDosyasi} (${String(yeniGocler.length)} yeni göç)`);
  console.log(`Ortak anahtar: ${ortakAnahtarMetni(createPublicKey(gizli))}`);
  console.log(`Yayın etiketi yerelde atıldı: ${YAYIN_ETIKETI}${surum}. Paket kuruma verilince gönderilir:`);
  console.log(`  git push origin ${YAYIN_ETIKETI}${surum}`);
  console.log(`Paket verilmezse etiket silinir: git tag -d ${YAYIN_ETIKETI}${surum}`);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    anahtar: { type: 'string' }, cikti: { type: 'string' }, yuk: { type: 'string' }, surum: { type: 'string' }, not: { type: 'string' },
    platform: { type: 'string', default: 'win32-x64' }, klasor: { type: 'string' }, robot: { type: 'string' },
  },
});

if (positionals[0] === 'anahtar-uret') {
  if (positionals[1] === undefined) dur(KULLANIM);
  anahtarUret(positionals[1]);
} else if (positionals.length > 0 || values.anahtar === undefined || values.cikti === undefined) {
  dur(KULLANIM);
} else {
  paketYap({
    anahtar: values.anahtar, cikti: values.cikti, yuk: values.yuk, surum: values.surum, not: values.not,
    platform: values.platform, klasor: values.klasor, robot: values.robot,
  });
}
