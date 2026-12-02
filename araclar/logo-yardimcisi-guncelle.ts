import { spawn } from 'node:child_process';
import { appendFile, cp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import path, { extname, isAbsolute, join, sep, type PlatformPath } from 'node:path';
import { tesisGunu } from '../paylasilan/tesis-zamani.ts';
import { YENILEME_GUNLUGU } from './logo-yardimci-ilk-gecis-tetik.ts';
import { pakettekiOzet, YENILEME_KAYDI, yenilemeKaydiSemasi, type YenilemeKaydi } from '../sunucu/moduller/logo/disari.ts';

// 3314 (Dilim 2 a): güncelleyici paketi uyguladıktan sonra Logo yardımcısını da yeniler. Aynı anda iki yardımcı olmaz (tek Logo
// oturumu, tek lisans): eskisi kendi ucundan kapanır, kapı boşalmadan yenisi açılmaz. Yardımcıyı açan, canlıdaki başlatma betiğidir;
// betik exe yolunu gösterge dosyasından okur (kurulum/logo-yardimcisi.md), yeniden açılışta da yeni exe gelir.
export const GOSTERGE_DOSYASI = 'logo-yardimcisi-guncel.txt';
export const KAPANMA_SURESI_MS = 30_000;
export const ACILMA_SURESI_MS = 60_000;
// Ortamdan gelen kabuk yolu yerine sabit: güncelleyici yalnız Windows'ta koşar ve cmd.exe her zaman PATH'tedir.
const CMD = 'cmd.exe';
// PowerShell PATH'ten değil Windows klasöründen: PATH'e konmuş aynı adlı dosya çalışmasın.
const POWERSHELL = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const BETIK_UZANTILARI = ['.cmd', '.bat', '.ps1'];

// 4111: canlıdaki betik .ps1 olabilir; cmd onu çalıştırmaz, dosya ilişkilendirmesiyle açar. Uzantıya göre kabuk seçilir.
// 4148: PowerShell ayrık (DETACHED_PROCESS, konsolsuz) açılınca betiği koşmadan 0 ile çıkar (Windows CI'da ölçüldü); .ps1 ayrık açılmaz.
// Windows'ta üst süreç kapanınca alt süreç kapanmaz; betiğin Start-Process ile açtığı yardımcı ayrı süreçtir.
export function baslatmaKomutu(betik: string, powershell = POWERSHELL): { komut: string; argumanlar: string[]; ayrik: boolean } {
  if (extname(betik).toLowerCase() === '.ps1') {
    return { komut: powershell, argumanlar: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', betik], ayrik: false };
  }
  return { komut: CMD, argumanlar: ['/d', '/c', betik], ayrik: true };
}

export interface YardimciGuncellemeAyari {
  kurulum: string;
  baslat: string;
  adres: string;
  anahtar: string;
}

type Ortamlar = Readonly<Record<string, string | undefined>>;

// Kurulum klasörü verilmemişse kapalıdır (null): güncelleyici yardımcıya dokunmaz, sürüm uyarısı (Dilim 1) kalır.
export function yardimciGuncellemeAyariOku(env: Ortamlar): YardimciGuncellemeAyari | { hata: string } | null {
  const kurulum = env['TMIV2_LOGO_YARDIMCI_KURULUM']?.trim() ?? '';
  if (kurulum === '') return null;
  const baslat = env['TMIV2_LOGO_YARDIMCI_BASLAT']?.trim() ?? '';
  const adres = env['TMIV2_LOGO_KOPRU_ADRESI']?.trim().replace(/\/+$/, '') ?? '';
  const anahtar = env['TMIV2_LOGO_KOPRU_ANAHTARI']?.trim() ?? '';
  if (!isAbsolute(kurulum)) return { hata: 'TMIV2_LOGO_YARDIMCI_KURULUM mutlak yol olmalı.' };
  if (baslat === '' || !isAbsolute(baslat)) return { hata: 'TMIV2_LOGO_YARDIMCI_BASLAT (yardımcıyı başlatan betiğin mutlak yolu) eksik.' };
  if (!BETIK_UZANTILARI.includes(extname(baslat).toLowerCase())) {
    return { hata: `TMIV2_LOGO_YARDIMCI_BASLAT .cmd, .bat ya da .ps1 olmalı: ${baslat}` };
  }
  if (adres === '' || anahtar === '') return { hata: 'TMIV2_LOGO_KOPRU_ADRESI ve TMIV2_LOGO_KOPRU_ANAHTARI olmadan yardımcı kapatılamaz.' };
  // Yardımcı yalnız aynı makinede dinler (ADR 0017); güncelleyici anahtarı başka adrese göndermez.
  if (!/^http:\/\/127\.0\.0\.1(:\d+)?$/.test(adres)) return { hata: 'TMIV2_LOGO_KOPRU_ADRESI yalnız http://127.0.0.1:<port> olabilir.' };
  return { kurulum, baslat, adres, anahtar };
}

// 4126: gösterge dosyasına yazabilen biri başlatma betiğinin hesabıyla istediği programı açtırmasın. Yalnız
// <kurulum>\logo-yardimcisi-<ad>\cikti\logo-yardimcisi.exe kabul edilir; betik örnekleri (kurulum/logo-yardimcisi.md) aynı deseni uygular.
const YARDIMCI_KLASORU = /^logo-yardimcisi-[0-9A-Za-z.-]+$/i;
export function gostergeExeGecerliMi(kurulum: string, exe: string, p: PlatformPath = path): boolean {
  const ayni = (a: string, b: string) => (p.sep === '\\' ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (!p.isAbsolute(exe) || !p.isAbsolute(kurulum) || !ayni(p.normalize(exe), exe)) return false;
  const [klasor = '', cikti = '', ad = '', ...fazla] = p.relative(kurulum, exe).split(p.sep);
  return fazla.length === 0 && YARDIMCI_KLASORU.test(klasor) && ayni(cikti, 'cikti') && ayni(ad, 'logo-yardimcisi.exe');
}

// Klasör adı sürümden ve özetten: aynı sürüm adı farklı kaynakla yeniden uygulanırsa çalışan klasörün üstüne yazılmaz.
export function yardimciKlasorAdi(surum: string, ozet: string): string {
  return `logo-yardimcisi-${surum.replace(/[^0-9A-Za-z.-]/g, '-')}-${ozet.slice(0, 8)}`;
}

export type YardimciSurumOkumasi = { tur: 'ozet'; ozet: string | null } | { tur: 'ulasilamadi' };

export interface YardimciGuncellemeAdimlari {
  surumOku(): Promise<YardimciSurumOkumasi>;
  hazirla(): Promise<string>;
  gostergeOku(): Promise<string | null>;
  gostergeYaz(exe: string): Promise<void>;
  kapat(): Promise<void>;
  kapiBosMu(): Promise<boolean>;
  baslat(): void;
  bekle(ms: number): Promise<void>;
}

// eskisineDonuldu: yeni yardımcı doğrulanmadı, önceki exe geri açılıp doğrulandı (sonuc 'hata' iken).
export interface YardimciGuncellemeSonucu { sonuc: 'guncel' | 'guncellendi' | 'atlandi' | 'hata'; ileti: string; eskisineDonuldu?: boolean }

async function kosulaKadar(kosul: () => Promise<boolean>, sureMs: number, bekle: (ms: number) => Promise<void>): Promise<boolean> {
  for (let gecen = 0; ; gecen += 1000) {
    if (await kosul()) return true;
    if (gecen >= sureMs) return false;
    await bekle(1000);
  }
}

// Sıra: derle ve test et (geçmezse eskisi çalışır), gösterge dosyası, eskisini kapat, kapı boşalınca yenisini aç, özeti doğrula; doğrulanmazsa gösterge önceki exe'ye döner ve o açılır.
export async function yardimciyiGuncelle(
  paketteki: string | null, a: YardimciGuncellemeAdimlari, sure = { kapanma: KAPANMA_SURESI_MS, acilma: ACILMA_SURESI_MS },
): Promise<YardimciGuncellemeSonucu> {
  if (paketteki === null) return { sonuc: 'atlandi', ileti: 'Paket Logo yardımcısının kaynağını taşımıyor.' };
  const once = await a.surumOku();
  if (once.tur === 'ozet' && once.ozet === paketteki) return { sonuc: 'guncel', ileti: 'Logo yardımcısı zaten bu paketin kaynağından.' };
  let exe: string;
  try {
    exe = await a.hazirla();
  } catch (hata) {
    return { sonuc: 'hata', ileti: `Logo yardımcısı derlenemedi ya da testi geçmedi; eski yardımcı çalışıyor: ${hata instanceof Error ? hata.message : String(hata)}` };
  }
  const onceki = await a.gostergeOku();
  await a.gostergeYaz(exe);
  if (once.tur === 'ozet') {
    await a.kapat().catch(() => undefined);
    if (!(await kosulaKadar(() => a.kapiBosMu(), sure.kapanma, (ms) => a.bekle(ms)))) {
      return { sonuc: 'hata', ileti: `Eski Logo yardımcısı ${String(sure.kapanma / 1000)} sn'de kapanmadı; yenisi açılmadı (iki yardımcı olmaz). Yeni exe hazır, yardımcı yeniden başlayınca o açılır.` };
    }
  } else if (!(await a.kapiBosMu())) {
    return { sonuc: 'hata', ileti: 'Yardımcı kapısı dolu ama sürüm okunamadı; yenisi açılmadı. Yeni exe hazır, yardımcı yeniden başlayınca o açılır.' };
  }
  a.baslat();
  const dogru = await kosulaKadar(async () => {
    const s = await a.surumOku();
    return s.tur === 'ozet' && s.ozet === paketteki;
  }, sure.acilma, (ms) => a.bekle(ms));
  if (dogru) return { sonuc: 'guncellendi', ileti: 'Logo yardımcısı yenilendi.' };
  const neden = `Yeni Logo yardımcısı ${String(sure.acilma / 1000)} sn'de bu paketin sürümünü bildirmedi`;
  const donus = await eskisineDon(onceki, once, a, sure);
  return { sonuc: 'hata', ileti: `${neden}; ${donus.ileti}`, eskisineDonuldu: donus.dondu };
}

// 3314 Risk K1: yeni exe doğrulanmazsa gösterge önceki exe'ye geri yazılır ve o açılır; Logo bağlantısı elle müdahaleye kadar kapalı kalmaz.
async function eskisineDon(
  onceki: string | null, once: YardimciSurumOkumasi, a: YardimciGuncellemeAdimlari, sure: { kapanma: number; acilma: number },
): Promise<{ dondu: boolean; ileti: string }> {
  const olmadi = (ileti: string) => ({ dondu: false, ileti });
  if (onceki === null) {
    return olmadi('gösterge dosyası önceden yoktu (ilk geçiş), eskisine dönülemedi. Yardımcıyı elle başlatın ve günlüğünü kontrol edin (kurulum/logo-yardimcisi.md).');
  }
  await a.gostergeYaz(onceki);
  await a.kapat().catch(() => undefined);
  if (!(await kosulaKadar(() => a.kapiBosMu(), sure.kapanma, (ms) => a.bekle(ms)))) {
    return olmadi(`gösterge eski exe'ye geri yazıldı ama yeni yardımcı ${String(sure.kapanma / 1000)} sn'de kapanmadı; eskisi açılmadı (iki yardımcı olmaz). Yardımcıyı yeniden başlatın.`);
  }
  a.baslat();
  const eskiOzet = once.tur === 'ozet' ? once.ozet : undefined;
  const geldi = await kosulaKadar(async () => {
    const s = await a.surumOku();
    return s.tur === 'ozet' && (eskiOzet === undefined || s.ozet === eskiOzet);
  }, sure.acilma, (ms) => a.bekle(ms));
  return geldi
    ? { dondu: true, ileti: 'eskisine dönüldü; Logo yardımcısı önceki exe ile çalışıyor. Başlatma betiğini ve yardımcı günlüğünü kontrol edin.' }
    : olmadi(`eskisine dönülmeye çalışıldı ama önceki exe de ${String(sure.acilma / 1000)} sn'de cevap vermedi. Yardımcıyı elle başlatın (kurulum/logo-yardimcisi.md).`);
}

function calistir(komut: string, argumanlar: readonly string[], cwd: string): Promise<void> {
  return new Promise((coz, red) => {
    const s = spawn(komut, argumanlar, { cwd, stdio: 'inherit', windowsHide: true });
    s.once('error', red);
    s.once('exit', (kod) => { if (kod === 0) coz(); else red(new Error(`${komut} ${argumanlar.join(' ')} çıkış kodu ${String(kod)}`)); });
  });
}

// Gerçek adımlar (Windows). Kaynak yeni sürüm klasöründeki araclar/logo-yardimcisi'dir; derleme kurulum klasöründe yapılır.
// `ac` yalnız testte verilir: başlatmanın hangi kabukla ve hangi bağımsız değişkenlerle açıldığı ölçülür.
export type AyrikAcici = (komut: string, argumanlar: readonly string[], ayrik: boolean) => void;
const ayrikAc: AyrikAcici = (komut, argumanlar, ayrik) => {
  spawn(komut, argumanlar, { detached: ayrik, stdio: 'ignore', windowsHide: true }).unref();
};

export function yardimciAdimlari(ayar: YardimciGuncellemeAyari, kaynak: string, klasorAdi: string, ac: AyrikAcici = ayrikAc): YardimciGuncellemeAdimlari {
  const url = new URL(ayar.adres);
  const kapi = { host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || '80') };
  const basliklar = { 'X-Api-Key': ayar.anahtar };
  const gostergeOku = async (): Promise<string | null> => {
    const metin = await readFile(join(ayar.kurulum, GOSTERGE_DOSYASI), 'utf8').catch(() => null);
    const exe = metin?.split(/\r?\n/)[0]?.trim() ?? '';
    // Desene uymayan yol yok sayılır: eskisine dönüşte geri yazılıp açılmaz.
    return exe === '' || !gostergeExeGecerliMi(ayar.kurulum, exe) ? null : exe;
  };
  return {
    surumOku: async () => {
      const c = await fetch(`${ayar.adres}/api/version`, { headers: basliklar, signal: AbortSignal.timeout(5000) }).catch(() => null);
      if (c === null) return { tur: 'ulasilamadi' };
      const govde: unknown = c.ok ? await c.json().catch(() => null) : null;
      const ozet = govde !== null && typeof govde === 'object' && typeof (govde as Record<string, unknown>)['kaynakOzeti'] === 'string'
        ? (govde as Record<string, string>)['kaynakOzeti'] ?? null : null;
      return { tur: 'ozet', ozet };
    },
    hazirla: async () => {
      const hedef = join(ayar.kurulum, klasorAdi);
      const calisan = await gostergeOku();
      if (calisan !== null && (calisan === hedef || calisan.startsWith(`${hedef}${sep}`))) {
        throw new Error(`hedef klasör çalışan yardımcının klasörü (${klasorAdi}); silinmedi`);
      }
      const yarim = `${hedef}.yarim`;
      await rm(yarim, { recursive: true, force: true });
      const cikti = join(kaynak, 'cikti');
      await cp(kaynak, yarim, { recursive: true, filter: (y) => y !== cikti && !y.startsWith(`${cikti}${sep}`) });
      await calistir(CMD, ['/d', '/c', 'derle.cmd', 'test'], yarim);
      await rm(hedef, { recursive: true, force: true });
      await rename(yarim, hedef);
      return join(hedef, 'cikti', 'logo-yardimcisi.exe');
    },
    gostergeOku,
    gostergeYaz: async (exe) => {
      if (!gostergeExeGecerliMi(ayar.kurulum, exe)) throw new Error(`gösterge yalnız ${ayar.kurulum} altındaki yardımcı exe'sini taşıyabilir: ${exe}`);
      const yol = join(ayar.kurulum, GOSTERGE_DOSYASI);
      await writeFile(`${yol}.yeni`, `${exe}\r\n`, 'utf8');
      await rename(`${yol}.yeni`, yol);
    },
    kapat: async () => {
      await fetch(`${ayar.adres}/api/kapat`, { method: 'POST', headers: basliklar, signal: AbortSignal.timeout(5000) });
    },
    kapiBosMu: () => new Promise((coz) => {
      const s = connect(kapi);
      s.once('connect', () => { s.destroy(); coz(false); });
      s.once('error', () => { coz(true); });
    }),
    baslat: () => {
      // Kabuksuz değil: betik cmd ya da PowerShell ister. .ps1 yolu Windows CI kabul testinde ölçülür; .cmd ayrık açılır (DOĞRULANMADI: Windows'ta denenmeli).
      const { komut, argumanlar, ayrik } = baslatmaKomutu(ayar.baslat);
      ac(komut, argumanlar, ayrik);
    },
    bekle: (ms) => new Promise((coz) => setTimeout(coz, ms)),
  };
}

// 4148: yenilemeyi iki yol başlatır: yeni sürümün ilk açılışı (araclar/logo-yardimci-acilis.ts) ve 4110'u taşıyan güncelleyicinin paket
// sonrası adımı. İkisi aynı kilitle tek koşar; ikinci gelen kilidi bekler, sonra özet aynı olduğundan bir şey yapmaz. Sonuç güncelleme
// klasöründeki kayda (ekran okur) ve günlüğe yazılır. Başarısız deneme aynı paket için aynı tesis gününde yinelenmez.
export const YENILEME_KILIDI = 'logo-yardimci-yenileme.kilit';
export { YENILEME_GUNLUGU };
// Paket sonrası adım en çok 15 dk koşar (araclar/guncelleyici.ts PAKET_SONRASI_SURESI_MS); daha eski kilit yarıda kalmış koşunundur.
export const KILIT_BAYATLIK_MS = 20 * 60_000;
export const KILIT_BEKLEME_MS = 20 * 60_000;

export interface YenilemeDefteri {
  kayitOku(): Promise<YenilemeKaydi | null>;
  kayitYaz(k: YenilemeKaydi): Promise<void>;
  gunlugeYaz(satir: string): Promise<void>;
  kilitAl(): Promise<boolean>;
  kilitBirak(): Promise<void>;
}

export function yenilemeDefteri(dizin: string, simdi: () => Date = () => new Date()): YenilemeDefteri {
  const kayit = join(dizin, YENILEME_KAYDI);
  const kilit = join(dizin, YENILEME_KILIDI);
  const al = () => writeFile(kilit, `${simdi().toISOString()} ${String(process.pid)}\n`, { flag: 'wx' }).then(() => true, () => false);
  return {
    kayitOku: async () => {
      const metin = await readFile(kayit, 'utf8').catch(() => null);
      if (metin === null) return null;
      try {
        const k = yenilemeKaydiSemasi.safeParse(JSON.parse(metin));
        return k.success ? k.data : null;
      } catch { return null; }
    },
    kayitYaz: async (k) => {
      await writeFile(`${kayit}.yeni`, `${JSON.stringify(k, null, 2)}\n`, 'utf8');
      await rename(`${kayit}.yeni`, kayit);
    },
    gunlugeYaz: (satir) => appendFile(join(dizin, YENILEME_GUNLUGU), `${simdi().toISOString()} ${satir}\n`, 'utf8'),
    kilitAl: async () => {
      if (await al()) return true;
      const b = await stat(kilit).catch(() => null);
      if (b === null || simdi().getTime() - b.mtimeMs <= KILIT_BAYATLIK_MS) return false;
      await rm(kilit, { force: true });
      return al();
    },
    kilitBirak: () => rm(kilit, { force: true }),
  };
}

export function kayitSonucu(s: YardimciGuncellemeSonucu): YenilemeKaydi['sonuc'] {
  if (s.sonuc === 'guncellendi') return 'yenilendi';
  if (s.sonuc === 'guncel' || s.sonuc === 'atlandi') return 'atlandi';
  return s.eskisineDonuldu === true ? 'eskisine-donuldu' : 'hata';
}

export interface TekKosuGirdisi {
  defter: YenilemeDefteri;
  ozet: string | null;
  surum: string;
  simdi: () => Date;
  bekle: (ms: number) => Promise<void>;
  kilitBekleme?: number;
}

// Kilit, gün sınırı ve kayıt. `is` yalnız gün sınırı engellemezse ve kilit alınınca koşar.
export async function tekKosu(g: TekKosuGirdisi, is: () => Promise<YardimciGuncellemeSonucu>): Promise<YardimciGuncellemeSonucu> {
  const yaz = (s: YardimciGuncellemeSonucu) => g.defter.gunlugeYaz(`Logo yardımcısı (${g.surum}): ${s.sonuc}. ${s.ileti}`).catch(() => undefined);
  const onceki = await g.defter.kayitOku();
  if (g.ozet !== null && onceki !== null && onceki.ozet === g.ozet && (onceki.sonuc === 'hata' || onceki.sonuc === 'eskisine-donuldu')
    && tesisGunu(Date.parse(onceki.zaman)) === tesisGunu(g.simdi().getTime())) {
    const s: YardimciGuncellemeSonucu = { sonuc: 'atlandi', ileti: 'Bu paketin yardımcısı bugün denendi ve olmadı; yarın ilk açılışta yeniden denenir.' };
    await yaz(s);
    return s;
  }
  let alindi = await g.defter.kilitAl();
  for (let gecen = 0; !alindi && gecen < (g.kilitBekleme ?? KILIT_BEKLEME_MS); gecen += 5000) {
    await g.bekle(5000);
    alindi = await g.defter.kilitAl();
  }
  if (!alindi) {
    const s: YardimciGuncellemeSonucu = { sonuc: 'atlandi', ileti: 'Başka bir yardımcı yenilemesi sürüyor (kilit dosyası); bu koşu bir şey yapmadı.' };
    await yaz(s);
    return s;
  }
  try {
    const s = await is().catch((hata: unknown): YardimciGuncellemeSonucu => ({ sonuc: 'hata', ileti: hata instanceof Error ? hata.message : String(hata) }));
    await yaz(s);
    // Özet zaten aynıysa ve kayıt bu paketinse kayıt korunur: ekrandaki "yenilendi" zamanı her açılışta ezilmez.
    const son = await g.defter.kayitOku();
    if (!(s.sonuc === 'guncel' && son !== null && son.ozet === g.ozet)) {
      await g.defter.kayitYaz({ zaman: g.simdi().toISOString(), sonuc: kayitSonucu(s), ileti: s.ileti, surum: g.surum === '' ? null : g.surum, ozet: g.ozet })
        .catch(() => undefined);
    }
    return s;
  } finally {
    await g.defter.kilitBirak().catch(() => undefined);
  }
}

type AdimUretici = (ayar: YardimciGuncellemeAyari, kaynak: string, klasorAdi: string) => YardimciGuncellemeAdimlari;

// Yenilemenin kendisi (kayıtsız): ayar, platform, paketteki özet, 3314 sırası. `platform`, `ozet` ve `adimlar` yalnız testte verilir.
export async function yardimciYenile(
  env: Ortamlar, surumKlasoru: string, surum: string, o: { platform?: string; ozet?: string | null; adimlar?: AdimUretici } = {},
): Promise<YardimciGuncellemeSonucu> {
  const ayar = yardimciGuncellemeAyariOku(env);
  if (ayar === null) return { sonuc: 'atlandi', ileti: 'TMIV2_LOGO_YARDIMCI_KURULUM tanımlı değil; Logo yardımcısı güncellenmedi.' };
  if ('hata' in ayar) return { sonuc: 'hata', ileti: ayar.hata };
  if ((o.platform ?? process.platform) !== 'win32') return { sonuc: 'atlandi', ileti: 'Logo yardımcısı yalnız Windows\'ta derlenir.' };
  const kaynak = join(surumKlasoru, 'araclar', 'logo-yardimcisi');
  const ozet = o.ozet !== undefined ? o.ozet : await pakettekiOzet(`${kaynak}${sep}`);
  if (ozet === null) return { sonuc: 'atlandi', ileti: 'Paket Logo yardımcısının kaynağını taşımıyor.' };
  return yardimciyiGuncelle(ozet, (o.adimlar ?? yardimciAdimlari)(ayar, kaynak, yardimciKlasorAdi(surum, ozet)));
}

export const bekle = (ms: number): Promise<void> => new Promise((coz) => setTimeout(coz, ms));

// Güncelleyicinin çağırdığı tek giriş; hiçbir hata paket uygulamasını bozmaz, yalnız günlüğe yazılır. Güncelleme klasörü biliniyorsa
// açılış adımıyla aynı kilit ve kayıt kullanılır (4148).
export async function paketSonrasiYardimci(env: Ortamlar, surumKlasoru: string, surum: string): Promise<YardimciGuncellemeSonucu> {
  const dizin = env['TMIV2_GUNCELLEME_DIZINI']?.trim() ?? '';
  if (dizin === '' || !isAbsolute(dizin)) return yardimciYenile(env, surumKlasoru, surum);
  const ozet = await pakettekiOzet(`${join(surumKlasoru, 'araclar', 'logo-yardimcisi')}${sep}`);
  return tekKosu({ defter: yenilemeDefteri(dizin), ozet, surum, simdi: () => new Date(), bekle }, () => yardimciYenile(env, surumKlasoru, surum, { ozet }));
}
