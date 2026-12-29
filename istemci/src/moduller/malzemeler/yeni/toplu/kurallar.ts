// Toplu eklemenin saf kuralları: satırın hücrelerinden kart taslağı. Denetim yeniden yazılmaz; Excel girişinin kuralları (`xlPlan`, `benzerKartlar`) ve
// aramanın yazı okuyucusu (`metinAyristir`) kullanılır.
import { sade } from '../../../../ortak/arayuz/duzenlenir-tablo.ts';
import type { SecimSutunu, YazmaOlayi } from '../../../../ortak/arayuz/index.ts';
import { satirKaydi, type PlanSatiri } from '../katalog/excel.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { Firma, KartKaydi } from '../tipler.ts';
import type { FirmaEslesmesi } from './firma.ts';

export type TopluTur = 'hammadde' | 'sarf' | 'yarimamul' | 'mamul';
export type Alan = 'tur' | 'metin' | 'kat' | 'cesit' | 'birim' | 'ted' | 'erp' | 'resim';
export interface TopluSatir {
  id: string;
  h: Partial<Record<Alan, string>>;
  // Aynı malzemeye rağmen ayrı kart açma nedeni; satırın kimliğini belirleyen alan değişince düşer.
  gerekce?: string;
  // Neden, adı farklı aynı çeşit için yazıldı; sonradan adı da aynı olan bir malzeme çıkarsa ona sayılmaz.
  gerekceAd?: true;
  // Kartın kimliği ilk kayıt isteğinden önce verilir ve değişmez: cevabı kaybolan istek yinelenince ikinci kart açılmaz.
  kart?: string;
  ret?: string;
  // Kart sunucuda var ama içeriği tablodakinden başka; satır bir daha gönderilmez.
  farkli?: true;
  kod?: string;
}

export const SATIR_SINIRI = 200;
export const GEREKCE_EN_AZ = 10;
const ILK_SATIR = 20;
const BOS_PAY = 3;

export const TUR_ADI: Readonly<Record<TopluTur, string>> = { hammadde: 'Hammadde', sarf: 'Sarf', yarimamul: 'Yarı mamul', mamul: 'Mamul' };
const TURLER = Object.keys(TUR_ADI) as TopluTur[];
const YABANCI_TUR = ['Demirbaş', 'Hizmet', 'Ticari mal'];

export const SUTUNLAR: Readonly<Record<Alan, SecimSutunu>> = {
  tur: { anahtar: 'tur', baslik: 'Malzeme türü', esAdlar: ['Kart türü', 'Tür'] },
  metin: { anahtar: 'metin', baslik: 'Malzeme / ad', esAdlar: ['Malzeme', 'Malzeme adı', 'Ad', 'Tanım', 'Stok adı', 'Parça adı', 'Ürün adı'] },
  kat: { anahtar: 'kat', baslik: 'Kategori / tip', esAdlar: ['Kategori', 'Tip', 'Parça tipi'] },
  cesit: { anahtar: 'cesit', baslik: 'Çeşit' },
  birim: { anahtar: 'birim', baslik: 'Birim', esAdlar: ['Stok birimi'] },
  ted: { anahtar: 'ted', baslik: 'Tedarikçi', esAdlar: ['Firma', 'Tedarikçi firma'] },
  erp: { anahtar: 'erp', baslik: 'ERP kodu', esAdlar: ['Eski kod', 'Logo kodu', 'Eski / ERP kodu'] },
  resim: { anahtar: 'resim', baslik: 'Teknik resim no', esAdlar: ['Resim no', 'Çizim no'] },
};
// Bu tabloda yeri olmayan sütunlar: başlıklı yapıştırmada adıyla tanınır, yazılmadığı söylenir.
export const TABLODA_OLMAYAN: readonly SecimSutunu[] = [
  { anahtar: 'x-kod', baslik: 'Stok kodu' }, { anahtar: 'x-kalite', baslik: 'Kalite', esAdlar: ['Kalite kodu'] }, { anahtar: 'x-form', baslik: 'Form' },
  { anahtar: 'x-olcu', baslik: 'Ölçü', esAdlar: ['Ebat', 'Ölçü (mm)'] }, { anahtar: 'x-durum', baslik: 'Durum', esAdlar: ['Kondisyon'] }, { anahtar: 'x-marka', baslik: 'Marka' },
  { anahtar: 'x-not', baslik: 'Not', esAdlar: ['Notlar', 'Açıklama'] }, { anahtar: 'x-rev', baslik: 'Rev', esAdlar: ['Revizyon'] },
];

export const turBul = (metin: string): TopluTur | null => TURLER.find((t) => sade(TUR_ADI[t]) === sade(metin) || `${sade(TUR_ADI[t])}malzemesi` === sade(metin) || `${sade(TUR_ADI[t])}malzeme` === sade(metin)) ?? null;

// Satır kimliği yalnız açık tablodadır, saklanmaz.
let sayac = 0;
export const bosSatir = (): TopluSatir => ({ id: `s${String(++sayac)}`, h: {} });
export const doluMu = (s: TopluSatir): boolean => Object.values(s.h).some((v) => v.trim() !== '');

// Altta hep yazacak boş satır durur.
export function bosluEkle(l: readonly TopluSatir[]): TopluSatir[] {
  const sonDolu = l.findLastIndex((s) => doluMu(s) || s.kod !== undefined);
  const hedef = Math.min(SATIR_SINIRI, Math.max(ILK_SATIR, sonDolu + 1 + BOS_PAY));
  return l.length >= hedef ? [...l] : [...l, ...Array.from({ length: hedef - l.length }, bosSatir)];
}

const KIMLIK_ALANLARI: ReadonlySet<string> = new Set<Alan>(['tur', 'metin', 'kat', 'cesit', 'erp', 'resim']);
export function hucreYaz(s: TopluSatir, alan: Alan, metin: string): TopluSatir {
  const { ret: _ret, ...kalan } = s;
  const h = { ...s.h };
  if (metin.trim() === '') delete h[alan]; else h[alan] = metin.trim();
  const y: TopluSatir = { ...kalan, h };
  if (KIMLIK_ALANLARI.has(alan)) { delete y.gerekce; delete y.gerekceAd; }
  // Sunucuda başka içerikle duran kartın satırı düzenlense de o kart değişmez; nedeni kalkmaz.
  if (s.farkli && s.ret !== undefined) y.ret = s.ret;
  return y;
}

export function olayUygula(l: readonly TopluSatir[], olay: YazmaOlayi): TopluSatir[] {
  const degisen = new Map<string, TopluSatir>();
  const bul = new Map(l.map((s) => [s.id, s]));
  for (const x of olay.hucreler) {
    const s = degisen.get(x.satir) ?? bul.get(x.satir);
    if (s && s.kod === undefined) degisen.set(x.satir, hucreYaz(s, x.sutun as Alan, x.metin));
  }
  const yeni = olay.yeniSatirlar.map((y) => Object.entries(y.hucreler).reduce((s, [k, v]) => hucreYaz(s, k as Alan, v.metin), bosSatir()));
  return bosluEkle([...l.map((s) => degisen.get(s.id) ?? s), ...yeni].slice(0, SATIR_SINIRI));
}

export type SonucTuru = 'bos' | 'hazir' | 'uyari' | 'eksik' | 'ayni' | 'hata' | 'kayitli';
export interface Sonuc {
  tur: SonucTuru;
  // Kontrol sütunundaki kısa söz.
  kisa: string;
  neden: string;
  hucre: Alan | null;
  ad: string;
  // Tür yazılmadı, malzemeden anlaşıldı.
  okunanTur: TopluTur | null;
  plan: PlanSatiri | null;
  // Aynı malzemenin bulunduğu yerler: stok kodu ya da "3. satır".
  ayni: string[];
  // Aynı yerler, karta yazılacak biçimde: tablodaki satırın kodu ancak o satır açılınca belli olur.
  ayniKartlar: readonly ({ kod: string } | { satir: string })[];
  // Hepsi yalnız kategori ve özelliği aynı, adı başka sarf. Tabloda özel alan olmadığından aynı çeşidin farklı malzemeleri burada buluşur; neden bir kez yazılır.
  adFarkli: boolean;
}
export const yerler = (l: readonly string[]): string => (l.length <= 3 ? l.join(', ') : `${l.slice(0, 3).join(', ')} ve ${String(l.length - 3)} yer daha`);

interface Eksik { hata: boolean; hucre: Alan; kisa: string; neden: string }
interface Cozum { tur: TopluTur; okunanTur: TopluTur | null; r: Record<string, unknown>; sorun: Eksik | null; uyari: string }

const eksik = (hucre: Alan, kisa: string, ek = 'satır tamamlanınca kaydedilir'): Eksik => ({ hata: false, hucre, kisa, neden: `${kisa}; ${ek}` });
const hatali = (hucre: Alan, kisa: string, neden: string): Eksik => ({ hata: true, hucre, kisa, neden });

// Yazı okuyucusu binlik boşluğu, noktalı binliği ve "50 mm x 3000" ayracını bilmez; ölçü eksik ya da yanlış okunmasın.
export const olcuYazimi = (m: string): string => m
  .replace(/(?<![\d.,])(\d{1,3}(?:\.\d{3})+),(\d+)/g, (_, b: string, k: string) => `${b.replace(/\./g, '')},${k}`)
  .replace(/(?<=[xX×*øØ⌀]\s*)(\d{1,3})((?: \d{3})+)(?![\d.,])/g, (_, a: string, k: string) => a + k.replace(/ /g, ''))
  .replace(/(\d)\s*mm\s*(?=[xX×*])/gi, '$1');
// "1.500" bin beş yüz de bir buçuk da olabilir. W.Nr. (1.4301) dört hanelidir, buraya düşmez.
export const belirsizOlcu = (m: string): string | null => /(?<![\d.,])[1-9]\d{0,2}\.\d{3}(?![\d.,])/.exec(m)?.[0] ?? null;

const KULLANILMAYAN: Readonly<Record<TopluTur, readonly Alan[]>> = { hammadde: ['kat', 'cesit', 'resim'], sarf: ['resim'], yarimamul: ['cesit', 'ted'], mamul: ['kat', 'cesit', 'ted'] };
export const satirTuru = (s: TopluSatir, sonuc?: Sonuc): TopluTur | null => turBul(s.h.tur ?? '') ?? sonuc?.okunanTur ?? null;
export const kullanilirMi = (tur: TopluTur | null, alan: Alan): boolean => tur === null || !KULLANILMAYAN[tur].includes(alan);

export function cozumle(s: TopluSatir, b: KuralBaglami): Cozum {
  const h = s.h;
  const metin = (h.metin ?? '').trim();
  const c: Cozum = { tur: 'hammadde', okunanTur: null, r: {}, sorun: null, uyari: '' };
  const ile = (sorun: Eksik): Cozum => ({ ...c, sorun });
  const p = K.metinAyristir(olcuYazimi(metin), b);
  if (h.tur) {
    const t = turBul(h.tur);
    if (t === null) {
      const yabanci = YABANCI_TUR.find((x) => sade(x) === sade(h.tur!));
      return ile(yabanci
        ? hatali('tur', `${yabanci} eklenmez`, `${yabanci} bu tabloda eklenmez; "Yeni malzeme" ile açılır`)
        : hatali('tur', 'Tür bilinmiyor', `"${h.tur}" malzeme türü değil: Hammadde, Sarf, Yarı mamul ya da Mamul yaz`));
    }
    c.tur = t;
  } else if (p.grade) c.okunanTur = 'hammadde';
  else return ile(metin === '' ? eksik('metin', 'Malzeme yazılmadı') : eksik('tur', 'Tür seçilmedi'));
  if (metin === '') return ile(eksik('metin', c.tur === 'hammadde' ? 'Malzeme yazılmadı' : 'Ad yazılmadı'));

  if (h.birim) {
    // Listede olmayan birimi sunucu kabul etmez; satır gönderilip dönmesin.
    const birim = secenekler(c.tur, s, 'birim', b).find((x) => sade(x) === sade(h.birim!));
    if (birim === undefined) return ile(hatali('birim', 'Birim listede yok', `"${h.birim}" birim listesinde yok; listeden seç ya da boş bırak`));
    c.r['com.birim'] = birim;
  }
  if (h.erp) c.r['com.eskiKod'] = h.erp;
  const bosa = (Object.keys(h) as Alan[]).filter((a) => !kullanilirMi(c.tur, a)).map((a) => SUTUNLAR[a].baslik);
  if (bosa.length > 0) c.uyari = `${TUR_ADI[c.tur]} kartında ${bosa.join(', ')} yok; yazılan karta geçmez`;
  if (h.ted && kullanilirMi(c.tur, 'ted')) c.r['com.ted'] = h.ted;

  if (c.tur !== 'hammadde') {
    c.r[c.tur === 'sarf' ? 'com.ad' : 'g.ad'] = metin;
    if (h.kat && c.tur !== 'mamul') c.r[c.tur === 'sarf' ? 'g.kat' : 'g.tip'] = h.kat;
    if (h.cesit && c.tur === 'sarf') c.r['g.tur'] = h.cesit;
    if (h.resim && c.tur !== 'sarf') c.r['g.resim'] = h.resim;
    if (c.tur === 'sarf' && !h.kat) return ile(eksik('kat', 'Kategori seçilmedi'));
    return c;
  }

  const belirsiz = belirsizOlcu(olcuYazimi(metin));
  if (belirsiz) return ile(hatali('metin', `${belirsiz} belirsiz`, `${belirsiz} belirsiz: ${belirsiz.replace('.', '')} mi, ${belirsiz.replace('.', ',')} mi?`));
  if (!p.grade) return ile(eksik('metin', 'Kalite anlaşılmadı', 'kaliteyi de yaz, örneğin 6082 T6 Ø50x3000'));
  const form = p.form ? b.t.FORMS[p.form] : undefined;
  if (!form) return ile(eksik('metin', 'Form anlaşılmadı', 'çubuk için Ø50x3000, ötekiler için lama, levha, boru gibi adını yaz'));
  const yok = form.dims.find(([k]) => p.varsayilanOlcu.includes(k) || p.dims[k] === undefined);
  if (yok) return ile(eksik('metin', `${yok[1]} yazılmadı`));
  c.r['aileSinif'] = b.t.FAMS[p.fam ?? '']?.ad;
  c.r['grade'] = p.grade;
  c.r['form'] = form.ad;
  for (const [k] of form.dims) c.r[`dims.${k}`] = p.dims[k];
  for (const [k, v] of Object.entries(p.opts)) if (typeof v === 'string' && v !== '') c.r[`opts.${k}`] = v;
  if (p.kalan.length > 0) c.uyari = `Okunamayan yazı: ${p.kalan.join(' ')}`;
  return c;
}

// Hücrenin öneri listesi; tür seçilince o türün listesidir.
export function secenekler(tur: TopluTur | null, s: TopluSatir, alan: Alan, b: KuralBaglami): string[] {
  if (alan === 'tur') return Object.values(TUR_ADI);
  if (tur === null || !kullanilirMi(tur, alan)) return [];
  if (alan === 'cesit') {
    const kat = Object.values(b.t.SARF_KAT).find((x) => sade(x.ad) === sade(s.h.kat ?? ''));
    return ((kat?.alanlar ?? []).find((a) => a.k === 'tur')?.opts ?? []).map(String);
  }
  const kolon = alan === 'birim' ? 'com.birim' : alan === 'kat' ? (tur === 'sarf' ? 'g.kat' : 'g.tip') : null;
  const c = kolon === null ? undefined : K.cekirdek(b).xlKolonlar(tur).find((x) => x.id === kolon);
  return Array.isArray(c?.liste) ? c.liste : [];
}

const EKSIK_ALAN = /^Eksik zorunlu alan: (.+)$/;
// Kuralın hatasını tablonun hücresine bağlar. Tabloda sütunu olmayan zorunlu alan burada doldurulamaz: satır beklemesin, yolu söylensin.
export function kuralSorunu(c: Pick<Cozum, 'tur'>, s: TopluSatir, hatalar: readonly string[], b: KuralBaglami): Eksik | null {
  if (hatalar.length === 0) return null;
  const adlar = [...new Set(hatalar.flatMap((x) => EKSIK_ALAN.exec(x)?.[1]?.split(', ') ?? []))];
  if (adlar.length > 0) {
    const kat = Object.values(b.t.SARF_KAT).find((x) => sade(x.ad) === sade(s.h.kat ?? ''));
    const cesitAdi = (kat?.alanlar ?? []).find((a) => a.k === 'tur')?.ad;
    const yeri = (ad: string): Alan | null => (c.tur === 'sarf' && ad === cesitAdi ? 'cesit' : c.tur === 'yarimamul' && sade(ad).includes('tip') ? 'kat' : null);
    const disarida = adlar.filter((x) => yeri(x) === null);
    if (disarida.length > 0) return hatali('kat', `${disarida[0]!} gerekli`, `${disarida.join(', ')} bu tabloda yok; bu malzemeyi "Yeni malzeme" ile ekle`);
    const alan = yeri(adlar[0]!)!;
    return eksik(alan, alan === 'cesit' ? 'Çeşit yazılmadı' : `${adlar[0]!} seçilmedi`);
  }
  const ilk = hatalar[0]!;
  if (/kategorisi/.test(ilk)) return hatali('kat', 'Kategori bulunamadı', ilk);
  return hatali('metin', c.tur === 'hammadde' ? 'Ölçü hatalı' : 'Hatalı', ilk);
}

// Tedarikçi denetimi satırın sonucuna sonradan eklenir: arama sunucudan gelir, satırın öteki denetimini bekletmez.
export function tedarikciIsle(x: Sonuc, s: TopluSatir, e: FirmaEslesmesi | undefined): Sonuc {
  const ad = s.h.ted?.trim() ?? '';
  if (ad === '' || e === undefined || e.durum === 'bulundu' || !('com.ted' in (x.plan?.r ?? {}))) return x;
  // Reddedilen satır da aramayı bekler: firmasız giderse sunucudaki kartından farklı sayılırdı.
  if (e.durum === 'araniyor' && (x.tur === 'hazir' || x.tur === 'uyari' || (x.tur === 'hata' && s.ret !== undefined && !s.farkli))) return { ...x, tur: 'eksik', kisa: 'Tedarikçi aranıyor', neden: `"${ad}" firma kartlarında aranıyor`, hucre: 'ted' };
  if (!(x.tur === 'hazir' || x.tur === 'uyari')) return x;
  const neden = e.durum !== 'yok' ? `"${ad}" firma kartlarında aranamadı; ad yazı olarak kalır, firmaya bağlanmaz`
    : `"${ad}" adında tek bir tedarikçi firma bulunamadı; ad yazı olarak kalır, firmaya bağlanmaz${e.adaylar.length > 0 ? `. Yakın: ${e.adaylar.slice(0, 3).map((f) => f.ad).join(', ')}` : ''}`;
  return { ...x, tur: 'uyari', kisa: x.tur === 'hazir' ? 'Tedarikçi bağlanmadı' : x.kisa, neden: x.neden === '' ? neden : `${x.neden}. ${neden}`, hucre: 'ted' };
}

export interface LogodakiKod { kod: string; ad: string | null }
// Nokta ve tire kodun parçasıdır, atılmaz.
export const sadeKod = (kod: string): string => kod.replace(/\s+/g, '').toLocaleLowerCase('tr');
// Logo'daki kod yalnız uyarır, kaydı durdurmaz. Kod tabloda ya da katalogda ikinci kez geçiyorsa benzer kart kuralı zaten "aynısı" der.
export function logoKoduIsle(x: Sonuc, s: TopluSatir, logoda: LogodakiKod | undefined): Sonuc {
  if (!s.h.erp || logoda === undefined || !(x.tur === 'hazir' || x.tur === 'uyari')) return x;
  const neden = `"${logoda.kod}" Logo'da var${logoda.ad === null ? '' : `: ${logoda.ad}`}`;
  return { ...x, tur: 'uyari', kisa: x.tur === 'hazir' ? 'Logo\'da var' : x.kisa, neden: x.neden === '' ? neden : `${x.neden}. ${neden}`, hucre: x.hucre ?? 'erp' };
}

export function kartHazirla(sonuc: Sonuc, s: TopluSatir, firma: Firma | null, verilenKodlar: string[], b: KuralBaglami): KartKaydi {
  const k = satirKaydi({ ...sonuc.plan!, mukerrer: sonuc.ayni }, verilenKodlar, s.gerekce ?? '', b);
  const son = k.rev?.at(-1);
  if (son) son.not = 'Toplu ekleme';
  const com = firma === null ? k.com : { ...k.com, ted: firma.ad, tedId: firma.id };
  return { ...k, id: s.kart!, com, onay: { durum: 'taslak' } };
}

// Kartta kalıcı duran kayıt satır numarası değil stok kodu taşır; kartı açılmamış satır yazılmaz.
export function ayniKodlariYaz(kayit: KartKaydi, ayniKartlar: Sonuc['ayniKartlar'], satirlar: readonly TopluSatir[]): KartKaydi {
  if (!kayit.mukerrerOnay) return kayit;
  const kartlar = ayniKartlar.flatMap((x) => ('kod' in x ? [x.kod] : satirlar.find((s) => s.id === x.satir)?.kod ?? []));
  return { ...kayit, mukerrerOnay: { ...kayit.mukerrerOnay, kartlar } };
}

// Yalnız tablonun yazdığı alanlar karşılaştırılır: kod, onay damgası, geçmiş ve zaman sunucunundur.
const KART_ALANLARI = ['tur', 'fam', 'cls', 'grade', 'form', 'dims', 'opts', 'g', 'stds', 'tol'] as const;
const TICARI_ALANLAR = ['ad', 'birim', 'eskiKod', 'ted', 'tedId'] as const;
const bosMu = (v: unknown): boolean => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
function esit(a: unknown, b: unknown): boolean {
  if (bosMu(a) || bosMu(b)) return bosMu(a) && bosMu(b);
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>; const y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => esit(x[k], y[k]));
}
export function icerikAyniMi(gonderilen: KartKaydi, sunucudaki: KartKaydi): boolean {
  return KART_ALANLARI.every((k) => esit(gonderilen[k], sunucudaki[k]))
    && TICARI_ALANLAR.every((k) => esit((gonderilen.com as unknown as Record<string, unknown>)[k], (sunucudaki.com as unknown as Record<string, unknown>)[k]));
}
