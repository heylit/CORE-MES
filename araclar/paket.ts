import { createHash, sign, type KeyObject } from 'node:crypto';
import type { PaketTaramaSayilari, PaketTaramasi } from '#paylasilan/sozlesme/ayarlar.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { RobotSonucuDosyasi } from '#paylasilan/sozlesme/robot-sonucu.ts';
import { COMMIT_LISTESI_DOSYASI, ROBOT_SONUCU_DOSYASI, robotSonucuCoz } from '../sunucu/moduller/saglik/disari.ts';
import { AZAMI_DEGISIKLIK, AZAMI_DEGISIKLIK_METNI, PAKET_IMLECI } from '../sunucu/moduller/ayarlar/disari.ts';

// Güncelleme paketinin üretici yarısı (kart #886): biçim ve sınırlar doğrulayan kodla aynı kaynaktan gelir.
export const YAYIN_ETIKETI = 'yayin/';
export const GOC_ADI = /^[0-9]{14}_[a-z0-9_]+\.sql$/;
// git log --format değeri: kayıt ayırıcı 0x1e, alan ayırıcı 0x1f; alanlar konu, gövde, kısa commit.
export const BIRLESME_BICIMI = '%s%x1f%b%x1f%h%x1e';

// Sürüm adı tesis gününden çıkar: aynı gün ikinci yayın -2 olur. Etiketler `yayin/` önekiyle verilir.
export function surumAdi(an: Date, etiketler: readonly string[]): string {
  const gun = tesisGunu(an).replaceAll('-', '.');
  const onek = `${YAYIN_ETIKETI}${gun}-`;
  const siralar = etiketler
    .filter((e) => e.startsWith(onek))
    .map((e) => Number(e.slice(onek.length)))
    .filter((n) => Number.isInteger(n) && n > 0);
  return `${gun}-${Math.max(0, ...siralar) + 1}`;
}

function kirp(metin: string): string {
  return metin.length > AZAMI_DEGISIKLIK_METNI ? `${metin.slice(0, AZAMI_DEGISIKLIK_METNI - 1)}…` : metin;
}

export interface Birlesme { kimlik: string; baslik: string }

// main'in birinci ebeveyn zincirindeki her commit bir değişikliktir: PR birleşme commit'i (başlık gövdede), sıkıştırılmış PR
// (`Başlık (#123)`) ya da toplu birleşmede tek tek giren kart commit'i (PR numarası yok, kimlik kısa commit). Dal içi
// birleşmeler (`Merge #840 into batch`, `Merge branch ...`) değişiklik değildir.
const DAL_ICI_BIRLESME = /^Merge (branch |remote-tracking branch |tag |commit |#\d+ into )/;

export function birlesmeleriAyikla(gunluk: string): Birlesme[] {
  const birlesmeler: Birlesme[] = [];
  for (const kayit of gunluk.split('\x1e')) {
    const [hamKonu = '', govde = '', hamSha = ''] = kayit.split('\x1f');
    const konu = hamKonu.trim();
    const sha = hamSha.trim();
    const pr = /^Merge pull request #(\d+) /.exec(konu);
    if (pr !== null) {
      birlesmeler.push({ kimlik: `#${pr[1] ?? ''}`, baslik: govde.trim().split('\n')[0]?.trim() ?? '' });
      continue;
    }
    if (konu === '' || DAL_ICI_BIRLESME.test(konu)) continue;
    const sikistirilmis = /^(.*\S)\s+\(#(\d+)\)$/.exec(konu);
    if (sikistirilmis !== null) birlesmeler.push({ kimlik: `#${sikistirilmis[2] ?? ''}`, baslik: sikistirilmis[1] ?? '' });
    else if (sha !== '') birlesmeler.push({ kimlik: sha, baslik: konu });
  }
  return birlesmeler;
}

const birlesmeSatiri = (b: Birlesme): string => (b.baslik === '' ? b.kimlik : `${b.kimlik}: ${b.baslik}`);

// Paket bildirimindeki liste sunucunun sınırlarına kırpılır; tam liste sürüm notundadır.
export function degisiklikleriAyikla(gunluk: string): string[] {
  const satirlar = birlesmeleriAyikla(gunluk).map((b) => kirp(birlesmeSatiri(b)));
  if (satirlar.length <= AZAMI_DEGISIKLIK) return satirlar;
  const kalan = satirlar.length - (AZAMI_DEGISIKLIK - 1);
  return [...satirlar.slice(0, AZAMI_DEGISIKLIK - 1), `ve ${kalan} değişiklik daha`];
}

export interface PaketGirdisi {
  surum: string;
  commit: string;
  tarih: string;
  gocler: readonly string[];
  not: string | null;
  degisiklikler: readonly string[];
  // degisiklikler'in başladığı yayın (YAYIN_ETIKETI öneksiz); ilk yayında null. Sunucu çalışan sürümle karşılaştırıp atlanan yayını söyler.
  oncekiYayin: string | null;
  // Paket hazırlanırken alınan açık taraması; null yalnız 2163'ten önceki paketlerde olur.
  tarama: PaketTaramasi | null;
}

// `npm audit --json` çıktısından seviye sayıları. Okunamayan çıktı null'dur: sayı uydurulmaz, tarama "yapılamadı" olur.
// Yalnız sayılar alınır; paket ve açık adı bildirime girmez (depo açık, 2160).
export function taramaSayilari(cikti: string | null): PaketTaramaSayilari | null {
  if (cikti === null) return null;
  let veri: unknown;
  try {
    veri = JSON.parse(cikti);
  } catch {
    return null;
  }
  const s = (veri as { metadata?: { vulnerabilities?: Record<string, unknown> } } | null)?.metadata?.vulnerabilities;
  if (s === undefined || s === null) return null;
  const al = (ad: string): number | null => {
    const d = s[ad];
    return typeof d === 'number' && Number.isInteger(d) && d >= 0 ? d : null;
  };
  const [kritik, yuksek, orta, dusuk] = [al('critical'), al('high'), al('moderate'), al('low')];
  if (kritik === null || yuksek === null || orta === null || dusuk === null) return null;
  return { kritik, yuksek, orta, dusuk };
}

// Taramalardan biri okunamazsa paket yine yazılır, tarama "yapılamadı" olarak görünür (2163-1 a): kayıt sunucusundaki geçici bir
// kesinti acil düzeltme paketini durdurmasın.
export function paketTaramasi(zaman: string, canli: string | null, tum: string | null): PaketTaramasi {
  const c = taramaSayilari(canli);
  const t = taramaSayilari(tum);
  return c === null || t === null ? { durum: 'yapilamadi', zaman } : { durum: 'tamam', zaman, canli: c, tum: t };
}

// PR başlığının sonundaki parantezde kart numarası beklenir (1565 b): sürüm notundaki satır karta böyle bağlanır.
export const KART_NO_BASLIKTA = /\((?:[^()]*\D)?\d{3,5}(?:\D[^()]*)?\)\s*$/;

export function kartNoVarMi(baslik: string): boolean {
  return KART_NO_BASLIKTA.test(baslik.trim());
}

export interface SurumNotuGirdisi {
  surum: string;
  commit: string;
  tarih: string;
  oncekiYayin: string | null;
  yeniGocler: readonly string[];
  not: string | null;
  gunluk: string;
}

// Paketle aynı anda yazılan sürüm notu: bildirimdeki kırpılmış liste yerine bütün birleşmeler ve yalnız bu yayınla gelen
// göçler. Kurumdaki kişi elle adımı (`not`) ve göç sayısını kesinti öncesi buradan okur.
export function surumNotu(g: SurumNotuGirdisi): string {
  const birlesmeler = birlesmeleriAyikla(g.gunluk);
  const satirlar = [
    `# Yayın ${g.surum}`,
    '',
    `- Commit: ${g.commit}`,
    `- Tarih: ${g.tarih}`,
    `- Önceki yayın: ${g.oncekiYayin ?? 'yok (son 50 birleşme)'}`,
    '',
    '## Elle adım',
    '',
    g.not ?? 'Yok.',
    '',
    `## Göçler (${String(g.yeniGocler.length)})`,
    '',
    ...(g.yeniGocler.length === 0 ? ['Yok.'] : g.yeniGocler.map((ad) => `- ${ad}`)),
    '',
    `## Değişiklikler (${String(birlesmeler.length)})`,
    '',
    ...(birlesmeler.length === 0 ? ['Yok.'] : birlesmeler.map((b) => `- ${birlesmeSatiri(b)}`)),
  ];
  const kartsiz = birlesmeler.filter((b) => !kartNoVarMi(b.baslik));
  if (kartsiz.length > 0) satirlar.push('', `Kart numarası olmayan başlık: ${kartsiz.map((b) => b.kimlik).join(', ')}`);
  return `${satirlar.join('\n')}\n`;
}

// İmza bildirim metninin baytları üzerindedir; doğrulayan aynı metni ayrıştırmadan önce denetler.
export function paketKur(girdi: PaketGirdisi, yuk: Buffer, gizliAnahtar: KeyObject): Buffer {
  const bildirim = JSON.stringify({
    bicim: 1, ...girdi, yukBoyut: yuk.length, yukSha256: createHash('sha256').update(yuk).digest('hex'),
  });
  const imza = sign(null, Buffer.from(bildirim, 'utf8'), gizliAnahtar).toString('base64');
  return Buffer.concat([Buffer.from(PAKET_IMLECI, 'utf8'), Buffer.from(`${JSON.stringify({ bildirim, imza })}\n`, 'utf8'), yuk]);
}

// Sunucunun TMIV2_GUNCELLEME_ANAHTARI değeri: ham 32 bayt ed25519 ortak anahtarı, base64.
export function ortakAnahtarMetni(ortak: KeyObject): string {
  const { x } = ortak.export({ format: 'jwk' });
  if (x === undefined) throw new Error('Anahtar ed25519 değil.');
  return Buffer.from(x, 'base64url').toString('base64');
}

// Paket, lock dosyasındaki npm paketlerini bu klasörde npm önbelleği olarak taşır (kart #1562): fabrika ağında internet yok.
export const NPM_ONBELLEGI = '.npm-onbellek';
// Yalnız testlerin ve denetim araçlarının (lint) kullandığı paketler sunucuya kurulmaz; paketteki package.json ve lock dosyasından
// çıkarılır. Sunucu yalnız kurar, derler ve çalıştırır (guncelleyici.ts); derlemenin ve çalışmanın ithal ettiği paket buraya girmez (2419).
export const SUNUCUDA_KURULMAYAN: readonly string[] = [
  '@axe-core/playwright', '@playwright/test', '@testing-library/dom', '@testing-library/react', 'eslint', 'jsdom', 'stylelint',
  'typescript-eslint', 'vitest',
];

// Paket sınırı sunucunun yükleme sınırıdır (AZAMI_GUNCELLEME); aşan paket yazılmaz, yüklenemezdi. Sınıra yaklaşınca uyarılır (2419).
export const PAKET_UYARI_ORANI = 0.8;
export function paketBoyuDurumu(bayt: number, sinir: number): 'tamam' | 'uyari' | 'asti' {
  if (bayt > sinir) return 'asti';
  return bayt > sinir * PAKET_UYARI_ORANI ? 'uyari' : 'tamam';
}
export const NPM_KAYIT_ADRESI = 'https://registry.npmjs.org/';

// Yük git ağacı değildir: paketten açılan ilk kurulumda güncelleyici sürümü git'ten okuyamaz, bu dosyadan okur.
export const SURUM_DOSYASI = 'surum.json';

export function surumDosyasi(g: { commit: string; surum: string; tarih: string }): Buffer {
  return Buffer.from(`${JSON.stringify({ commit: g.commit, surum: g.surum, tarih: g.tarih }, null, 2)}\n`, 'utf8');
}

// Kurulu paketin içerdiği commit'ler: Sorunlar listesi (5110) yazılan düzeltmenin çalışan sürümde olup olmadığını buradan bilir,
// kurulu sunucuda git yoktur. En yeniden eskiye; sınırdan eski commit "içermiyor" sayılır.
export { COMMIT_LISTESI_DOSYASI };
export const COMMIT_LISTESI_EN_COK = 5000;

// Sığ kopyada geçmiş eksiktir: eksik liste "düzeltme bu sürümde yok" derdi. Liste yazılmaz, sunucu "bilinmiyor" sayar (null).
export function commitListesiDosyasi(commit: string, liste: readonly string[], sigKopya: boolean): Buffer | null {
  if (sigKopya) return null;
  if (liste[0] !== commit) throw new Error('Commit listesi paketin commit\'iyle başlamıyor.');
  const bozuk = liste.find((c) => !/^[0-9a-f]{40}$/.test(c));
  if (bozuk !== undefined) throw new Error(`Commit listesinde okunamayan satır: ${bozuk}`);
  return Buffer.from(`${liste.slice(0, COMMIT_LISTESI_EN_COK).join('\n')}\n`, 'utf8');
}

// Test robotunun sonucu: Testler ekranı (5110) kurulu sürümün denemelerini buradan gösterir. Sunucunun okuyamayacağı özet pakete girmez.
export { ROBOT_SONUCU_DOSYASI };
export function robotSonucuDosyasi(metin: string): { veri: Buffer; sonuc: RobotSonucuDosyasi } {
  const sonuc = robotSonucuCoz(metin);
  if (sonuc === null) throw new Error('Robot sonucu okunamadı.');
  return { veri: Buffer.from(`${JSON.stringify(sonuc, null, 2)}\n`, 'utf8'), sonuc };
}

interface KilitGirdisi {
  resolved?: string;
  integrity?: string;
  os?: string[];
  cpu?: string[];
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  [alan: string]: unknown;
}
export interface Kilit { packages: Record<string, KilitGirdisi>; [alan: string]: unknown }
export interface PaketJson { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; [alan: string]: unknown }

const BAG_ALANLARI = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;

// npm'in yerleşimiyle çözüm: paketin kendi node_modules'ü, sonra üst klasörlerinki. Bulunamayan (kurulmamış isteğe bağlı eş) atlanır.
function cozumle(kilit: Kilit, yol: string, ad: string): string | null {
  let taban = yol;
  for (;;) {
    const aday = taban === '' ? `node_modules/${ad}` : `${taban}/node_modules/${ad}`;
    if (kilit.packages[aday] !== undefined) return aday;
    if (taban === '') return null;
    const kes = taban.lastIndexOf('/node_modules/');
    taban = kes < 0 ? '' : taban.slice(0, kes);
  }
}

function ulasilanlar(kilit: Kilit): Set<string> {
  const goruldu = new Set<string>(['']);
  const sira = [''];
  for (let yol = sira.pop(); yol !== undefined; yol = sira.pop()) {
    const girdi = kilit.packages[yol];
    // Kökün geliştirme bağımlılıkları kurulur; alt paketlerinki kurulmaz.
    const alanlar = yol === '' ? BAG_ALANLARI : BAG_ALANLARI.filter((a) => a !== 'devDependencies');
    for (const alan of alanlar) {
      for (const ad of Object.keys(girdi?.[alan] ?? {})) {
        const hedef = cozumle(kilit, yol, ad);
        if (hedef !== null && !goruldu.has(hedef)) { goruldu.add(hedef); sira.push(hedef); }
      }
    }
  }
  return goruldu;
}

// Sunucuya giden package.json ve lock: çıkarılan paketlerle yalnız onların getirdikleri düşer. Önce de ulaşılmayan girdi elle
// silinmez; npm'in kendi kararı korunur.
export function sunucuKurulumu(paket: PaketJson, kilit: Kilit, cikarilan: readonly string[]): { paketJson: PaketJson; kilit: Kilit; cikan: string[] } {
  const yeniPaket = structuredClone(paket);
  const yeniKilit = structuredClone(kilit);
  const kok = yeniKilit.packages[''];
  if (kok === undefined) throw new Error('package-lock.json kök girdisi yok.');
  for (const ad of cikarilan) {
    if (paket.dependencies?.[ad] === undefined && paket.devDependencies?.[ad] === undefined) throw new Error(`${ad} package.json'da yok.`);
    for (const alan of ['dependencies', 'devDependencies'] as const) {
      delete yeniPaket[alan]?.[ad];
      delete kok[alan]?.[ad];
    }
  }
  const once = ulasilanlar(kilit);
  const sonra = ulasilanlar(yeniKilit);
  const cikan = [...once].filter((y) => !sonra.has(y));
  for (const y of cikan) delete yeniKilit.packages[y];
  return { paketJson: yeniPaket, kilit: yeniKilit, cikan };
}

export interface Platform { os: string; cpu: string }

// Biçim: `win32-x64` ya da virgülle birkaç tane (Node'un process.platform ve process.arch adları).
export function platformlariOku(metin: string): Platform[] {
  return metin.split(',').map((p) => p.trim()).map((p) => {
    const e = /^([a-z0-9]+)-([a-z0-9]+)$/.exec(p);
    if (e === null) throw new Error(`Platform "${p}" okunamadı; ör. win32-x64.`);
    return { os: e[1] ?? '', cpu: e[2] ?? '' };
  });
}

// npm'in os/cpu kuralı: liste boşsa uyar; `!ad` dışlar; olumlu ad varsa biri eşleşmeli.
function uyar(liste: readonly string[] | undefined, deger: string): boolean {
  if (liste === undefined || liste.length === 0) return true;
  if (liste.includes(`!${deger}`)) return false;
  const olumlu = liste.filter((d) => !d.startsWith('!'));
  return olumlu.length === 0 || olumlu.includes(deger);
}

export interface Tarball { yol: string; adres: string; butunluk: string }

// Hedef platformlardan birinde kurulabilecek her paketin tarball'ı. Başka platformun ikilisi taşınmaz; npm onu kurmaz.
export function onbellekListesi(kilit: { packages: Record<string, KilitGirdisi> }, platformlar: readonly Platform[]): Tarball[] {
  const liste: Tarball[] = [];
  for (const [yol, g] of Object.entries(kilit.packages)) {
    if (yol === '' || g['link'] === true) continue;
    if (!platformlar.some((p) => uyar(g.os, p.os) && uyar(g.cpu, p.cpu))) continue;
    if (g.resolved === undefined || !g.resolved.startsWith(NPM_KAYIT_ADRESI)) throw new Error(`${yol} npm kayıt adresinden değil: ${String(g.resolved)}`);
    if (g.integrity === undefined) throw new Error(`${yol} bütünlük değeri (integrity) taşımıyor.`);
    liste.push({ yol, adres: g.resolved, butunluk: g.integrity });
  }
  return liste;
}
