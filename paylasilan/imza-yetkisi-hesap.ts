import { IMZA_ROLLERI, type ImzaRolu, type IMZA_VEKILLERI } from './imza-yetkisi-sabitleri.ts';
import type { ImzaHucresi, ImzaIsi } from './sozlesme/imza-yetkileri.ts';

// İmza yetkisi hesabı (4674, IY-1..IY-6): saf; ekran, PDF ve düzenleme denetimi aynı işlevi kullanır. Tutar kuruş, oran yüzde birin
// yüzde biri olarak bigint taşınır; kayan nokta yoktur.
export type HesapIsi = Pick<ImzaIsi, 'olcu' | 'tur' | 'ciftImzaEsigi' | 'hucreler'>;
export type ImzaVekili = Exclude<(typeof IMZA_VEKILLERI)[number], 'yok'>;
// İmzayı atan görevli: altı rolden biri ya da yalnız vekil olarak imzalayan.
export type ImzaGorevlisi = ImzaRolu | ImzaVekili;

const BASAMAK = 2;
// ondalik.ts zod taşır, istemci paketine girmez; burada gelen değer işaretsiz ve üssüz olduğundan basamak kaydırmak yeter.
function olcekle(deger: string, basamak: number): bigint {
  const [tam = '', kesir = ''] = deger.split('.');
  return BigInt(tam + kesir.slice(0, basamak).padEnd(basamak, '0'));
}
const kurus = (deger: string): bigint => olcekle(deger, BASAMAK);
export const sinirDegeri = (deger: string | null): bigint | null => (deger === null ? null : kurus(deger));

export const GOREVLI_ADLARI: Readonly<Record<ImzaGorevlisi, string>> = {
  'birim-sefi': 'Birim Şefi', 'birim-muduru': 'Birim Müdürü', 'finans-muduru': 'Finans Müdürü', 'genel-mudur-yardimcisi': 'Genel Müdür Yardımcısı',
  'genel-mudur': 'Genel Müdür', 'yonetim-kurulu': 'Yönetim Kurulu', 'muhasebe-muduru': 'Muhasebe Müdürü', 'diger-sef': 'Diğer şef', 'diger-mudur': 'Diğer müdür',
};

/* ---------------- yazı ---------------- */

const TL = 100n;
const binlik = (n: bigint): string => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
// Kesir sondaki sıfırlar atılarak yazılır: 1250n -> "12,5".
function ondalikYaz(deger: bigint, bolen: bigint, basamak: number): string {
  const kesir = (deger % bolen).toString().padStart(basamak, '0').replace(/0+$/, '');
  return `${binlik(deger / bolen)}${kesir === '' ? '' : `,${kesir}`}`;
}

// "bin" ve "milyon" yalnız değer eksilmeden yazılabiliyorsa kullanılır; yoksa tutar rakamla yazılır (1.234.567 TL).
export function tutarYaz(deger: bigint): string {
  if (deger >= 1_000_000n * TL && deger % (10_000n * TL) === 0n) return `${ondalikYaz(deger, 1_000_000n * TL, 8)} milyon TL`;
  if (deger >= 1_000n * TL && deger < 1_000_000n * TL && deger % (100n * TL) === 0n) return `${ondalikYaz(deger, 1_000n * TL, 5)} bin TL`;
  // Kuruş tek haneyle yazılmaz: 3.000,50.
  const kusur = deger % TL;
  return `${ondalikYaz(deger - kusur, TL, 0)}${kusur === 0n ? '' : `,${String(kusur).padStart(2, '0')}`} TL`;
}

const BIRLER = ['', "'e", "'ye", "'e", "'e", "'e", "'ya", "'ye", "'e", "'a"];
const ONLAR = ['', "'a", "'ye", "'a", "'a", "'ye", "'a", "'e", "'e", "'a"];
// Sayının okunuşunun son hecesine göre yönelme eki: 5'e, 10'a, 12,5'e, 20'ye, 100'e.
function yonelme(metin: string): string {
  const n = Number(metin.split(',').at(-1)?.replaceAll('.', ''));
  return BIRLER[n % 10] || ONLAR[Math.floor(n / 10) % 10] || (n === 0 ? "'a" : "'e");
}

export const degerYaz = (olcu: ImzaIsi['olcu'], deger: bigint): string => (olcu === 'yuzde' ? `%${ondalikYaz(deger, 100n, 2)}` : tutarYaz(deger));
export const kadarYaz = (olcu: ImzaIsi['olcu'], deger: bigint): string => (olcu === 'yuzde'
  ? `%${ondalikYaz(deger, 100n, 2)}${yonelme(ondalikYaz(deger, 100n, 2))} kadar`
  : `${tutarYaz(deger)}'ye kadar`);

const BINLIK_NOKTALI = /^\d{1,3}(\.\d{3})+(,\d+)?$/;
const DUZ = /^\d+([.,]\d+)?$/;
const CARPAN: Readonly<Record<string, bigint>> = { bin: 1_000n, b: 1_000n, milyon: 1_000_000n, mn: 1_000_000n, m: 1_000_000n };
// numeric(18,2) sınırı; bundan büyüğü yazım yanlışıdır.
const EN_BUYUK = 10n ** 18n;

// Kişinin yazdığı tutar ya da oran: "750 bin", "1,5 milyon", "750.000", "%12,5". Boş null; okunamayan, sıfır ve eksi 'okunmadi'.
export function degerOku(ham: string): bigint | null | 'okunmadi' {
  const metin = ham.trim().toLocaleLowerCase('tr-TR').replace(/tl|₺|%|\s+/g, '');
  if (metin === '') return ham.trim() === '' ? null : 'okunmadi';
  const m = /^([\d.,]+)(bin|b|milyon|mn|m)?$/.exec(metin);
  if (m === null) return 'okunmadi';
  const sayi = m[1] ?? '';
  let duz: string;
  if (BINLIK_NOKTALI.test(sayi)) duz = sayi.replaceAll('.', '').replace(',', '.');
  else if (DUZ.test(sayi)) duz = sayi.replace(',', '.');
  else return 'okunmadi';
  const deger = olcekle(duz, BASAMAK + 6) * (m[2] === undefined ? 1n : CARPAN[m[2]] ?? 1n) / 1_000_000n;
  return deger > 0n && deger < EN_BUYUK ? deger : 'okunmadi';
}

/* ---------------- hücreler ---------------- */

export const hucreBul = (is: Pick<HesapIsi, 'hucreler'>, rol: ImzaRolu): ImzaHucresi | null => is.hucreler.find((h) => h.rol === rol) ?? null;
export const kademe = (rol: ImzaRolu): number => IMZA_ROLLERI.indexOf(rol);
export const onaylayanlar = (is: Pick<HesapIsi, 'hucreler'>): ImzaHucresi[] =>
  is.hucreler.filter((h) => h.eylem === 'onaylar').sort((a, b) => kademe(a.rol) - kademe(b.rol));

// IY-3: asıldan alt seviyedeki vekil sınırın yarısına kadar onaylar; hücrede vekil sınırı yazılıysa o geçer. null sınırsız.
const ALT_VEKILLER: ReadonlySet<string> = new Set(['birim-sefi', 'muhasebe-muduru', 'genel-mudur-yardimcisi']);
export function vekilSiniri(h: Pick<ImzaHucresi, 'ustSinir' | 'vekil' | 'vekilSiniri'>): bigint | null {
  if (h.vekilSiniri !== null) return kurus(h.vekilSiniri);
  if (h.ustSinir === null) return null;
  return h.vekil !== null && ALT_VEKILLER.has(h.vekil) ? kurus(h.ustSinir) / 2n : kurus(h.ustSinir);
}

const yeter = (sinir: bigint | null, tutar: bigint): boolean => sinir === null || tutar <= sinir;

// Hücrenin solundaki onaylayanların en büyük sınırı: "5 milyon TL üstü" bundan yazılır.
export function oncekiSinir(is: HesapIsi, rol: ImzaRolu): bigint | null {
  const sinirlar = onaylayanlar(is).filter((h) => kademe(h.rol) < kademe(rol)).flatMap((h) => (h.ustSinir === null ? [] : [kurus(h.ustSinir)]));
  return sinirlar.length === 0 ? null : sinirlar.reduce((a, b) => (a > b ? a : b));
}

// Onaylayanın limit şeridindeki aralığı; şeritte bir öncekinin sınırı da yanında durur.
export function limitAraligi(is: HesapIsi, h: ImzaHucresi): string {
  if (h.ustSinir !== null) return kadarYaz(is.olcu, kurus(h.ustSinir));
  const onceki = oncekiSinir(is, h.rol);
  return onceki === null ? 'Sınırsız' : `${degerYaz(is.olcu, onceki)} üstü`;
}

/* ---------------- kim imzalar ---------------- */

export interface ImzaAdimi {
  gorevli: ImzaGorevlisi;
  // Vekil olarak imzalıyorsa asıl rol.
  yerine: ImzaRolu | null;
  neden: string;
  // Yerinde değilse kim imzalar; belli değilse null.
  yedek: ImzaGorevlisi | null;
  // Asıl yok ve vekili de yok: iş onun dönmesini bekler.
  bekler: boolean;
  // Kurulun yerinde olmaması sorulmaz.
  kurul: boolean;
}

export interface ImzaYolu {
  imzalar: ImzaAdimi[];
  ikiImza: boolean;
  // Tutarı karşılayan rol (vekil ya da üst rol imzalasa da değişmez).
  asil: ImzaRolu;
  notlar: string[];
}

export interface ImzaSorusu {
  // Son 30 gün eklenmiş tutar ya da oran; ölçüsüz işte null.
  deger: bigint | null;
  yerindeDegil?: ReadonlySet<ImzaGorevlisi>;
  // Kişiye göre değişen işte (izin gibi) seçilen onaylayan.
  secilenRol?: ImzaRolu;
}

// IY-5: son 30 günün aynı konulu işleri tutara eklenir; yazılmadıysa eklenmez, sıfır sayılmaz.
export const toplamDeger = (tutar: bigint | null, son30Gun: bigint | null): bigint | null => (tutar === null ? null : tutar + (son30Gun ?? 0n));

export const ciftImzaMi = (is: HesapIsi, deger: bigint | null): boolean =>
  is.tur === 'cift-sabit' || (is.ciftImzaEsigi !== null && deger !== null && deger > kurus(is.ciftImzaEsigi));

const KURUL: ImzaAdimi = { gorevli: 'yonetim-kurulu', yerine: null, neden: 'Kurul kararı gerekir, vekili yoktur.', yedek: null, bekler: false, kurul: true };
const vekilGorevlisi = (h: Pick<ImzaHucresi, 'vekil'>): ImzaVekili | null => (h.vekil === null || h.vekil === 'yok' ? null : h.vekil);

// IY-4'te satırda yetkisi olan sonraki rol yoksa kademedeki bir üst rol; Finans Müdürü kademe sayılmaz.
function ustRol(is: HesapIsi, rol: ImzaRolu): ImzaRolu {
  const satirda = onaylayanlar(is).find((h) => kademe(h.rol) > kademe(rol));
  if (satirda) return satirda.rol;
  if (rol === 'birim-muduru') return 'genel-mudur-yardimcisi';
  return IMZA_ROLLERI[kademe(rol) + 1] ?? 'yonetim-kurulu';
}

// IY-2 ve IY-6: ikinci imza Finans Müdürü'nün, o yoksa Muhasebe Müdürü'nündür. Öteki imzayı atan kişi ikinci kez imzalayamaz; imza üst role geçer.
function ikinciImza(is: HesapIsi, oteki: ImzaGorevlisi, yok: ReadonlySet<ImzaGorevlisi>): ImzaAdimi {
  const sabit = is.tur === 'cift-sabit';
  const uygun = (g: ImzaGorevlisi): boolean => g !== oteki && !yok.has(g);
  const gerekce = sabit || is.ciftImzaEsigi === null ? 'Birinci imza her zaman Finans Müdürünündür.' : `${degerYaz(is.olcu, kurus(is.ciftImzaEsigi))} üstünde ikinci imza.`;
  const adim = (gorevli: ImzaGorevlisi, ek: Partial<ImzaAdimi>): ImzaAdimi => ({ gorevli, yerine: null, neden: gerekce, yedek: null, bekler: false, kurul: false, ...ek });
  if (uygun('finans-muduru')) return adim('finans-muduru', { yedek: uygun('muhasebe-muduru') ? 'muhasebe-muduru' : null });
  if (yok.has('finans-muduru') && uygun('muhasebe-muduru')) return adim('muhasebe-muduru', { yerine: 'finans-muduru', neden: 'Finans Müdürü yerine vekil.' });
  const neden = oteki === 'finans-muduru' || oteki === 'muhasebe-muduru'
    ? `Öteki imzayı ${GOREVLI_ADLARI[oteki]} attığı için bir üst rol imzalar.`
    : 'Finans Müdürü ve Muhasebe Müdürü yerinde değil, bir üst rol imzalar.';
  const ust = (['genel-mudur-yardimcisi', 'genel-mudur'] as const).find(uygun);
  return ust === undefined ? { ...KURUL, neden: `${neden} Öteki roller de imzalayamadığı için kurul kararı gerekir.` } : adim(ust, { neden });
}

export function imzaYolu(is: HesapIsi, soru: ImzaSorusu): ImzaYolu {
  const yok = soru.yerindeDegil ?? new Set<ImzaGorevlisi>();
  const deger = is.olcu === 'yok' ? 0n : soru.deger ?? 0n;
  const olculu = is.olcu !== 'yok';
  const notlar: string[] = [];
  const asil = soru.secilenRol ?? onaylayanlar(is).find((h) => yeter(sinirDegeri(h.ustSinir), deger))?.rol ?? 'yonetim-kurulu';

  let rol: ImzaRolu = asil;
  let ilk: ImzaAdimi = KURUL;
  while (rol !== 'yonetim-kurulu') {
    const bulunan = hucreBul(is, rol);
    const h = bulunan?.eylem === 'onaylar' ? bulunan : null;
    if (!yok.has(rol)) {
      const sinir = sinirDegeri(h?.ustSinir ?? null);
      const neden = h === null ? 'Bir üst rol olarak onaylar.' : !olculu ? '' : sinir === null ? 'Limiti yok.' : `Limiti ${kadarYaz(is.olcu, sinir)}.`;
      // Sınırı yetmeyen vekil yedek diye yazılmaz.
      const vekil = h === null ? null : vekilGorevlisi(h);
      const yedek = h !== null && vekil !== null && !yok.has(vekil) && yeter(vekilSiniri(h), deger) ? vekil : null;
      ilk = { gorevli: rol, yerine: null, neden, yedek, bekler: false, kurul: false };
      break;
    }
    if (h !== null) {
      if (h.vekil === 'yok') {
        ilk = { gorevli: rol, yerine: null, neden: 'Vekili yok, dönmesi beklenir.', yedek: null, bekler: true, kurul: false };
        break;
      }
      const vekil = vekilGorevlisi(h);
      const sinir = vekilSiniri(h);
      if (vekil !== null && !yok.has(vekil) && yeter(sinir, deger)) {
        const daralan = olculu && sinir !== null && sinir !== sinirDegeri(h.ustSinir);
        ilk = { gorevli: vekil, yerine: rol, neden: `${GOREVLI_ADLARI[rol]} yerine vekil${daralan ? `, ${kadarYaz(is.olcu, sinir)}` : ''}.`, yedek: null, bekler: false, kurul: false };
        break;
      }
      notlar.push(vekil !== null && sinir !== null && !yeter(sinir, deger)
        ? `Vekil ${GOREVLI_ADLARI[vekil]} bu işte ${kadarYaz(is.olcu, sinir)} onaylar. ${degerYaz(is.olcu, deger)} için yetmez, iş bir üst role gider.`
        : `${GOREVLI_ADLARI[rol]} ve vekili yerinde değil, iş bir üst role gider.`);
    }
    rol = ustRol(is, rol);
  }

  const ikiImza = ciftImzaMi(is, soru.deger);
  if (!ikiImza) return { imzalar: [ilk], ikiImza, asil, notlar };
  const ikinci = ikinciImza(is, ilk.gorevli, yok);
  // Kurul kararı tektir; iki imza da kurula kalırsa bir adım yazılır.
  if (ilk.kurul && ikinci.kurul) return { imzalar: [ilk], ikiImza, asil, notlar };
  return { imzalar: is.tur === 'cift-sabit' ? [ikinci, ilk] : [ilk, ikinci], ikiImza, asil, notlar };
}

// Tutar büyürse imzanın ilk değişeceği yer: en yakın sınır ya da çift imza eşiği ve onu bir kuruş aşınca imzalayanlar.
export function sonrakiEsik(is: HesapIsi, deger: bigint): { esik: bigint; imzalayanlar: ImzaGorevlisi[] } | null {
  if (is.olcu === 'yok') return null;
  const esikler = [...onaylayanlar(is).map((h) => h.ustSinir), is.ciftImzaEsigi].flatMap((e) => (e === null ? [] : [kurus(e)])).filter((e) => e >= deger);
  if (esikler.length === 0) return null;
  const esik = esikler.reduce((a, b) => (a < b ? a : b));
  return { esik, imzalayanlar: imzaYolu(is, { deger: esik + 1n }).imzalar.map((i) => i.gorevli) };
}

/* ---------------- hücrenin yazısı ---------------- */

export interface HucreYazisi {
  ust: string;
  alt: string | null;
  // Finans Müdürü ile birlikte imzalanır.
  ikiImza: boolean;
  // Hücrenin aralığı çift imza eşiğini içeriyorsa eşik üstünün yazısı; `ust` eşiğe kadar olan kısımdır.
  esikUstu: string | null;
}

export const VEKIL_YAZISI: Readonly<Record<(typeof IMZA_VEKILLERI)[number], string>> = {
  'diger-sef': 'diğer şef', 'birim-sefi': 'Birim Şefi', 'diger-mudur': 'diğer müdür', 'muhasebe-muduru': 'Muhasebe Müdürü',
  'genel-mudur-yardimcisi': 'Genel Müdür Yardımcısı', 'genel-mudur': 'Genel Müdür', yok: 'yok',
};

function vekilNotu(is: HesapIsi, h: ImzaHucresi): string | null {
  if (h.rol === 'yonetim-kurulu') return 'Kurul kararı';
  if (h.vekil === null) return null;
  if (h.vekil === 'yok') return 'Vekili yok, beklenir';
  return `Vekil: ${VEKIL_YAZISI[h.vekil]}${h.vekilSiniri === null ? '' : `, ${kadarYaz(is.olcu, kurus(h.vekilSiniri))}`}`;
}

export function hucreYazisi(is: HesapIsi, rol: ImzaRolu): HucreYazisi | null {
  const h = hucreBul(is, rol);
  if (h === null) return null;
  const yazi = (ust: string, ek: Partial<HucreYazisi> = {}): HucreYazisi => ({ ust, alt: null, ikiImza: false, esikUstu: null, ...ek });
  if (h.eylem === 'hazirlar') return yazi('Hazırlar');
  if (h.eylem === 'gorus') return yazi('Görüş verir');
  if (h.eylem === 'metin') return yazi(h.metin ?? '', { alt: h.altMetin, ikiImza: h.birlikte });
  const alt = vekilNotu(is, h);
  if (h.eylem === 'birinci-imza') return yazi('1. imza', { alt, ikiImza: true });
  const sinir = sinirDegeri(h.ustSinir);
  const onceki = oncekiSinir(is, rol);
  // Sınırsız rolde "üstü" yalnız kurulda ve her zaman çift imzalı işte yazılır; ötekiler küçük tutarı da onaylayabilir.
  const ustuYazilir = rol === 'yonetim-kurulu' || is.tur === 'cift-sabit';
  const aralik = h.metin ?? (is.olcu === 'yok' ? (is.tur === 'kisiye-gore' && h.altMetin !== null ? `Onaylar: ${h.altMetin}` : 'Onaylar') : sinir !== null ? kadarYaz(is.olcu, sinir) : ustuYazilir ? limitAraligi(is, h) : 'Sınırsız');
  if (is.tur === 'cift-sabit') return yazi(`2. imza, ${aralik}`, { alt, ikiImza: true });
  if (is.ciftImzaEsigi === null) return yazi(aralik, { alt });
  const esik = kurus(is.ciftImzaEsigi);
  if (onceki !== null && onceki >= esik) return yazi(aralik, { alt, ikiImza: true });
  if (sinir === null || sinir > esik) return yazi(kadarYaz(is.olcu, esik), { alt, esikUstu: aralik });
  return yazi(aralik, { alt });
}

/* ---------------- bir görevlinin bütün işleri ---------------- */

export interface YetkiSatiri<I> { is: I; sinir: string; aciklama: string }
export interface YetkiGruplari<I> { onaylar: YetkiSatiri<I>[]; ikinciImza: YetkiSatiri<I>[]; vekil: YetkiSatiri<I>[]; hazirlar: I[]; gorus: I[] }

// "Diğer şef" aynı görevdeki başka kişidir: Birim Şefi'nin kartında vekillik olarak görünür.
const AYNI_GOREV: Readonly<Partial<Record<ImzaGorevlisi, ImzaVekili>>> = { 'birim-sefi': 'diger-sef', 'birim-muduru': 'diger-mudur' };

export function yetkiGruplari<I extends HesapIsi>(isler: readonly I[], gorevli: ImzaGorevlisi): YetkiGruplari<I> {
  const g: YetkiGruplari<I> = { onaylar: [], ikinciImza: [], vekil: [], hazirlar: [], gorus: [] };
  for (const is of isler) {
    for (const h of is.hucreler) {
      if (h.rol === gorevli) {
        if (h.eylem === 'hazirlar') g.hazirlar.push(is);
        else if (h.eylem === 'gorus') g.gorus.push(is);
        else {
          const y = hucreYazisi(is, h.rol);
          if (y === null) continue;
          const aciklama = y.esikUstu !== null && is.ciftImzaEsigi !== null
            ? `${degerYaz(is.olcu, kurus(is.ciftImzaEsigi))} üstü çift imza`
            : h.eylem === 'metin' ? y.alt ?? '' : y.ikiImza ? 'Çift imza' : 'Tek imza';
          g.onaylar.push({ is, sinir: y.esikUstu ?? y.ust, aciklama });
        }
      }
      const vekil = vekilGorevlisi(h);
      if (vekil === null || (vekil !== gorevli && vekil !== AYNI_GOREV[gorevli])) continue;
      const sinir = is.olcu === 'yok' ? null : vekilSiniri(h);
      g.vekil.push({
        is, sinir: sinir === null ? 'Onaylar' : kadarYaz(is.olcu, sinir),
        aciklama: vekil === gorevli ? `${GOREVLI_ADLARI[h.rol]} yerine` : `${GOREVLI_ADLARI[vekil]} yerine`,
      });
    }
    if (is.ciftImzaEsigi !== null && is.tur === 'standart' && (gorevli === 'finans-muduru' || gorevli === 'muhasebe-muduru')) {
      g.ikinciImza.push({ is, sinir: `${degerYaz(is.olcu, kurus(is.ciftImzaEsigi))} üstü`, aciklama: gorevli === 'finans-muduru' ? 'İkinci imza' : 'Finans Müdürü yerine' });
    }
  }
  return g;
}

// Rolün işlere göre vekilleri; belgede geçiş sırasıyla. Onayladığı iş yoksa rol listede yoktur.
export function rolVekilleri(isler: readonly HesapIsi[]): { rol: ImzaRolu; vekiller: string[] }[] {
  return IMZA_ROLLERI.flatMap((rol): { rol: ImzaRolu; vekiller: string[] }[] => {
    const hucreler = isler.flatMap((is) => { const h = hucreBul(is, rol); return h !== null && (h.eylem === 'onaylar' || h.eylem === 'birinci-imza') ? [h] : []; });
    if (hucreler.length === 0) return [];
    if (rol === 'yonetim-kurulu') return [{ rol, vekiller: ['Vekili yoktur, kurul kararı gerekir'] }];
    const vekiller = new Set(hucreler.flatMap((h) => (h.vekil === null ? [] : [h.vekil === 'yok' ? 'vekili yok, beklenir' : VEKIL_YAZISI[h.vekil]])));
    return vekiller.size === 0 ? [] : [{ rol, vekiller: [...vekiller] }];
  });
}

/* ---------------- arama ---------------- */

const SADE: Readonly<Record<string, string>> = { â: 'a', ç: 'c', ğ: 'g', ı: 'i', î: 'i', ö: 'o', ş: 's', ü: 'u', û: 'u' };
const sade = (m: string): string => m.toLocaleLowerCase('tr-TR').replace(/[âçğıîöşüû]/g, (h) => SADE[h] ?? h);

// Yazılan her sözcük işin adında, bölümünde, açıklamasında ya da arama sözcüklerinde geçer; Türkçe harf ayrımı yapılmaz.
export function isAramayaUyarMi(is: Pick<ImzaIsi, 'ad' | 'bolum' | 'aciklama' | 'aramaSozcukleri'>, aranan: string): boolean {
  const metin = sade([is.ad, is.bolum, is.aciklama, is.aramaSozcukleri].filter((m) => m !== null).join(' '));
  return sade(aranan).split(/\s+/).every((s) => metin.includes(s));
}
