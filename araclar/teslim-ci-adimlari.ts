import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { ekranModulleri } from './ci-plan.ts';

// Yerelde geçip CI'da kırılan iki adım teslim denemesine (--vt) de girer (3932 a): çekme isteği koruma denetimi ve değişen
// modülün ekran testleri. #2597'de test dosyasındaki tutar CI'da IPv4 deseni sayıldı; #2590'da ekran testinin genişlik
// beklentisi CI'nın örnek verisinde kırıldı. İkisi de --vt'de koşmuyordu.

// Koruma denetimi CI'daki gibi taban commit'in kendi koruma dosyalarıyla koşar (kontrol.yml): yama bu dosyaları değiştirip
// kendi denetimini gevşetemez. Taban dosyaları yoksa (ilk kez eklendikleri yama) ağaçtakiler koşar.
export const KORUMA_DOSYALARI = ['koruma.ts', 'koruma-denetimi.ts', 'koruma-izin.json'] as const;

export interface KorumaSonucu { veri: string[]; korumali: string[]; diger: string[] }

// Denetim değer yazmaz, yalnız tür ve dosya; satırlar aynen VT-SONUC'a geçebilir.
export function korumaCiktisiniAyir(cikti: string): KorumaSonucu {
  const s: KorumaSonucu = { veri: [], korumali: [], diger: [] };
  for (const m of cikti.matchAll(/^::error::(.*)$/gm)) {
    const satir = (m[1] ?? '').trim();
    if (satir.startsWith('Gerçek veri deseni')) s.veri.push(satir);
    else if (satir.startsWith('Korumalı dosya')) s.korumali.push(satir);
    else s.diger.push(satir);
  }
  return s;
}

// Korumalı yol onayı (K3) çekme isteği gövdesindedir ve gövdeyi Birleştirici yazar; denemede gövde yerine DEVIR.md okunur.
// Bu yüzden K3 uyarıdır, gerçek veri deseni (K4) kırmızıdır.
// Denemenin yazdığı satırlar ve sonucu; gerçek veri ya da tanınmayan hata denemeyi kırmızı yapar.
export function korumaSatirlari(k: KorumaSonucu, taban: string): { satirlar: string[]; kirmizi: boolean } {
  const kirmizi = k.veri.length + k.diger.length > 0;
  return {
    kirmizi,
    satirlar: [
      ...[...k.veri, ...k.diger].map((h) => `KIRMIZI koruma denetimi: ${h}`),
      ...k.korumali.map((h) => `UYARI   koruma denetimi: ${h} (çekme isteği gövdesine yazılmalı)`),
      ...(kirmizi ? [] : [`GEÇTİ   koruma denetimi (CI ile aynı, ${taban.slice(0, 7)} tabanının koruma dosyalarıyla)`]),
    ],
  };
}

export function korumaDenetimiKos(agac: string, taban: string, gecici: string, govde: string, ortam: NodeJS.ProcessEnv): KorumaSonucu & { kod: number } {
  const hedef = join(gecici, 'koruma', 'araclar');
  mkdirSync(hedef, { recursive: true });
  let betik = join(agac, 'araclar', 'koruma-denetimi.ts');
  const tabanda = spawnSync('git', ['cat-file', '-e', `${taban}:araclar/koruma-denetimi.ts`], { cwd: agac }).status === 0;
  if (tabanda) {
    for (const f of KORUMA_DOSYALARI) {
      const r = spawnSync('git', ['show', `${taban}:araclar/${f}`], { cwd: agac, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
      if (r.status === 0) writeFileSync(join(hedef, f), r.stdout);
    }
    betik = join(hedef, 'koruma-denetimi.ts');
  }
  const r = spawnSync(process.execPath, [betik, taban], { cwd: agac, env: { ...ortam, GOVDE: govde }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const cikti = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? String(r.error) : ''}`;
  const s = korumaCiktisiniAyir(cikti);
  const kod = r.status ?? 1;
  if (kod !== 0 && s.veri.length + s.korumali.length + s.diger.length === 0) s.diger.push(cikti.trim().split('\n').slice(-3).join(' | ') || 'koruma denetimi koşmadı');
  return { ...s, kod };
}

// Yerelde CI'nın bütün ekran seçimi koşmaz (çekme isteğinde ithal grafiğiyle 50'yi aşabilir, CI altı makineye böler):
// değişen ekran testi, değişen modülün sayfasını açan test ve modül adıyla başlayan test (`<modül>.spec.ts`, `<modül>-*.spec.ts`).
// Sayfa yolu modüle klasör adıyla ya da modülün `rotalar.tsx` kaydıyla bağlanır (`/adim-durumu` uretim-emirleri'nindir; #2590).
// Sayfayı değişkenle açan test (sayfa listesi: erisilebilirlik, sayfalar) listesinde değişen modülün yolu geçiyorsa girer. CI'nın
// her çekme isteğinde koşturduğu, modüle bağlanamayan testlerden yerelde seçilmeyenlerin sayısı uyarıda söylenir. Sınırı aşan seçimde yalnız değişen ekran testleri koşar.
export const EKRAN_SINIRI = 25;
const MODUL_YOLU = /^(?:sunucu\/moduller|istemci\/src\/moduller)\/([a-z][a-z0-9-]*)\//;
const EKRAN_TESTI = /^ekran-testleri\/[^/]+\.spec\.ts$/;

export interface EkranSecimi { dosyalar: string[]; atlanan: number; listeli: number; ortak: string[] }

// Modül dışı arayüz dosyası (ortak bileşen, tasarım değişkeni, kabuk, paylaşılan tanım): yerel seçim onu bir modüle bağlayamaz;
// CI ithal grafiğiyle seçer. Denemede uyarı olarak yazılır (Arayüz bakışı, 3932).
const ORTAK_ARAYUZ = /^(?:istemci\/(?!src\/moduller\/)|paylasilan\/)/;

// Sayfa yolunun ilk parçası -> o yolu kaydeden modüller.
export function rotaHaritasi(rotalar: ReadonlyMap<string, string>): Map<string, Set<string>> {
  const harita = new Map<string, Set<string>>();
  for (const [modul, metin] of rotalar) {
    for (const m of metin.matchAll(/\byol:\s*['`]\/([a-z0-9-]+)/g)) {
      const yol = m[1] ?? '';
      harita.set(yol, (harita.get(yol) ?? new Set()).add(modul));
    }
  }
  return harita;
}

const ACILIS = /\b(?:ac|goto|sayfaAc)\(\s*['`]\/([a-z0-9-]+)/g;
const YOL_YAZISI = /['`]\/([a-z0-9-]+)/g;
const DEGISKENLE_ACILIS = /\b(?:ac|goto|sayfaAc)\(\s*[^'`\s)]/;

export function acilanModuller(icerik: string, istemciModulleri: ReadonlySet<string>, rotalar: ReadonlyMap<string, ReadonlySet<string>>, desen = ACILIS): Set<string> {
  const sonuc = new Set<string>();
  for (const e of icerik.matchAll(desen)) {
    const yol = e[1] ?? '';
    if (istemciModulleri.has(yol)) sonuc.add(yol);
    for (const m of rotalar.get(yol) ?? []) sonuc.add(m);
  }
  return sonuc;
}

export function yerelEkranSecimi(
  degisenler: readonly string[], icerikler: ReadonlyMap<string, string>, istemciModulleri: ReadonlySet<string>,
  rotalar: ReadonlyMap<string, ReadonlySet<string>> = new Map(), sinir = EKRAN_SINIRI,
): EkranSecimi {
  const moduller = new Set(degisenler.map((d) => MODUL_YOLU.exec(d)?.[1]).filter((m): m is string => m !== undefined));
  const degisen = [...icerikler.keys()].filter((t) => degisenler.includes(t));
  let listeli = 0;
  const bagli = [...icerikler].filter(([t, metin]) => {
    if (degisen.includes(t)) return false;
    const ad = posix.basename(t, '.spec.ts');
    if ([...moduller].some((m) => ad === m || ad.startsWith(`${m}-`))) return true;
    if ([...acilanModuller(metin, istemciModulleri, rotalar)].some((m) => moduller.has(m))) return true;
    if (DEGISKENLE_ACILIS.test(metin) && [...acilanModuller(metin, istemciModulleri, rotalar, YOL_YAZISI)].some((m) => moduller.has(m))) return true;
    // CI'nın her çekme isteğinde koşturduğu küme: açılışı modüle bağlanamayan test (ci-plan.ts ekranModulleri null).
    if (ekranModulleri(metin, istemciModulleri) === null) listeli += 1;
    return false;
  }).map(([t]) => t);
  const sirala = (a: string[]): string[] => [...a].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  const ortak = degisenler.filter((d) => ORTAK_ARAYUZ.test(d));
  if (degisen.length + bagli.length > sinir) return { dosyalar: sirala(degisen), atlanan: bagli.length, listeli, ortak };
  return { dosyalar: sirala([...degisen, ...bagli]), atlanan: 0, listeli, ortak };
}

export function ekranSecimiOku(agac: string, degisenler: readonly string[]): EkranSecimi {
  const testler = globSync('ekran-testleri/*.spec.ts', { cwd: agac }).map((d) => d.replaceAll('\\', '/')).filter((d) => EKRAN_TESTI.test(d));
  const icerikler = new Map(testler.map((d) => [d, readFileSync(join(agac, d), 'utf8')]));
  const istemciModulleri = new Set(globSync('istemci/src/moduller/*/', { cwd: agac }).map((d) => posix.basename(d.replaceAll('\\', '/'))));
  const rotalar = new Map([...istemciModulleri].filter((m) => existsSync(join(agac, 'istemci/src/moduller', m, 'rotalar.tsx')))
    .map((m) => [m, readFileSync(join(agac, 'istemci/src/moduller', m, 'rotalar.tsx'), 'utf8')]));
  return yerelEkranSecimi(degisenler, icerikler, istemciModulleri, rotaHaritasi(rotalar));
}

// CI'daki süzgeçle aynı (kontrol.yml ekran işi): dosya adı tam eşleşsin diye nokta kaçırılır, başına yol ayırıcı konur.
export function ekranSuzgeci(dosyalar: readonly string[]): string[] {
  return dosyalar.map((d) => `[\\/]${d.replace(/^ekran-testleri\//, '').replaceAll('.', '\\.')}$`);
}

// CI sırası (kontrol.yml ekran işi): göçlü boş veritabanına örnek veri, derlenmiş istemci, seçilen dosyalar üç genişlikte.
// CI=1 ile Playwright var olan sunucuyu yeniden kullanmaz: yazarın açık 4100/4101 sunucusu yerine klonun sunucusu koşar,
// kapı doluysa adım kırmızı biter.
export function ekranAdimlari(dosyalar: readonly string[]): { ad: string; argv: string[] }[] {
  if (dosyalar.length === 0) return [];
  return [
    { ad: 'örnek veri (npm run ekran:hazirla)', argv: ['node', '--import', './araclar/ortam-yukle.ts', 'ekran-testleri/hazirla.ts'] },
    { ad: 'arkon derlemesi', argv: ['vite', 'build', '--config', 'arkon/vite.config.ts'] },
    { ad: 'istemci derlemesi', argv: ['vite', 'build', '--config', 'istemci/vite.config.ts'] },
    { ad: `ekran testleri (${String(dosyalar.length)} dosya)`, argv: ['playwright', 'test', '-c', 'ekran-testleri', '--grep-invert', '@degisecek', ...ekranSuzgeci(dosyalar)] },
  ];
}

// Geçici klasör denemenin içindedir: ekran testleri hesap parolalarını ve oturumları os.tmpdir()/tmiv2-ekran'a yazar
// (ekran-testleri/yollar.ts); yazarın kendi ekran kurulumu ezilmez, aynı anda koşan iki deneme birbirine karışmaz.
// Her test kendi veritabanı kopyasında koşar (5278): başka testin kaydına dayanan test yazarın denemesinde düşer, pakette değil.
// Tarayıcı yolu ekran-tarayicisi.ts seçimidir; null ise Playwright kendi Chromium'unu açar.
export function ekranOrtami(ortam: NodeJS.ProcessEnv, gecici: string, tarayici: string | null): NodeJS.ProcessEnv {
  return { ...ortam, CI: '1', TMIV2_EKRAN_YALITIM: '1', TMPDIR: gecici, TMP: gecici, TEMP: gecici, ...(tarayici ? { TMIV2_EKRAN_TARAYICI: tarayici } : {}) };
}

export const devirMetni = (klasor: string): string => (existsSync(join(klasor, 'DEVIR.md')) ? readFileSync(join(klasor, 'DEVIR.md'), 'utf8') : '');
