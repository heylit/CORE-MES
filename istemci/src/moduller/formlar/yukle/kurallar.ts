import { SISTEM_FORMLARI, sistemKoduMu, type SistemFormu } from '#paylasilan/sistem-formlari.ts';
import type { YonetimBelgesiSatiri } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import {
  YONETIM_BELGESI_TURLERI, YONETIM_BELGESI_TUR_ADLARI, YONETIM_TUR_KODU, dogrudanYururluk, dosyaAdiniOku, koddanTur, numaraAnahtari, type YonetimBelgesiTuru, type YonetimDosyaTuru,
} from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import {
  YUKLEME_ILETILERI, ilkSurumSonucu, revSirasiReddi, turGecisiReddi, yeniRevizyonSonucu, yuklemeKarari, type KayitliBelge, type YuklemeAlani, type YuklemeSonucu,
} from '#paylasilan/sozlesme/yonetim-belgesi-yukleme.ts';
import type { YazmaOlayi } from '../../../ortak/arayuz/index.ts';
import { sadelestir } from '../../../ortak/veri/arama-metni.ts';
import { tarihMetni } from '../gorunum.ts';
import { revCoz, tarihCoz, type Celiski, type UstBilgi } from './ust-bilgi.ts';

// 5680: yükleme tablosunun saf kuralları. Satır metin taşır; ne olacağını sunucuyla ortak kural söyler, kaydederken sunucu yeniden karar verir.
export const KITLELER = ['Herkes', 'Seçili roller'] as const;
export interface Bolum { id: number; kod: string; ad: string }
export interface YuklenenDosya { ad: string; tur: YonetimDosyaTuru; ozet: string; veri: Blob }
export type Alan = 'kod' | 'ad' | 'tur' | 'bolum' | 'rev' | 'tarih' | 'kitle' | 'degisen' | 'sistem';
export const ALANLAR: readonly Alan[] = ['kod', 'ad', 'tur', 'bolum', 'rev', 'tarih', 'kitle', 'degisen', 'sistem'];
// `h` kişinin yazdığı, `okunan` dosyadan ya da kayıttan gelen; `kayit` kütüphanede duran belgenin satırıdır.
export interface Satir {
  id: string; h: Partial<Record<Alan, string>>; okunan: Partial<Record<Alan, string>>; dosyalar: readonly YuklenenDosya[]; celiski: Celiski | null; kayit: number | null;
  // Kaydederken sunucunun söylediği neden; satır değişince silinir.
  sunucu: string | null;
}
export type SonucTuru = 'bos' | 'yeni' | 'revizyon' | 'degisti' | 'duruyor' | 'taslak' | 'ayni' | 'eski' | 'eksik' | 'hata';
export interface Sonuc { tur: SonucTuru; kisa: string; neden: string; hucre: Alan | null; hedef: YonetimBelgesiSatiri | null; varis: YuklemeSonucu | null }
export interface Ortam { kayitlar: readonly YonetimBelgesiSatiri[]; formKodlari: readonly string[]; geriCevrilenKodlar: readonly string[]; bolumler: readonly Bolum[]; bugun: string }

let sayac = 0;
export const bosSatir = (ek: Partial<Satir> = {}): Satir => ({ id: `y${String(++sayac)}`, h: {}, okunan: {}, dosyalar: [], celiski: null, kayit: null, sunucu: null, ...ek });
export const bosMu = (s: Satir): boolean => s.dosyalar.length === 0 && s.kayit === null && Object.values(s.h).every((x) => x.trim() === '');
export const deger = (s: Satir, a: Alan): string => s.h[a] ?? s.okunan[a] ?? (a === 'kitle' && !bosMu(s) ? KITLELER[0] : '');
const bosaNull = (m: string): string | null => (m === '' ? null : m);
const sade = (m: string): string => sadelestir(m).replaceAll(/[\s.-]/g, '');
// Nokta, tire ve alt çizgi farkı ayrı koddur ama çoğu kez yazım yanlışıdır: uyarılır.
const benzerAnahtari = (kod: string): string => numaraAnahtari(kod).replaceAll(/[._/-]/g, '');

export const turAdi = (ad: string): YonetimBelgesiTuru | null => YONETIM_BELGESI_TURLERI.find((t) => YONETIM_BELGESI_TUR_ADLARI[t] === ad) ?? null;
export const sistemFormu = (ad: string): (typeof SISTEM_FORMLARI)[number] | null => SISTEM_FORMLARI.find((f) => f.ad === ad) ?? null;
const sistemAdi = (anahtar: string | null): string => SISTEM_FORMLARI.find((f) => f.anahtar === anahtar)?.ad ?? '';
export const sistemOnerileri = SISTEM_FORMLARI.map((f: SistemFormu) => ({ metin: f.ad, ad: f.ad, ek: [f.kod, f.yer].filter((x) => x !== null).join(', ') }));

export const kayitSatiri = (b: YonetimBelgesiSatiri): Satir => bosSatir({
  id: `k${String(b.id)}`, kayit: b.id,
  okunan: {
    kod: b.numara, ad: b.ad, tur: YONETIM_BELGESI_TUR_ADLARI[b.tur], bolum: b.bolum, rev: (b.acik === null ? b.revNo : b.acik.revNo) ?? '',
    tarih: tarihYaz(b.acik === null ? b.revTarihi : b.acik.revTarihi), degisen: b.acik?.neDegisti ?? '', kitle: b.kisitli ? KITLELER[1] : KITLELER[0], sistem: sistemAdi(b.sistemFormu),
  },
});
const tarihYaz = (t: string | null): string => (t === null ? '' : tarihMetni(t));

// Kayıtlı belgede yazılamayan hücre ve nedeni.
export function kilit(b: YonetimBelgesiSatiri, alan: Alan): string | null {
  if (b.acik?.durum === 'onay-bekliyor') return 'Onay bekliyor; değiştirmek için belgenin sayfasından geri çekin.';
  if (alan === 'kod' && b.durum !== 'taslak') return 'Yürürlüğe girmiş belgenin kodu değişmez.';
  if (alan === 'tur' && b.durum !== 'taslak' && b.tur === 'form') return 'Yürürlüğe girmiş form başka türe çevrilmez; onay yolu ayrıdır.';
  return b.acik === null && (alan === 'rev' || alan === 'tarih' || alan === 'degisen') ? 'Yürürlükteki revizyon değişmez; yeni revizyonun dosyasını buraya bırakın.' : null;
}

/* ---------------- Dosyadan satır ---------------- */

const buyukHarf = /^[^\p{Ll}]+$/u;
// Tamamı büyük yazılmış ad okunmaz; yalnız o düzeltilir.
const adDuzelt = (a: string): string =>
  (buyukHarf.test(a) && a.length > 6 ? a.toLocaleLowerCase('tr').replace(/(^|\s)(\p{L})/gu, (_t, b: string, h: string) => b + h.toLocaleUpperCase('tr')) : a);
// Harfli revizyon olduğu gibi kalır.
const revYaz = (r: string): string => (/^\d+$/.test(r) ? r.padStart(2, '0') : r);

export function dosyadanSatir(d: YuklenenDosya, klasorler: readonly string[], ust: UstBilgi, bolumler: readonly Bolum[]): Satir {
  const o = dosyaAdiniOku(d.ad);
  const kod = o?.numara ?? ust.kod ?? '';
  const kodAyri = o !== null && ust.kod !== null && benzerAnahtari(o.numara) !== benzerAnahtari(ust.kod);
  const revAyri = o?.revNo != null && ust.rev !== null && revYaz(o.revNo) !== revYaz(ust.rev);
  const celiski: Celiski | null = kodAyri ? { alan: 'kod', neden: `Dosyanın adında ${o.numara}, içinde ${ust.kod ?? ''} yazıyor. Doğru kodu yazın.` } : ust.celiski
    ?? (revAyri ? { alan: 'rev', neden: `Dosyanın adında Rev ${o.revNo ?? ''}, içinde Rev ${ust.rev ?? ''} yazıyor. Doğrusunu yazın.` } : null);
  const parcalar = kod.split(/[.-]/).map(sade);
  const koddan = bolumler.filter((b) => parcalar.includes(sade(b.kod)));
  const klasorden = klasorler.toReversed().map((k) => bolumler.find((b) => sade(k) === sade(b.ad) || sade(k) === sade(b.kod))).find((b) => b !== undefined);
  const bolum = koddan.length === 1 ? koddan[0] : klasorden;
  const govde = d.ad.replace(/\.[^.]+$/, '').replaceAll('_', ' ').normalize('NFC').trim();
  const tur = koddanTur(kod) ?? (/form|tutana[kğg]/iu.test(govde) ? 'form' : null);
  const rev = celiski?.alan === 'rev' || revAyri ? null : ust.rev ?? o?.revNo ?? null;
  return bosSatir({
    dosyalar: [d], celiski,
    okunan: {
      ...(kod === '' || kodAyri ? {} : { kod }), ad: adDuzelt(o !== null && o.ad !== o.numara ? o.ad : govde).slice(0, 160),
      ...(tur === null ? {} : { tur: YONETIM_BELGESI_TUR_ADLARI[tur] }), ...(bolum === undefined ? {} : { bolum: bolum.ad }), ...(rev === null ? {} : { rev: revYaz(rev) }),
      ...(ust.revTarihi === null ? {} : { tarih: tarihYaz(ust.revTarihi) }),
    },
  });
}

const pdfVar = (s: Satir): boolean => s.dosyalar.some((d) => d.tur === 'pdf');
const birlesir = (s: Satir): boolean => s.kayit === null && s.dosyalar.length === 1 && deger(s, 'kod') !== '';
// PDF ekranda açılır, öteki düzenlenir: PDF önde durur, bilgide düzenlenebilir olan geçerlidir.
function ikisi(a: Satir, b: Satir): Satir {
  const [pdf, ofis] = pdfVar(a) ? [a, b] : [b, a];
  return { ...a, h: { ...b.h, ...a.h }, okunan: { ...pdf.okunan, ...ofis.okunan }, celiski: ofis.celiski ?? pdf.celiski, dosyalar: [...pdf.dosyalar, ...ofis.dosyalar] };
}

// Aynı kodun aynı revizyondaki PDF'i ile Word ya da Excel'i tek satırdır; revizyonu okunamayan yalnız tek adayı varsa ona katılır. Aynı dosya ikinci kez alınmaz.
export function dosyaBirlestir(duran: readonly Satir[], yeni: readonly Satir[]): Satir[] {
  const l = duran.filter((s) => !bosMu(s));
  const gorulen = new Set(l.flatMap((s) => s.dosyalar.map((d) => d.ozet)));
  for (const y of yeni) {
    if (y.dosyalar.some((d) => gorulen.has(d.ozet))) continue;
    for (const d of y.dosyalar) gorulen.add(d.ozet);
    l.push(y);
  }
  const birlestir = (uyar: (a: Satir, b: Satir, adaylar: readonly Satir[]) => boolean) => {
    for (let i = 0; i < l.length; i++) {
      const a = l[i];
      if (a === undefined || !birlesir(a)) continue;
      const adaylar = l.filter((x) => birlesir(x) && numaraAnahtari(deger(x, 'kod')) === numaraAnahtari(deger(a, 'kod')));
      const j = l.findIndex((b, n) => n > i && adaylar.includes(b) && pdfVar(a) !== pdfVar(b) && uyar(a, b, adaylar));
      const b = l[j];
      if (b === undefined) continue;
      l[i] = ikisi(a, b);
      l.splice(j, 1);
    }
  };
  // Aynı revizyonda üç dosya varsa hangi ikisinin eş olduğu bilinmez.
  birlestir((a, b, adaylar) => deger(a, 'rev') !== '' && deger(a, 'rev') === deger(b, 'rev') && adaylar.filter((x) => deger(x, 'rev') === deger(a, 'rev')).length === 2);
  birlestir((a, b, adaylar) => (deger(a, 'rev') === '' || deger(b, 'rev') === '') && adaylar.length === 2);
  return l;
}

/* ---------------- Hücre ---------------- */

const COZUM: Partial<Record<Alan, { coz: (m: string, bolumler: readonly Bolum[]) => string | null; neden: string }>> = {
  tur: {
    coz: (m) => { const t = YONETIM_BELGESI_TURLERI.find((x) => sade(YONETIM_BELGESI_TUR_ADLARI[x]) === sade(m)) ?? koddanTur(m.trim().toLocaleUpperCase('tr')); return t === null ? null : YONETIM_BELGESI_TUR_ADLARI[t]; },
    neden: 'Bu tür listede yok.',
  },
  bolum: { coz: (m, b) => b.find((x) => sade(x.ad) === sade(m) || sade(x.kod) === sade(m))?.ad ?? null, neden: 'Bu bölüm yok; yeni bölümü yönetici açar.' },
  kitle: { coz: (m) => KITLELER.find((k) => sade(k) === sade(m)) ?? null, neden: 'Herkes ya da Seçili roller yazın.' },
  sistem: { coz: (m) => SISTEM_FORMLARI.find((f) => sade(f.ad) === sade(m) || (f.kod !== null && sade(f.kod) === sade(m)))?.ad ?? null, neden: 'Sistemde böyle bir form yok; listeden seçin.' },
  rev: { coz: (m) => { const r = revCoz(m); return r === null ? null : revYaz(r); }, neden: '00, 01 gibi yazın.' },
  tarih: { coz: (m) => { const t = tarihCoz(m); return t === null ? null : tarihYaz(t); }, neden: 'Gün.ay.yıl yazın: 05.03.2026' },
};
const EN_COK: Partial<Record<Alan, number>> = { kod: 40, ad: 160, degisen: 500 };
export function hucreCoz(alan: Alan, metin: string, bolumler: readonly Bolum[], hedef: YonetimBelgesiSatiri | null): { deger: string } | { neden: string } {
  const m = metin.trim();
  const azami = EN_COK[alan];
  if (azami !== undefined && m.length > azami) return { neden: `En çok ${String(azami)} karakter.` };
  const c = COZUM[alan];
  if (c === undefined || m === '') return { deger: m };
  const d = c.coz(m, bolumler);
  if (d === null) return { neden: c.neden };
  const tur = alan === 'tur' && hedef !== null ? turAdi(d) : null;
  const ret = hedef === null || tur === null ? null : turGecisiReddi({ ...hedef, geriCevrildi: hedef.acik?.geriCevrildi ?? false }, tur);
  return ret === null ? { deger: d } : { neden: ret };
}

export function olayUygula(l: readonly Satir[], olay: YazmaOlayi): Satir[] {
  const degisen = new Map<string, Satir>();
  const bul = new Map(l.map((s) => [s.id, s]));
  const yaz = (s: Satir, alan: Alan, m: string): Satir => ({ ...s, sunucu: null, h: { ...s.h, [alan]: m }, ...(alan === s.celiski?.alan ? { celiski: null } : {}) });
  for (const x of olay.hucreler) { const s = degisen.get(x.satir) ?? bul.get(x.satir); if (s) degisen.set(x.satir, yaz(s, x.sutun as Alan, x.deger)); }
  const yeni = olay.yeniSatirlar.map((y) => Object.entries(y.hucreler).reduce((s, [k, v]) => yaz(s, k as Alan, v.deger), bosSatir()));
  return [...l.map((s) => degisen.get(s.id) ?? s), ...yeni];
}

/* ---------------- Kontrol ---------------- */

const ALAN: Readonly<Record<YuklemeAlani, Alan>> = { numara: 'kod', revNo: 'rev', revTarihi: 'tarih', neDegisti: 'degisen' };
const KOD_DUZENI = /^[\p{Lu}\d]+(?:[.-][\p{Lu}\d]+)+$/u;
const sonuc = (tur: SonucTuru, kisa: string, neden = '', ek: Partial<Sonuc> = {}): Sonuc => ({ tur, kisa, neden, hucre: null, hedef: null, varis: null, ...ek });

export const kayitliBelge = (b: YonetimBelgesiSatiri): KayitliBelge => ({
  tur: b.tur, durum: b.durum, yayinda: b.revNo === null || b.durum === 'taslak' ? null : { revNo: b.revNo, revTarihi: b.revTarihi, turler: b.dosya === null ? [] : [b.dosya.tur, ...(b.dosya.es === null ? [] : [b.dosya.es])] },
  acik: b.acik, yayimlanmisOzetler: b.ozetler?.yayimlanmis ?? [], acikOzetler: b.ozetler?.acik ?? [],
});

// Aynı kodun birden çok satırı: revizyonları ayrı ve en büyüğü ötekilerin bütün dosya türlerini taşıyorsa yalnız en büyüğü yazılır. Sonuç dosya sırasına bağlı değildir.
function ayniKodSonucu(s: Satir, oteki: readonly { s: Satir; no: number }[]): Sonuc | null {
  const grup = [s, ...oteki.map((x) => x.s)];
  const rev = (x: Satir): number | null => (/^\d+$/.test(deger(x, 'rev')) ? Number(deger(x, 'rev')) : null);
  const revler = grup.map(rev);
  const yerler = oteki.map((x) => String(x.no)).join(', ');
  if (revler.some((r) => r === null) || new Set(revler).size !== revler.length) {
    return sonuc('hata', 'Kod iki kez', `Aynı kod ${yerler}. satırda da var. Birini silin ya da kodunu, revizyonunu düzeltin.`, { hucre: 'kod' });
  }
  const enBuyuk = grup.toSorted((a, b) => (rev(b) ?? 0) - (rev(a) ?? 0))[0] ?? s;
  const turler = (x: Satir) => x.dosyalar.map((d) => d.tur === 'pdf');
  if (grup.some((x) => turler(x).some((t) => !turler(enBuyuk).includes(t)))) {
    return sonuc('hata', 'Rev uyuşmuyor', `Bu kodun PDF'i ile Word ya da Excel'i ayrı revizyonda (${yerler}. satır). Revizyonu düzeltin ya da yanlış olanı silin.`, { hucre: 'rev' });
  }
  return enBuyuk === s ? null : sonuc('eski', 'Eski revizyon', `Rev ${deger(enBuyuk, 'rev')} de bu tabloda; yalnız o kaydedilir.`);
}

export function denetle(satirlar: readonly Satir[], o: Ortam): Map<string, Sonuc> {
  const kodlar = new Map<string, { s: Satir; no: number }[]>();
  satirlar.forEach((s, i) => { const k = numaraAnahtari(deger(s, 'kod')); if (k !== '' && (s.kayit === null || s.h.kod !== undefined)) kodlar.set(k, [...(kodlar.get(k) ?? []), { s, no: i + 1 }]); });
  const kayitlar = new Map(o.kayitlar.map((b) => [numaraAnahtari(b.numara), b]));
  const formlar = new Set(o.formKodlari.map(numaraAnahtari));
  const geriCevrilenler = new Set(o.geriCevrilenKodlar.map(numaraAnahtari));
  const bagli = new Map(o.kayitlar.flatMap((b) => (b.sistemFormu === null || b.durum === 'kaldirildi' ? [] : [[b.sistemFormu, b] as const])));
  const benzerler = new Map([...o.kayitlar.map((b) => b.numara), ...o.formKodlari, ...SISTEM_FORMLARI.flatMap((f) => (f.kod === null ? [] : [f.kod]))].map((k) => [benzerAnahtari(k), k]));

  // Kod düzeni kişinindir: benzemeyen ya da çok benzeyen kod uyarılır, durdurulmaz.
  const koduUyar = (s: Satir, x: Sonuc): Sonuc => {
    if (!yazilirMi(x) || x.hedef !== null) return x;
    const kod = deger(s, 'kod');
    const benzer = benzerler.get(benzerAnahtari(kod));
    const neden = benzer !== undefined && numaraAnahtari(benzer) !== numaraAnahtari(kod) ? `Benzeri var: ${benzer}. Aynı belgeyse kodunu düzeltin.`
      : s.h.kod !== undefined && !KOD_DUZENI.test(kod) ? 'Kod öteki kodlara benzemiyor; doğruysa bırakın, değilse düzeltin.' : null;
    return neden === null ? x : { ...x, kisa: `${x.kisa}, koda bakın`, neden: `${neden}${x.neden === '' ? '' : ` ${x.neden}`}`, hucre: 'kod' };
  };
  const kodDolu = (kod: string): string | null => (formlar.has(numaraAnahtari(kod)) ? 'Bu kod programda tasarlanan bir formda.' : sistemKoduMu(kod) ? 'Bu kod sistemde doldurulan bir formun; dosyayı kendi koduyla ekleyip "Sistemdeki karşılığı"nı seçin.' : null);

  const satir = (s: Satir): Sonuc => {
    if (bosMu(s)) return sonuc('bos', '');
    if (s.sunucu !== null) return sonuc('hata', 'Kaydedilmedi', s.sunucu, { hucre: 'kod' });
    const kod = deger(s, 'kod');
    if (kod === '') return sonuc('eksik', s.celiski?.alan === 'kod' ? 'Kod belirsiz' : 'Kod eksik', s.celiski?.alan === 'kod' ? s.celiski.neden : 'Dosyada kod okunamadı. Kodu yazın.', { hucre: 'kod' });
    const geriCevrilmis = geriCevrilenler.has(numaraAnahtari(kod));
    const asil = s.kayit === null ? null : o.kayitlar.find((b) => b.id === s.kayit) ?? null;
    const kayitli = kayitlar.get(numaraAnahtari(kod)) ?? null;
    if (deger(s, 'ad') === '') return sonuc('eksik', 'Ad eksik', 'Adını yazın.', { hucre: 'ad' });
    const oteki = (kodlar.get(numaraAnahtari(kod)) ?? []).filter((x) => x.s.id !== s.id);
    const cift = oteki.length === 0 ? null : ayniKodSonucu(s, oteki);
    if (cift !== null) return cift;
    const form = sistemFormu(deger(s, 'sistem'));
    const bagliOlan = form === null ? undefined : bagli.get(form.anahtar);
    const bagDolu = bagliOlan !== undefined && bagliOlan.id !== s.kayit ? sonuc('hata', 'Karşılık dolu', `Sistemdeki "${form?.ad ?? ''}" formuna ${bagliOlan.numara} bağlı.`, { hucre: 'sistem' }) : null;
    if (s.kayit !== null) {
      if (asil === null) return sonuc('hata', 'Kayıt yok', 'Bu belge artık kütüphanede yok; satırı silin.');
      if (kayitli !== null && kayitli.id !== asil.id) return sonuc('hata', 'Kod dolu', `Bu kod "${kayitli.ad}" belgesinde.`, { hucre: 'kod', hedef: kayitli });
      return bagDolu ?? kayitliSatir(s, asil, kodDolu(kod), geriCevrilmis, o.bugun);
    }
    if (kayitli === null) {
      const dolu = kodDolu(kod);
      if (dolu !== null) return sonuc('hata', 'Kod dolu', dolu, { hucre: 'kod' });
      if (deger(s, 'tur') === '') return sonuc('eksik', 'Tür eksik', 'Türünü seçin: form, prosedür, talimat.', { hucre: 'tur' });
      if (deger(s, 'bolum') === '') return sonuc('eksik', 'Bölüm eksik', 'Bölümünü seçin.', { hucre: 'bolum' });
      if (bagDolu !== null) return bagDolu;
    }
    return yeniSatir(s, kayitli, geriCevrilmis, o.bugun);
  };
  return new Map(satirlar.map((s) => [s.id, koduUyar(s, satir(s))]));
}

const VARIS: Readonly<Partial<Record<YuklemeSonucu, string>>> = {
  onay: 'Genel Müdür Yardımcısı\'nın onayına gider.', kagittan: 'Kâğıtta zaten yürürlükte olduğunu beyan edersiniz; Genel Müdür Yardımcısı\'na bildirilir.',
};
function yeniSatir(s: Satir, hedef: YonetimBelgesiSatiri | null, kodGeriCevrildi: boolean, bugun: string): Sonuc {
  const g = govdeBilgisi(s);
  const k = yuklemeKarari({ ...g, tur: hedef?.tur ?? turAdi(deger(s, 'tur')) ?? 'diger', ozetler: s.dosyalar.map((d) => d.ozet), pdfVar: pdfVar(s), ofisVar: s.dosyalar.some((d) => d.tur !== 'pdf'), geriCevrilmis: hedef?.acik?.geriCevrildi ?? kodGeriCevrildi }, hedef === null ? null : kayitliBelge(hedef), bugun);
  if (k.yap === 'vardi' && hedef?.acik?.durum === 'taslak') return sonuc('ayni', 'Zaten var', 'Bu dosya kayıtlı taslakta duruyor. Eksiğini tamamlamak için listeden seçip "Tabloda düzenle"ye basın; burada yazılan kaydedilmez.', { hedef });
  if (k.yap === 'vardi') return sonuc('ayni', 'Zaten var', `Dosyası da aynı${hedef?.revNo == null ? '' : `, Rev ${hedef.revNo}`}. Kaydedilmez.`, { hedef });
  if (k.yap === 'yazma') {
    const hucre = ALAN[k.alan];
    if (s.celiski !== null && s.celiski.alan === hucre && deger(s, hucre) === '') return sonuc('eksik', 'Rev belirsiz', s.celiski.neden, { hucre, hedef });
    const bos = hucre !== 'kod' && deger(s, hucre) === '';
    return sonuc(bos || hedef?.acik != null ? 'eksik' : 'hata', bos && hucre === 'rev' ? 'Rev eksik' : bos && hucre === 'tarih' ? 'Rev tarihi eksik' : k.kisa, k.neden, { hucre, hedef });
  }
  if (k.sonuc === 'taslak') {
    const hucre = g.revNo === null ? 'rev' : g.revTarihi === null ? 'tarih' : null;
    const belirsiz = s.celiski !== null && s.celiski.alan === hucre;
    const ne = hucre === 'rev' ? (belirsiz ? 'rev belirsiz' : 'rev yok') : hucre === 'tarih' ? (belirsiz ? 'tarih belirsiz' : 'tarih yok') : s.dosyalar.length === 0 ? 'dosya yok' : 'bakılacak';
    return sonuc('taslak', `Taslak: ${ne}`, belirsiz ? s.celiski?.neden : k.not ?? '', { hucre, hedef, varis: k.sonuc });
  }
  const sonra = [k.not ?? '', VARIS[k.sonuc] ?? '', hedef === null ? '' : 'Ad, tür, bölüm ve kim görür kayıttaki gibi kalır.'].filter((x) => x !== '').join(' ');
  if (k.yap === 'surum') return sonuc('revizyon', `Rev ${hedef?.revNo ?? ''} yerine ${g.revNo ?? ''}`, sonra, { hedef, varis: k.sonuc });
  return sonuc('yeni', k.not !== null ? 'Onaya gider' : k.yap === 'tamamla' ? 'Dosyası geldi' : 'Yeni', sonra, { hedef, varis: k.sonuc });
}

const SURUM_ALANLARI: readonly Alan[] = ['rev', 'tarih', 'degisen'];
export const degisenler = (s: Satir): Alan[] => ALANLAR.filter((a) => s.h[a] !== undefined && s.h[a] !== (s.okunan[a] ?? ''));
// Kütüphanedeki belgenin satırı: bilgi değişir; eksiği tamamlanan taslak yüklenen dosyanın gideceği yere gider.
function kayitliSatir(s: Satir, b: YonetimBelgesiSatiri, kodRet: string | null, kodGeriCevrildi: boolean, bugun: string): Sonuc {
  const fark = degisenler(s);
  const ek = { hedef: b };
  if (fark.length === 0) return sonuc('duruyor', '', '', ek);
  if (fark.includes('kod') && kodRet !== null) return sonuc('hata', 'Kod dolu', kodRet, { ...ek, hucre: 'kod' });
  if (deger(s, 'tur') === '' || deger(s, 'bolum') === '') return sonuc('eksik', 'Bilgi eksik', 'Tür ve bölüm boş olamaz.', { ...ek, hucre: deger(s, 'tur') === '' ? 'tur' : 'bolum' });
  const bilgi = sonuc('degisti', `${String(fark.length)} bilgi değişti`, '', ek);
  if (b.acik === null || !fark.some((a) => SURUM_ALANLARI.includes(a))) return bilgi;
  const g = govdeBilgisi(s);
  const tur = turAdi(deger(s, 'tur')) ?? b.tur;
  if (g.revTarihi !== null && g.revTarihi > bugun) return sonuc('hata', 'Tarih ileride', YUKLEME_ILETILERI.revTarihiGelecek, { ...ek, hucre: 'tarih' });
  const sira = g.revNo === null ? null : revSirasiReddi(g.revNo, b.revNo);
  if (sira !== null) return sonuc('hata', 'Rev büyümemiş', sira, { ...ek, hucre: 'rev' });
  const k = b.revNo === null ? ilkSurumSonucu(tur, { ...g, geriCevrilmis: b.acik.geriCevrildi || kodGeriCevrildi }, b.acik.dosyaVar) : yeniRevizyonSonucu(b.tur, g, { revNo: b.revNo, revTarihi: b.revTarihi }, bugun);
  if (!('sonuc' in k)) return { ...bilgi, neden: `Taslak kalır. ${k.neden}` };
  const varis = k.sonuc;
  if (varis === 'taslak') return { ...bilgi, neden: `Taslak kalır. ${k.not ?? ''}`.trim() };
  return sonuc('degisti', varis === 'onay' ? 'Taslak onaya gider' : 'Taslak yürürlüğe', [k.not ?? '', VARIS[varis] ?? 'Eksiği tamamlandı, yürürlüğe girer.'].filter((x) => x !== '').join(' '), { ...ek, varis });
}

export const yazilirMi = (s: Sonuc | undefined): boolean => s !== undefined && ['yeni', 'taslak', 'revizyon', 'degisti'].includes(s.tur);
export const bekliyorMu = (s: Sonuc | undefined): boolean => s?.tur === 'eksik' || s?.tur === 'hata';
export const govdeBilgisi = (s: Satir) => ({ revNo: bosaNull(deger(s, 'rev')), revTarihi: tarihCoz(deger(s, 'tarih')), neDegisti: bosaNull(deger(s, 'degisen')) });
export const onayliTur = (s: Satir): boolean => { const t = turAdi(deger(s, 'tur')); return t !== null && !dogrudanYururluk(t); };

/* ---------------- Sıradaki kod ---------------- */

// Aynı bölüm ve türde kullanılan son koddan bir sonrası; o bölümde bu tür hiç yoksa şirketin kod düzeninden 001. Düzen bilinmiyorsa verilmez.
export function siradakiKod(tur: YonetimBelgesiTuru, bolum: Bolum, kodlar: readonly string[]): string | null {
  const tk = sade(YONETIM_TUR_KODU[tur]);
  const uyan = kodlar.map((k) => k.split('.')).filter((p) => p.length > 2 && sade(p.at(-2) ?? '') === tk && sade(p.at(-3) ?? '') === sade(bolum.kod) && /^\d+$/.test(p.at(-1) ?? ''))
    .toSorted((a, b) => Number(b.at(-1)) - Number(a.at(-1)))[0];
  if (uyan !== undefined) return `${uyan.slice(0, -1).join('.')}.${String(Number(uyan.at(-1)) + 1).padStart((uyan.at(-1) ?? '').length, '0')}`;
  const onek = kodlar.map((k) => k.split('.')).find((p) => p.length > 3)?.[0];
  return onek === undefined ? null : `${onek}.${bolum.kod}.${YONETIM_TUR_KODU[tur]}.001`;
}
