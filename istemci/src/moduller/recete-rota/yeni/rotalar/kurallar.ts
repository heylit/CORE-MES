import { sartnameDegerleriMetni } from '#paylasilan/sartname-degeri.ts';
import { FIRMADA_MUAYENE_ADI, FIRMADA_MUAYENE_YERI, MUAYENE_TANIMI_YOK, muayeneTanimiMetni, type MuayeneTanimi, type MuayeneYeri } from '#paylasilan/kaynakta-muayene.ts';
import { FASON_TURU_ADLARI, KONTROL_IKI_KEZ, KONTROL_TIPI_KODU, donusKontroluOku, fasonTuruVarsayilani, kontrolTipiMi } from '#paylasilan/fason-kontrol.ts';
import { dalDenetle, dalliMi, oncullerCikar } from '#paylasilan/sozlesme/rota-dal-kurali.ts';
import type { DurumMalzemesi, DurumRotaAdimi, DurumRotaRevizyonu } from '#paylasilan/sozlesme/recete-rota.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { HamOnerisiCevabi, PatlatmaOnizlemeCevabi, RevizyonSartnameleriCevabi, SartnameKapsami, SartnameOzeti } from '#paylasilan/sozlesme/rota.ts';

// R1 saf kuralları (205 a): bugünkü ekranın tarayıcı kuralları (rotaEksikleri, islemSuresiEksik, girdiOlur, stepFactors, matCost) ve
// rota düzenlemesi. Veri bağlı durumun biçimidir (prototipin `st` alan adları). Kural ve yetki sahibinin ucundadır; buradakiler ekranın
// önceden göstermesi ve kaydet gövdesini kurmasıdır.

export type Malzeme = DurumMalzemesi;
export type Operasyon = NonNullable<DurumCevabi['opdefs']>[number];
export type Istasyon = NonNullable<DurumCevabi['stations']>[number];
export type Makine = NonNullable<DurumCevabi['machines']>[number];
export type IsMerkezi = NonNullable<DurumCevabi['wcs']>[number];
export type Revizyon = DurumRotaRevizyonu;
export type RevDurumu = Revizyon['status'];
// Yeni eklenen adımın OP numarası yoktur; sunucu kaydette verir. Kimlik ekranın geçici kimliğidir.
// sartnameKaynagi: başka üründen alınan, henüz kaydedilmemiş adımın geldiği revizyon ve OP; şartnamesini kayıtta sunucu oradan getirir.
export interface SartnameKaynagi { revizyonId: number; opNo: number; operasyonId?: number }
export type Adim = Omit<DurumRotaAdimi, 'opNo'> & { opNo: number | null; sartnameKaynagi?: SartnameKaynagi };
export type Giren = Adim['ins'][number];
export type YanUrun = Adim['outs'][number];
export type Bagimlilik = Adim['dep'];

export const TUR_KISA: Readonly<Record<string, string>> = { ham: 'HM', yari: 'YM', mamul: 'MM' };
export const TUR_ADI: Readonly<Record<string, string>> = {
  ham: 'Ham madde', yari: 'Yarı mamul', mamul: 'Mamul', sarf: 'Sarf malzemesi', demirbas: 'Demirbaş', hizmet: 'Hizmet',
};
export const REV_DURUMU: Readonly<Record<RevDurumu, string>> = { taslak: 'Taslak', onay: 'Onay bekliyor', yururlukte: 'Yürürlükte', onayli: 'Onaylı' };
export const BAGIMLILIK_SIRASI: readonly Bagimlilik[] = ['bagimli', 'ortulu', 'bagimsiz'];
// Operasyon grupları bugünkü ekranın sırasıyla (İstasyonlar'ın grup kodları); durumdaki grup adı önceliklidir.
export const OP_GRUPLARI: readonly (readonly [string, string])[] = [
  ['KES', 'Kesim'], ['SKL', 'Şekillendirme'], ['TAL', 'Talaşlı imalat'], ['KYN', 'Kaynak'], ['ISL', 'Isıl işlem'], ['YZY', 'Yüzey hazırlık'],
  ['KAP', 'Kaplama'], ['BOY', 'Boya'], ['MRK', 'Markalama'], ['MON', 'Montaj'], ['KAL', 'Kalite kontrol'], ['PAK', 'Paketleme ve sevk'], ['FAS', 'Fason'],
];

// Rota modülünün önizlemesi malzeme türünü katalog adıyla verir (hammadde, yarimamul); ekran kısa adı ve rengi yerel türden alır.
const SUNUCU_TURU: Readonly<Record<string, string>> = { hammadde: 'ham', yarimamul: 'yari' };
export const yerelTur = (tur: string): string => SUNUCU_TURU[tur] ?? tur;
export const turKisa = (tur: string): string => TUR_KISA[yerelTur(tur)] ?? tur;
export const kucuk = (m: string): string => m.toLocaleLowerCase('tr-TR');
// Ürün seçiminin araması: yazılan her sözcük kodda ya da adda geçmelidir. Kodlar ASCII büyük harflidir ("EKIP"); ı ile i eş sayılır.
export function urunAra(m: { code: string; name: string }, aranan: string): boolean {
  const sade = (x: string) => kucuk(x).replace(/ı/g, 'i');
  const metin = sade(`${m.code} ${m.name}`);
  return sade(aranan).split(/\s+/).every((p) => metin.includes(p));
}

/* ---------------- süreler ---------------- */

export const sureSayisi = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
// Çevrim = işlem + değişim (dk / baz miktar); boş alan toplama girmez, sıfır uydurulmaz.
export const cevrimToplami = (islem: number | null, degisim: number | null): number => (sureSayisi(islem) ?? 0) + (sureSayisi(degisim) ?? 0);
export function degisimOrani(islem: number | null, degisim: number | null): number | null {
  const i = sureSayisi(islem); const d = sureSayisi(degisim);
  return i === null || d === null || !(i > 0) ? null : (d / i) * 100;
}
const SURE_ETIKETI = { hazirlik: 'Hazırlık', islem: 'İşlem', degisim: 'Değişim' } as const;
export type SureAlani = keyof typeof SURE_ETIKETI;
// Teorik süre girişi: boş metin boştur (null); geçersizde ileti döner ve alan boş kalır.
export function sureGirisi(ham: string, alan: SureAlani): { ok: true; deger: number | null } | { ok: false; deger: null; ileti: string } {
  const metin = ham.trim();
  if (metin === '') return { ok: true, deger: null };
  if (!/^[0-9]+([.,][0-9]+)?$/.test(metin)) {
    return { ok: false, deger: null, ileti: `${SURE_ETIKETI[alan]} süresi sıfır ya da sıfırdan büyük bir sayı olmalı; alan boş bırakıldı.` };
  }
  return { ok: true, deger: parseFloat(metin.replace(',', '.')) };
}
// Operasyon tipinin sahibine giden süre metni (İstasyonlar ondalık metin ister).
export const sureMetni = (n: number | null, ondalik: number): string | null => (n === null ? null : String(Math.round(n * 10 ** ondalik) / 10 ** ondalik));
export function sayiGirisi(ham: string): number | null {
  const m = ham.trim().replace(',', '.');
  if (m === '') return null;
  const n = Number(m);
  return Number.isFinite(n) ? n : null;
}

/* ---------------- rota ---------------- */

export const sirali = (adimlar: readonly Adim[]): Adim[] => [...adimlar].sort((a, b) => a.seq - b.seq);
export const yenidenNumarala = (adimlar: readonly Adim[]): Adim[] => adimlar.map((a, i) => ({ ...a, seq: (i + 1) * 10 }));
// Statünün adı adımın OP numarasıdır; yeni adımda sırası.
// Gösterilen OP numarası adımın sırasıdır (10, 20, 30; 3252 b): ekleme, silme ve taşımada hemen yeniden dizilir, kayıt aynı numarayı verir.
// `opNo` kayıtlı numaradır; yalnız adımın hangi operasyon olduğunu sunucuya söyler.
export const statuNo = (a: Pick<Adim, 'seq'>): number => a.seq;
export const adimAdi = (a: Pick<Adim, 'seq'>): string => `OP ${String(a.seq)}`;
// 3377 a: operasyon kodu tip kısaltması ile tip içindeki sıranın 10 katıdır (TRN10, FRZ10, TRN20); OP numarası ise rotadaki sıradır.
// Sunucudaki rota `operasyonKodlari` ile aynı kural: saklanmaz, sıradan türetilir; ekran ile iş emri aynı kodu görür. Tipsiz adımda null.
type KodluAdim = Pick<Adim, 'id' | 'seq' | 'opId'>;
export function operasyonKodu(liste: readonly KodluAdim[], a: KodluAdim, op: Pick<Operasyon, 'abbr' | 'code'> | undefined): string | null {
  if (op === undefined || !a.opId) return null;
  const n = liste.filter((x) => x.opId === a.opId && (x.seq < a.seq || x.id === a.id)).length;
  return `${op.abbr ?? op.code}${String(Math.max(1, n) * 10)}`;
}
// Firması seçilmemiş fason adım (2682 a) da fasondur: `fason` bayrağı, fasonId boş.
export const fasonMu = (a: Pick<Adim, 'fasonId' | 'fason' | 'stationId' | 'machineId'>): boolean =>
  (!!a.fasonId || a.fason === true) && !a.stationId && !a.machineId;
// 4298: dış kontrol adımı (GKK ya da kaynağında muayene tipinde): kaynağı ve süresi yoktur, terminGun beklemesidir.
export const disKontrolMu = (a: Pick<Adim, 'kontrolDisi'>): boolean => a.kontrolDisi === true;
export const kontrolOperasyonuMu = (op: Pick<Operasyon, 'group' | 'code'> | undefined): boolean => !!op && kontrolTipiMi({ grup: op.group ?? null, kod: op.code });
// 5526: kaynağında muayene işaretli operasyon: adımında nerede, kimin muayene edeceği ve istenen belgeler seçilir.
export const muayeneOperasyonuMu = (op: Pick<Operasyon, 'kaynaktaMuayene'> | undefined): boolean => op?.kaynaktaMuayene === true;
export const muayeneTanimi = (a: Pick<Adim, 'muayene'>, op: Pick<Operasyon, 'belgeler'> | undefined): MuayeneTanimi =>
  a.muayene ?? { ...MUAYENE_TANIMI_YOK, belgeler: [...(op?.belgeler ?? [])] };
// Atölye dışındaki kontrol adımının adı; tanımı seçilmemiş eski adım "Dış kontrol"dür.
export const disKontrolAdi = (a: Pick<Adim, 'muayene'>): string => (a.muayene?.yer === 'firmada' ? FIRMADA_MUAYENE_ADI : 'Dış kontrol');
// 4477: fasonun dönüşü GKK ise (boş = GKK) ve sıradaki adım GKK operasyonuysa kontrol iki kez yapılır; uyarı metni, yoksa null.
export function ikiKezKontrolUyarisi(adimlar: readonly Adim[], a: Adim, op: (id: string) => Pick<Operasyon, 'group' | 'code'> | undefined): string | null {
  if (!fasonMu(a) || donusKontroluOku(a.donusKontrolu) !== 'gkk') return null;
  const sonraki = sirali(adimlar).find((x) => x.seq > a.seq);
  const o = sonraki === undefined ? undefined : op(sonraki.opId);
  return o !== undefined && o.group === 'KAL' && o.code === KONTROL_TIPI_KODU.gkk ? KONTROL_IKI_KEZ : null;
}
export const girdiOlur = (m: Malzeme | undefined): boolean => !!m && m.girdiOlabilir !== false && m.type !== 'hizmet';

// 3247 a: ürünün bir rotasının revizyonları; rota verilmezse Standart rota (alanı olmayan revizyon Standart sayılır). Plan, emir ve öteki
// görünümler ürün başına tek rota bilir: yalnız Reçete ve Rota'nın rota sekmesi Standart dışı rotayı ister.
export const revizyonlari = (revler: readonly Revizyon[] | null, urunId: string, rotaId: string | null = null): Revizyon[] =>
  (revler ?? []).filter((r) => r.itemId === urunId && (rotaId === null ? r.rotaStandart !== false : r.rotaId === rotaId)).sort((a, b) => a.created - b.created);
export const yururlukteki = (revler: readonly Revizyon[]): Revizyon | null => revler.find((r) => r.status === 'yururlukte') ?? null;
export const acikRevizyon = (revler: readonly Revizyon[]): Revizyon | null => revler.find((r) => r.status === 'taslak' || r.status === 'onay') ?? null;
export const acikMi = (d: RevDurumu | null): boolean => d === 'taslak' || d === 'onay';

// Rota yalnız mamul ve yarı mamulün olur; başka türde önceden kalmış rota görünür kalsın diye o kart da sayılır.
export function rotaSahibiOlur(m: Malzeme, adimSayisi: number, revSayisi: number): boolean {
  return m.type === 'mamul' || m.type === 'yari' || (m.type !== 'ham' && (adimSayisi > 0 || revSayisi > 0));
}

/* ---------------- çok dallı rota (1248 a) ---------------- */

// Ekranda seçilebilen dallar; sunucu A-Z kabul eder, sekiz dal atölyede yeter [Varsayım].
export const DAL_HARFLERI: readonly string[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
export const adimDali = (a: Pick<Adim, 'dal'>): string | null => a.dal ?? null;
export const adimBirlesen = (a: Pick<Adim, 'birlesen'>): readonly string[] => a.birlesen ?? [];
const SUNUCU_BAGI = { bagimli: 'bekleyen', ortulu: 'akisli', bagimsiz: 'bagimsiz' } as const;

// Öncül kuralı sunucuyla ortaktır (paylasilan): liste sıralıdır, öncüller listedeki adımlardır; tek hatlı rotada her adım için null.
export function adimOnculleri(liste: readonly Adim[]): (Adim[] | null)[] {
  const o = oncullerCikar(liste.map((a, i) => ({
    opNo: i, bagimlilik: SUNUCU_BAGI[a.dep], devirAdedi: a.dep === 'ortulu' ? a.depQty : null, dal: adimDali(a), birlesen: adimBirlesen(a),
  })));
  return o.map((l) => (l === null ? null : l.flatMap((x) => liste[x.opNo] ?? [])));
}
export const dalliRota = (liste: readonly Adim[]): boolean => dalliMi(liste.map((a) => ({ dal: adimDali(a), birlesen: adimBirlesen(a) })));
// Adımdan önce başlamış ve henüz birleşmemiş, adımın kendi dalı olmayan dallar: birleştirme adımında seçilebilenler.
export function birlesebilenDallar(liste: readonly Adim[], i: number): string[] {
  const once = liste.slice(0, i);
  const baslayan = new Set(once.flatMap((a) => adimDali(a) ?? []));
  for (const a of once) for (const d of adimBirlesen(a)) baslayan.delete(d);
  const kendi = liste[i] ? adimDali(liste[i]) : null;
  return [...baslayan].filter((d) => d !== kendi).sort();
}
// Dal çarpanı (1257 a) yalnız dal adımında anlamlıdır; dal kalkınca çarpan da kalkar.
export const dalYaz = (a: Adim, dal: string | null): Adim => ({
  ...a, dal, birlesen: adimBirlesen(a).filter((d) => d !== dal), ...(dal === null && a.adetCarpani != null ? { adetCarpani: null } : {}),
});
// Dalın çarpanı tektir: başka dala geçen adım o dalın çarpanını alır. Dalda başka adım yoksa kendi çarpanı kalır.
export const dalaGecir = (adimlar: readonly Adim[], a: Adim, dal: string | null): Adim => {
  const es = dal === null ? undefined : adimlar.find((x) => x.id !== a.id && adimDali(x) === dal);
  return { ...dalYaz(a, dal), ...(es ? { adetCarpani: es.adetCarpani ?? null } : {}) };
};
// Son adımı da başka dala geçen dal kalmaz; birleşme işareti de kalkar (yoksa "dalın adımı yok" hatası çıkar).
export const dalDegistir = (adimlar: readonly Adim[], adimId: string, dal: string | null): Adim[] => {
  const sonra = adimlar.map((a) => (a.id === adimId ? dalaGecir(adimlar, a, dal) : a));
  const kalkan = adimlar.flatMap((a) => adimDali(a) ?? []).filter((d) => !sonra.some((a) => adimDali(a) === d));
  return sonra.map((a) => kalkan.reduce((b, d) => (adimBirlesen(b).includes(d) ? birlesenYaz(b, d, false) : b), a));
};
export const adimCarpani = (a: Pick<Adim, 'adetCarpani'>): number => a.adetCarpani ?? 1;
export const carpanYaz = (a: Adim, v: number | null): Adim => ({ ...a, adetCarpani: v === null || v <= 1 ? null : Math.min(1000, Math.round(v)) });
export const birlesenYaz = (a: Adim, d: string, sec: boolean): Adim => ({
  ...a, birlesen: sec ? [...new Set([...adimBirlesen(a), d])].sort() : adimBirlesen(a).filter((x) => x !== d),
});

// 2542 (çatallı rota kolaylıkları): veri biçimi ve sunucu kuralı aynı kalır; dal hâlâ adım başına harf ve birleşme adımında işarettir.
// Rotada kullanılmayan ilk dal harfi; sekizi de doluysa null.
export const serbestDal = (liste: readonly Adim[]): string | null => {
  const kullanilan = new Set(liste.flatMap((a) => [...(adimDali(a) ?? []), ...adimBirlesen(a)]));
  return DAL_HARFLERI.find((d) => !kullanilan.has(d)) ?? null;
};
// Dalın çatal ve birleşme yeri (paylaşılan öncül kuralıyla aynı): ilk adımı, listede kendinden önceki son ana hat adımını bekler (yoksa rotanın
// başından); ilk adımı bağımsız olan dal hiçbir adımı beklemez (bağımsız dal, çatalı yoktur). Birleşme, dalı birleşen listesinde taşıyan adımdır.
// carpan dalın bütün adımlarında aynıysa o sayı, farklıysa null.
export interface DalBilgisi { dal: string; adimlar: Adim[]; catal: Adim | null; birlesme: Adim | null; carpan: number | null; sonaKadar: boolean; bagimsiz: boolean }
export function dalBilgileri(adimlar: readonly Adim[]): DalBilgisi[] {
  const l = sirali(adimlar);
  const dallar = [...new Set(l.flatMap((a) => adimDali(a) ?? []))];
  return dallar.map((dal) => {
    const ad = l.filter((a) => adimDali(a) === dal);
    const ilk = l.findIndex((a) => adimDali(a) === dal);
    const bagimsiz = ad[0]?.dep === 'bagimsiz';
    const catal = bagimsiz ? null : l.slice(0, ilk).reverse().find((a) => adimDali(a) === null) ?? null;
    const birlesme = l.find((a) => adimBirlesen(a).includes(dal)) ?? null;
    const carpanlar = new Set(ad.map(adimCarpani));
    return { dal, adimlar: ad, catal, birlesme, carpan: carpanlar.size === 1 ? [...carpanlar][0] ?? null : null, sonaKadar: birlesme === null && l.at(-1) === ad.at(-1), bagimsiz };
  });
}
export const dalEtiketi = (b: DalBilgisi): string => `Dal ${b.dal}: ${b.bagimsiz ? 'bağımsız dal, hiçbir adımı beklemeden rotanın başından başlar'
  : b.catal ? `OP ${String(statuNo(b.catal))} ardından başlar` : 'rotanın başından başlar'}, ${
  b.birlesme ? `OP ${String(statuNo(b.birlesme))} adımında birleşir` : b.sonaKadar ? 'rotanın sonuna kadar yürür' : 'birleşmiyor'}.`;
// Taşımadan önce ve sonra dalların çatal ya da birleşme yeri değiştiyse yeni etiketler (sürüklemede onay için); değişmediyse boş.
export function catalFarki(once: readonly Adim[], sonra: readonly Adim[]): string[] {
  const yer = (b: DalBilgisi) => `${b.catal?.id ?? ''}>${b.birlesme?.id ?? ''}`;
  const eski = new Map(dalBilgileri(once).map((b) => [b.dal, yer(b)]));
  return dalBilgileri(sonra).filter((b) => eski.has(b.dal) && eski.get(b.dal) !== yer(b)).map(dalEtiketi);
}
// A: adımın ardından yeni kol açılır; yeni adım `dal` ile ana hattın o adımından çatallanır. B: adımda açık kolların hepsi birleşir.
export const kollariBirlestir = (adimlar: readonly Adim[], adimId: string): Adim[] => {
  const l = sirali(adimlar);
  const i = l.findIndex((a) => a.id === adimId);
  if (i < 0) return [...adimlar];
  const acik = birlesebilenDallar(l, i);
  return adimlar.map((a) => (a.id === adimId ? { ...a, birlesen: [...new Set([...adimBirlesen(a), ...acik])].sort() } : a));
};
// D: dal çarpanı dalın her adımına aynı yazılır (veri adım başına kalır).
export const dalCarpaniYaz = (adimlar: readonly Adim[], dal: string, v: number | null): Adim[] =>
  adimlar.map((a) => (adimDali(a) === dal ? carpanYaz(a, v) : a));
// 3248-2: ana hat adımına dışarıdan katılan bağımsız dal. Yeni adım hedefin hemen önüne `dal` ile girer, bağımlılığı bağımsızdır (hiçbir adımı
// beklemez, öncül kuralı rota-dal-kurali.ts); hedef adım dalı birleşen listesine alır. Veri biçimi aynıdır, göç gerekmez.
export function katilanDalEkle(adimlar: readonly Adim[], hedefId: string, a: Adim, dal: string): Adim[] {
  const l = sirali(adimlar);
  const i = l.findIndex((x) => x.id === hedefId);
  const hedef = l[i];
  if (!hedef || adimDali(hedef) !== null) return [...adimlar];
  l.splice(i, 0, bagimlilikYaz({ ...a, dal, birlesen: [] }, 'bagimsiz'));
  return yenidenNumarala(l.map((x) => (x.id === hedefId ? birlesenYaz(x, dal, true) : x)));
}
// Paletten ya da bırakmayla eklenen adım: `dal` verilirse o kolu açar; verilmezse ardına eklendiği adım koldaysa o kola düşer (kolun çarpanıyla).
export function kolaEkle(adimlar: readonly Adim[], sonraId: string | null, a: Adim, dal?: string | null): Adim[] {
  const onceki = sonraId === null ? undefined : adimlar.find((x) => x.id === sonraId);
  const hedef = dal ?? (onceki ? adimDali(onceki) : null);
  const yeni = hedef === null ? a : { ...a, dal: hedef, ...(dal == null && onceki?.adetCarpani != null ? { adetCarpani: onceki.adetCarpani } : {}) };
  return adimEkle(adimlar, sonraId, yeni);
}
// 3188: dallı rotanın şema yerleşimi. Ana hat tek şeritte (0) kalır. Satır: adım, beklediği adımların en alttakinden (ve kendi hattındaki
// önceki adımdan) bir sonraki satırdadır; dalın ilk adımı ayrıldığı adımın alt satırına, birleştiren adım birleşen dalların altına düşer.
// Şerit: dal ayrıldığı satırdan birleştiği satıra kadar bir yan şeridi tutar; aynı anda açık olmayan dallar şeridi yeniden kullanır. Önce
// başlayan, eşitse aralığı kısa olan, o da eşitse harfi önce gelen dal eksene yakın boş şeridi alır (kısa dal içte kalınca çizgiler az kesişir).
// Veri ve öncül kuralı değişmez; yerleşim her çizimde hesaplanır.
export interface DalYerlesimi {
  satirlar: (string | null)[][]; seritler: number[]; yer: Map<string, { satir: number; serit: number }>;
  // Dalın ilk adımı (başlık orada durur) ve birleşmeden kalan dalın son adımı (uyarı orada durur).
  ilkAdimlar: Map<string, string>; acikUclar: Map<string, string>;
}
export function dalYerlesimi(adimlar: readonly Adim[]): DalYerlesimi {
  const l = sirali(adimlar);
  const onc = adimOnculleri(l);
  const satir = new Map<string, number>();
  const son = new Map<string | null, number>();
  l.forEach((a, i) => {
    const onculler = onc[i] ?? [l[i - 1]].flatMap((x) => x ?? []);
    const r = Math.max(0, (son.get(adimDali(a)) ?? -1) + 1, ...onculler.map((o) => (satir.get(o.id) ?? -1) + 1));
    satir.set(a.id, r);
    son.set(adimDali(a), r);
  });
  const SON = Number.POSITIVE_INFINITY;
  const dallar = dalBilgileri(l).map((b) => ({
    b, ilk: satir.get(b.adimlar[0]?.id ?? '') ?? 0,
    bitis: b.birlesme ? (satir.get(b.birlesme.id) ?? 0) - 1 : SON,
  })).sort((x, y) => x.ilk - y.ilk || (x.bitis - x.ilk) - (y.bitis - y.ilk) || (x.bitis === y.bitis ? 0 : x.bitis === SON ? 1 : -1) || x.b.dal.localeCompare(y.b.dal));
  // Dallar sırayla ana hattın sağına ve soluna açılır: şema ortalı ve dar kalır.
  const tercih = [1, -1, 2, -2, 3, -3, 4, -4];
  const dolu = new Map<number, number>();
  const dalSeridi = new Map<string, number>();
  const ilkAdimlar = new Map<string, string>();
  const acikUclar = new Map<string, string>();
  for (const { b, ilk, bitis } of dallar) {
    const serit = tercih.find((s) => (dolu.get(s) ?? -1) < ilk) ?? tercih.length + dalSeridi.size + 1;
    dalSeridi.set(b.dal, serit);
    dolu.set(serit, bitis);
    const ilkAdim = b.adimlar[0]; const sonAdim = b.adimlar.at(-1);
    if (ilkAdim) ilkAdimlar.set(ilkAdim.id, b.dal);
    if (sonAdim && b.birlesme === null && !b.sonaKadar) acikUclar.set(sonAdim.id, b.dal);
  }
  const yer = new Map(l.map((a) => [a.id, { satir: satir.get(a.id) ?? 0, serit: adimDali(a) === null ? 0 : dalSeridi.get(adimDali(a) ?? '') ?? 0 }]));
  const kullanilan = [...yer.values()].map((y) => y.serit);
  const seritler: number[] = [];
  for (let s = Math.min(0, ...kullanilan); s <= Math.max(0, ...kullanilan); s++) seritler.push(s);
  const satirlar: (string | null)[][] = Array.from({ length: Math.max(0, ...[...satir.values()].map((r) => r + 1)) }, () => seritler.map(() => null));
  yer.forEach((y, id) => { const sr = satirlar[y.satir]; if (sr) sr[seritler.indexOf(y.serit)] = id; });
  return { satirlar, seritler, yer, ilkAdimlar, acikUclar };
}

// F: düzenlerken dal denetimi (sunucuyla aynı kural); hatalı adımın kimliği ve iletisi, yoksa null.
export function dalHatasi(adimlar: readonly Adim[]): { adimId: string | null; ileti: string } | null {
  const l = sirali(adimlar);
  const h = dalDenetle(l.map((a) => ({ dal: adimDali(a), birlesen: adimBirlesen(a) })));
  if (!h) return null;
  const i = /^adimlar\.(\d+)/.exec(h.alan)?.[1];
  return { adimId: i === undefined ? null : l[Number(i)]?.id ?? null, ileti: h.ileti };
}

// Birleşeceği adım henüz seçilmemiş dallar. Yanlış değil yarım kalmış iştir: sunucu bu hâli yazmaz, ekran da hata saymaz, seçilince kaydeder.
// Dalda başka bir kural bozuksa boştur; onu dalHatasi söyler.
export function acikDallar(adimlar: readonly Adim[]): string[] {
  const l = sirali(adimlar);
  if (dalHatasi(l)?.adimId !== null) return [];
  const birlesenler = new Set(l.flatMap(adimBirlesen));
  const son = l.at(-1);
  return [...new Set(l.map(adimDali))].filter((x): x is string => x !== null && !birlesenler.has(x) && x !== (son ? adimDali(son) : null)).sort();
}
export const acikDalMetni = (dallar: readonly string[]): string => (dallar.length > 1
  ? `Dal ${dallar.join(', ')} birleşeceği operasyonları bekliyor; seçilince değişiklikler kendiliğinden kaydedilir`
  : `Dal ${dallar.join()} birleşeceği operasyonu bekliyor; seçilince değişiklikler kendiliğinden kaydedilir`);

// Adımın tükettiği önceki adımlar (sunucunun akisiCikar kuralı): dallı rotada öncülleri; tek hatlı rotada bağımsız ve ilk adım tüketmez,
// ötekiler zincirdeki bağımsız olmayan önceki adımın ve aradaki bağımsız adımların çıktısını tüketir.
export function tuketilenAdimlar(liste: readonly Adim[], i: number): Adim[] {
  const dalli = adimOnculleri(liste)[i];
  if (dalli) return dalli;
  const adim = liste[i];
  if (i <= 0 || !adim || adim.dep === 'bagimsiz') return [];
  const sonuc: Adim[] = [];
  for (let j = i - 1; j >= 0; j--) {
    const o = liste[j];
    if (!o) break;
    sonuc.unshift(o);
    if (o.dep !== 'bagimsiz' || j === 0) break;
  }
  return sonuc;
}

// Adımın taşıdığı malzeme: önceki adımın çıktısını tüketiyorsa onunki; ilk ve bağımsız adımda ilk girdisi; girdisi yoksa rota sahibi.
export function tasinanMalzeme(sahipId: string, liste: readonly Adim[], i: number, malzemeVar: (id: string) => boolean): string {
  const ana = tuketilenAdimlar(liste, i)[0];
  const donusen = ana ? adimCiktisi(ana, malzemeVar) : null;
  if (donusen !== null) return donusen;
  if (ana) return tasinanMalzeme(sahipId, liste, liste.indexOf(ana), malzemeVar);
  const g = (liste[i]?.ins ?? []).find((x) => malzemeVar(x.itemId));
  return g ? g.itemId : sahipId;
}

// Ara adımın çıktı kartı (3320 a, sunucunun akisiCikar kuralı): seçilmemişse ya da kart listede yoksa null, adım statülü ara hâl çıkarır.
export const adimCiktisi = (a: Pick<Adim, 'ciktiId'>, malzemeVar: (id: string) => boolean): string | null =>
  (a.ciktiId != null && malzemeVar(a.ciktiId) ? a.ciktiId : null);

// Adımın akış kartı: son adımda ürünün kendisi, çıktısı seçilmiş ara adımda o kart, öteki adımlarda taşınan malzemenin statülü kartı
// (adımın OP numarasıyla). Kartın kendisinde adım null'dır (statülü değil).
export interface AkisKarti { itemId: string; adim: Adim | null }
export function akisKarti(sahipId: string, liste: readonly Adim[], i: number, malzemeVar: (id: string) => boolean): AkisKarti {
  if (i === liste.length - 1) return { itemId: sahipId, adim: null };
  const cikti = liste[i] ? adimCiktisi(liste[i], malzemeVar) : null;
  if (cikti !== null) return { itemId: cikti, adim: null };
  return { itemId: tasinanMalzeme(sahipId, liste, i, malzemeVar), adim: liste[i] ?? null };
}

// Statülü kart adı: tür + OP numarası + operasyon adı (ör. "YM OP 30 Kaynak").
export function kartBasligi(m: Malzeme | undefined, adim: Adim | null, opAdi: (opId: string) => string | null): string {
  if (!adim) return m ? m.code : '?';
  return `${m ? turKisa(m.type) : ''} OP ${String(statuNo(adim))} ${opAdi(adim.opId) ?? 'Adım'}`.trim();
}

// Bir adımda aynı malzeme iki kez giren olamaz (rota modülü de reddeder, RT-55); ekran eklemeden önce engeller. Değiştirilen girenin kendi
// sırası (haric) sayılmaz: gireni kendi malzemesiyle değiştirmek serbesttir. Dönen, var olan girenin sırasıdır.
export function girenTekrari(a: Pick<Adim, 'ins'>, malzemeId: string, haric: number | null = null): number | null {
  const i = a.ins.findIndex((g, j) => j !== haric && g.itemId === malzemeId);
  return i < 0 ? null : i;
}
export const girenTekrarIletisi = (kod: string): string => `${kod} bu adımda zaten giren; var olan giren seçildi. Miktarı onun üzerinden değiştir.`;

export interface RotaEksigi { adimId: string; metin: string }
// Eksiğin düzeltildiği alan: seçilince imleç oraya gider.
export type EksikAlani = 'muayeneYeri' | 'muayeneYapan' | 'giren' | 'dal' | 'ayar' | 'hazirlik' | 'sure' | 'istasyon' | 'firma' | 'termin' | 'talimat';
export interface AdimEksigi extends RotaEksigi { alan: EksikAlani }
export const adimBasligi = (s: Adim, opAdi: (opId: string) => string | null): string => { const ad = opAdi(s.opId); return `OP ${String(statuNo(s))}${ad ? ` ${ad}` : ''}`; };
// Terminal adımda neyi tüketip neyi üreteceğini rotadan okur: ilk adımda ve bağımsız adımda en az bir giren zorunludur. Eksik rota onaya
// gidemez, onaylanamaz, yürürlüğe alınamaz; taslak kaydı sürer.
export function rotaEksikleri(adimlar: readonly Adim[], malzemeVar: (id: string) => boolean, opAdi: (opId: string) => string | null,
  muayeneTipi: (opId: string) => boolean = () => false, haric: EksikAlani | null = null): RotaEksigi[] {
  const ss = sirali(adimlar);
  const zorunlu = zorunluEksikler(ss, malzemeVar, muayeneTipi);
  return ss.flatMap((s, i) => {
    const m = (zorunlu[i] ?? []).filter((x) => x.alan !== haric);
    return m.length ? [{ adimId: s.id, metin: `${adimBasligi(s, opAdi)}: ${m.map((x) => x.metin).join(', ')}` }] : [];
  });
}
// Adım sırasıyla (`sirali` liste) onayı durduran eksikler.
// 5526: sunucunun onay denetiminin aynısı (rota/kurallar.ts adimHatalari, disKontrolOnculIhlali).
function muayeneEksikleri(s: Adim, once: readonly Adim[]): { alan: EksikAlani; metin: string }[] {
  const yer = s.muayene?.yer ?? null;
  return [
    ...(yer === null ? [{ alan: 'muayeneYeri' as const, metin: 'nerede muayene edileceği seçilmeli' }] : []),
    ...(yer === 'firmada' && !(once.length === 1 && fasonMu(once[0]!)) ? [{ alan: 'muayeneYeri' as const, metin: kucuk(FIRMADA_MUAYENE_YERI).replace(/\.$/, '') }] : []),
    ...((s.muayene?.yapan ?? null) === null ? [{ alan: 'muayeneYapan' as const, metin: 'muayeneyi kimin yapacağı seçilmeli' }] : []),
    ...(yer === 'bizde' && istasyonBos(s) ? [{ alan: 'istasyon' as const, metin: 'bizdeki muayenenin istasyonu seçilmeli' }] : []),
  ];
}
function zorunluEksikler(ss: readonly Adim[], malzemeVar: (id: string) => boolean, muayeneTipi: (opId: string) => boolean): { alan: EksikAlani; metin: string }[][] {
  const onculler = adimOnculleri(ss);
  const dal = dalDenetle(ss.map((a) => ({ dal: adimDali(a), birlesen: adimBirlesen(a) })));
  const dalAdimi = dal ? ss[Number(/^adimlar\.(\d+)/.exec(dal.alan)?.[1] ?? ss.length - 1)] : undefined;
  return ss.map((s, i) => {
    const m: { alan: EksikAlani; metin: string }[] = [];
    const giren = (metin: string) => { m.push({ alan: 'giren', metin }); };
    const o = onculler[i];
    if (s.ins.some((x) => !malzemeVar(x.itemId))) giren('girenlerden biri silinmiş bir karta bağlı');
    else if (i === 0 && s.ins.length === 0) giren('giren (hammadde ya da yarı mamul) seçilmeli');
    else if (o && o.length === 0 && s.ins.length === 0) giren('hiçbir adımı beklemediği için giren seçilmeli');
    else if (!o && s.dep === 'bagimsiz' && s.ins.length === 0) giren('önceki adımı beklemediği için giren seçilmeli');
    if (dal && dalAdimi === s) m.push({ alan: 'dal', metin: dal.ileti.replace(/\.$/, '') });
    if (!fasonMu(s) && !disKontrolMu(s) && s.ayarli === true && s.ayarDk == null) m.push({ alan: 'ayar', metin: 'ayar işaretli; ayar süresi girilmeli' });
    if (muayeneTipi(s.opId)) m.push(...muayeneEksikleri(s, o ?? (i > 0 && s.dep !== 'bagimsiz' ? ss.slice(i - 1, i) : [])));
    return m;
  });
}

// Fason olmayan her adımda işlem süresi zorunludur; hazırlık ve değişim 0 olabilir.
export const islemSuresiBos = (s: Adim): boolean => !fasonMu(s) && !disKontrolMu(s) && !((sureSayisi(s.proc) ?? 0) > 0);
export const islemSuresiEksik = (adimlar: readonly Adim[]): Adim | null => sirali(adimlar).find(islemSuresiBos) ?? null;

// 2558 b/7: üstteki "Eksikler" listesi: onayı durduran eksikler, işlem süresi, istasyon, fason termini, talimat. Her satır tek
// alandır, seçilince o alana gidilir. Fason firması rotada bilinmeyebilir: boşluğu eksik değildir, firma fasona gönderirken aranır. Termin ve talimat onayı durdurmaz.
// Talimat bilgisi yalnız
// okununca verilir (`talimatYok`); talimat satırları sondadır, öndeki eksikleri gizlemez.
export function rotaSorunlari(adimlar: readonly Adim[], malzemeVar: (id: string) => boolean, opAdi: (opId: string) => string | null,
  talimatYok: (a: Adim) => boolean = () => false, muayeneTipi: (opId: string) => boolean = () => false): AdimEksigi[] {
  const ss = sirali(adimlar);
  const zorunlu = zorunluEksikler(ss, malzemeVar, muayeneTipi);
  const satir = (a: Adim, alan: EksikAlani, metin: string): AdimEksigi => ({ adimId: a.id, alan, metin: `${adimBasligi(a, opAdi)}: ${metin}` });
  return [
    ...ss.flatMap((a, i) => [
      ...(zorunlu[i] ?? []).map((x) => satir(a, x.alan, x.metin)),
      ...(islemSuresiBos(a) ? [satir(a, 'sure', 'işlem süresi yok')] : []),
      ...(istasyonBos(a) && !(zorunlu[i] ?? []).some((x) => x.alan === 'istasyon') ? [satir(a, 'istasyon', 'istasyon yok')] : []),
      ...(terminBos(a) ? [satir(a, 'termin', 'fason termini girilmedi')] : []),
    ]),
    ...ss.filter(talimatYok).map((a) => satir(a, 'talimat', 'talimat yok')),
  ];
}
export const istasyonBos = (a: Adim): boolean => !fasonMu(a) && !disKontrolMu(a) && !a.stationId;
export const terminBos = (a: Adim): boolean => fasonMu(a) && !((a.terminGun ?? 0) > 0);
// Onayı durdurmaz; gönderen ve onaylayan hangi operasyon olduğunu ve sonucunu okur (5561 b).
export const istasyonsuzMetni = (adimlar: readonly Adim[], opAdi: (opId: string) => string | null): string | null => {
  const l = sirali(adimlar).filter(istasyonBos);
  return l.length === 0 ? null : `${l.map((a) => adimBasligi(a, opAdi)).join(', ')}: istasyon seçilmemiş.`;
};
export const ISTASYONSUZ_SONUCU = 'Emir açılır, ama istasyonu olmayan operasyon plana yerleşmez ve terminale gönderilemez. İstasyon rotada ya da emirde sonradan seçilebilir.';

// Fire payı olan adımdan önceki her adım ve girenleri fazladan işlenir.
export function adimCarpanlari(adimlar: readonly Adim[]): number[] {
  const f = new Array<number>(adimlar.length).fill(1);
  let acc = 1;
  for (let j = adimlar.length - 1; j >= 0; j--) {
    const rj = Math.min(0.95, Math.max(0, (adimlar[j]?.rejectPct ?? 0) / 100));
    acc /= 1 - rj;
    f[j] = acc;
  }
  return f;
}

// Malzeme maliyeti (prototipte matCost): rotası olan kartta girenlerin toplamı, olmayanda birim maliyet. Birim maliyeti bilinmeyen kalem
// varsa toplam bilinmez (null); sıfır uydurulmaz. Kartı bulunamayan (silinmiş, okunamayan) giren, kendine dönen rota ve miktarı girilmemiş
// giren de toplamı bilinmez yapar: atlamak ya da sıfır saymak eksik bir toplamı tam gibi gösterirdi. Kayıtlı rotada miktar zorunludur
// (sunucu > 0); boş miktar yalnız düzenlenen taslakta olur ve özet taslaktan hesaplanır.
export type MaliyetSonucu = { deger: number; neden: null } | { deger: null; neden: string };
export function malzemeMaliyetiSonucu(
  id: string, rotaOf: (id: string) => readonly Adim[], malzeme: (id: string) => Malzeme | undefined,
  birimMaliyet: (id: string) => number | null, yol: readonly string[] = [],
): MaliyetSonucu {
  const bos = (neden: string): MaliyetSonucu => ({ deger: null, neden });
  const m = malzeme(id);
  if (!m) return bos(`Giren kartı bulunamadı (#${id}).`);
  if (yol.includes(id)) return bos(`${m.code} rotası kendine dönüyor.`);
  const ss = sirali(rotaOf(id));
  if (m.type === 'ham' || ss.length === 0) {
    const b = birimMaliyet(id);
    return b === null ? bos(`${m.code} birim maliyeti girilmemiş.`) : { deger: b, neden: null };
  }
  const fs = adimCarpanlari(ss);
  let c = 0;
  let girdi = false;
  for (let j = 0; j < ss.length; j++) {
    const a = ss[j];
    if (!a) continue;
    for (const x of a.ins) {
      if (!(Number(x.qty) > 0)) return bos(`${m.code} ${adimAdi(a)}: ${malzeme(x.itemId)?.code ?? 'giren'} miktarı girilmemiş.`);
      const alt = malzemeMaliyetiSonucu(x.itemId, rotaOf, malzeme, birimMaliyet, [...yol, id]);
      if (alt.deger === null) return alt;
      girdi = true;
      c += Number(x.qty) * (1 + (x.scrap || 0) / 100) * (fs[j] ?? 1) * alt.deger;
    }
  }
  return girdi ? { deger: c, neden: null } : bos(`${m.code} rotasında giren yok.`);
}
export const malzemeMaliyeti = (...g: Parameters<typeof malzemeMaliyetiSonucu>): number | null => malzemeMaliyetiSonucu(...g).deger;

// Adımın süresi (prototipte opDays): hazırlık + çevrim * miktar / verim; gün, iş merkezinin ortalama günlük saatiyle.
export function adimSuresi(a: Adim, miktar: number, istasyon: Istasyon | undefined, gunSaati: number): { dk: number; gun: number } | null {
  if (!istasyon) return null;
  const verim = Math.max(0.05, (istasyon.eff ?? 100) / 100);
  const dk = (sureSayisi(a.setup) ?? 0) + (cevrimToplami(a.proc, a.chg) * miktar) / verim;
  return { dk, gun: dk / 60 / gunSaati };
}
// İş merkezinin çalışılan günlerinin ortalama net saati; hafta okunamazsa 8 saat.
export function ortalamaGunSaati(hafta: Record<number, string[]> | undefined, vardiyaDk: (id: string) => number): number {
  if (!hafta) return 8;
  let h = 0; let n = 0;
  for (let g = 0; g < 7; g++) {
    const x = (hafta[g] ?? []).reduce((t, id) => t + vardiyaDk(id) / 60, 0);
    if (x > 0) { h += x; n++; }
  }
  return n ? h / n : 8;
}

/* ---------------- ağaç ---------------- */

export interface AgacAdimi { a: Adim; miktar: number; girenler: { x: Giren; sira: number; dugum: Dugum }[]; yanlar: { y: YanUrun; sira: number; miktar: number }[] }
export interface Dugum { id: string; miktar: number; nid: string; adimlar: AgacAdimi[]; dongu: boolean }

// Ürün ağacı: her giren rotası varsa kendi düğümüdür. Baz miktar sunucuda yoktur: 1 sayılır.
export function agacKur(id: string, miktar: number, rotaOf: (id: string) => readonly Adim[], malzeme: (id: string) => Malzeme | undefined,
  yol: readonly string[] = [], nid = 'kok'): Dugum {
  const n: Dugum = { id, miktar, nid, adimlar: [], dongu: false };
  if (yol.includes(id)) { n.dongu = true; return n; }
  const m = malzeme(id);
  if (!m || m.type === 'ham') return n;
  const ss = sirali(rotaOf(id));
  const fs = adimCarpanlari(ss);
  ss.forEach((a, j) => {
    const k = fs[j] ?? 1;
    n.adimlar.push({
      a, miktar: miktar * k,
      girenler: a.ins.map((x, sira) => ({ x, sira })).filter(({ x }) => malzeme(x.itemId)).map(({ x, sira }) => ({
        x, sira, dugum: agacKur(x.itemId, miktar * k * (x.qty || 0) * (1 + (x.scrap || 0) / 100), rotaOf, malzeme, [...yol, id], `${nid}>${a.id}.${String(sira)}`),
      })),
      yanlar: a.outs.map((y, sira) => ({ y, sira })).filter(({ y }) => malzeme(y.itemId)).map(({ y, sira }) => ({ y, sira, miktar: miktar * k * (y.qty || 0) })),
    });
  });
  return n;
}
export function dugumBul(kok: Dugum, urunId: string): Dugum | null {
  if (kok.id === urunId) return kok;
  for (const s of kok.adimlar) for (const g of s.girenler) { const d = dugumBul(g.dugum, urunId); if (d) return d; }
  return null;
}
// Şemadaki rotalar: kök ve rotası olan ya da açık taslağı olan alt montajlar, her biri bir kez.
export function agacUrunleri(kok: string, rotaOf: (id: string) => readonly Adim[], malzeme: (id: string) => Malzeme | undefined,
  rotaVar: (id: string) => boolean): string[] {
  const out: string[] = []; const gorulen = new Set<string>();
  const gez = (id: string) => {
    const m = malzeme(id);
    if (gorulen.has(id) || !m) return;
    gorulen.add(id);
    if (m.type !== 'ham') out.push(id);
    for (const s of rotaOf(id)) for (const x of s.ins) if (rotaVar(x.itemId)) gez(x.itemId);
  };
  gez(kok);
  return out;
}

/* ---------------- düzenleme (saf: yeni dizi döner) ---------------- */

export function yeniAdim(op: Operasyon | undefined, id: string): Adim {
  const proc = sureSayisi(op?.cycle ?? null);
  return {
    id, seq: 0, opNo: null, opId: op?.id ?? '', name: op?.name ?? '', stationId: op?.stationId ?? null, machineId: null, kisiId: null, fasonId: null,
    terminGun: null, setup: op ? op.setup : 15, proc: op ? proc : 2, chg: null, cycle: op ? cevrimToplami(proc, null) : 2,
    dep: 'bagimli', depQty: 1, rejectPct: 0, split: 'tek', minLot: null, resetup: true, ilkParca: 'yok', kontrolTuru: 'gkk', muayeneSuresiSaat: null, alts: [], altTimes: {}, digerAdaylar: [], ins: [], outs: [],
    ...(muayeneOperasyonuMu(op) ? { muayene: muayeneTanimi({}, op) } : {}),
  };
}
// Adım `sonraId`den sonra (null: başa) eklenir; sıra yeniden 10, 20...
export function adimEkle(adimlar: readonly Adim[], sonraId: string | null, a: Adim): Adim[] {
  const l = sirali(adimlar);
  const i = sonraId === null ? 0 : l.findIndex((x) => x.id === sonraId) + 1;
  l.splice(i <= 0 && sonraId !== null ? l.length : i, 0, a);
  return yenidenNumarala(l);
}
export function adimTasi(adimlar: readonly Adim[], id: string, yon: -1 | 1): Adim[] {
  const l = sirali(adimlar);
  const i = l.findIndex((x) => x.id === id); const j = i + yon;
  const a = l[i]; const b = l[j];
  if (i < 0 || !a || !b) return [...adimlar];
  l[i] = b; l[j] = a;
  return yenidenNumarala(l);
}
// Sürükle bırak: aşağı taşırken hedefin altına, yukarı taşırken üstüne.
export function adimSurukle(adimlar: readonly Adim[], kaynakId: string, hedefId: string): Adim[] {
  const l = sirali(adimlar);
  const from = l.findIndex((x) => x.id === kaynakId); const to = l.findIndex((x) => x.id === hedefId);
  const mv = l[from];
  if (from < 0 || to < 0 || !mv || from === to) return [...adimlar];
  const kalan = l.filter((x) => x.id !== kaynakId);
  let pos = kalan.findIndex((x) => x.id === hedefId);
  if (from < to) pos++;
  kalan.splice(pos, 0, mv);
  return yenidenNumarala(kalan);
}
// Bırakma şeridi: adım `sonraId`nin ardına (null: başa) taşınır; kendi ardına bırakmak sırayı değiştirmez.
export function adimArkasinaTasi(adimlar: readonly Adim[], kaynakId: string, sonraId: string | null): Adim[] {
  const l = sirali(adimlar);
  const mv = l.find((x) => x.id === kaynakId);
  if (!mv || sonraId === kaynakId) return [...adimlar];
  const kalan = l.filter((x) => x.id !== kaynakId);
  const i = sonraId === null ? 0 : kalan.findIndex((x) => x.id === sonraId) + 1;
  if (sonraId !== null && i === 0) return [...adimlar];
  kalan.splice(i, 0, mv);
  return yenidenNumarala(kalan);
}
// 3248-2: yatay hatta adım yalnız kendi şeridinde (ana hat ya da aynı dal) yer değiştirir. Şeridin adımları şeridin listedeki yerlerinde
// yeniden dizilir; başka şeridin adımları yerinden oynamaz, bu yüzden dalın çatal ve birleşme yeri hattaki konumunda kalır.
// sonraId: şeritte ardına konacak adım (null: şeridin başı). Başka şeritteki adım ya da kendisi verilirse sıra değişmez.
export function seritteYerlestir(adimlar: readonly Adim[], id: string, sonraId: string | null): Adim[] {
  const l = sirali(adimlar);
  const a = l.find((x) => x.id === id);
  if (!a || sonraId === id) return [...adimlar];
  const dal = adimDali(a);
  const yerler = l.flatMap((x, i) => (adimDali(x) === dal ? [i] : []));
  const serit = yerler.map((i) => l[i]).filter((x): x is Adim => x !== undefined && x.id !== id);
  const j = sonraId === null ? 0 : serit.findIndex((x) => x.id === sonraId) + 1;
  if (sonraId !== null && j === 0) return [...adimlar];
  serit.splice(j, 0, a);
  // Bağımsız dalın "hiçbir adımı beklemez" bilgisi şeridin başına aittir; ilk adım değişince başta kalır, yoksa dal ana hattı beklemeye başlar.
  const ilk = l[yerler[0] ?? -1];
  const yeniIlk = serit[0];
  if (dal !== null && ilk && yeniIlk && ilk.id !== yeniIlk.id && ilk.dep === 'bagimsiz') {
    serit[0] = bagimlilikYaz(yeniIlk, 'bagimsiz');
    const k = serit.findIndex((x) => x.id === ilk.id);
    if (k > 0) serit[k] = bagimlilikYaz(ilk, yeniIlk.dep === 'bagimsiz' ? 'bagimli' : yeniIlk.dep);
  }
  const yeni = [...l];
  yerler.forEach((i, k) => { const x = serit[k]; if (x) yeni[i] = x; });
  if (yeni.every((x, i) => x.id === l[i]?.id)) return [...adimlar];
  return yenidenNumarala(yeni);
}
// Şeritteki komşu: yon -1 önceki, 1 sonraki; yoksa null. "Öne / Geriye" düğmeleri bunu kullanır.
export function seritKomsusu(adimlar: readonly Adim[], id: string, yon: -1 | 1): Adim | null {
  const l = sirali(adimlar);
  const a = l.find((x) => x.id === id);
  if (!a) return null;
  const serit = l.filter((x) => adimDali(x) === adimDali(a));
  return serit[serit.indexOf(a) + yon] ?? null;
}
// Öne: şeritte önceki adımın önüne; Geriye: sonraki adımın ardına.
export function seritteKaydir(adimlar: readonly Adim[], id: string, yon: -1 | 1): Adim[] {
  const k = seritKomsusu(adimlar, id, yon);
  if (!k) return [...adimlar];
  return seritteYerlestir(adimlar, id, yon === 1 ? k.id : seritKomsusu(adimlar, k.id, -1)?.id ?? null);
}
export const adimSil = (adimlar: readonly Adim[], id: string): Adim[] => yenidenNumarala(sirali(adimlar).filter((x) => x.id !== id));
export const icerideMi = (a: Adim): boolean => !fasonMu(a) && !disKontrolMu(a);
// Seçili adımlar birlikte bir sıra kayar: aralarındaki sıra korunur, uca dayanan blok yerinde kalır.
export function topluTasi(adimlar: readonly Adim[], idler: ReadonlySet<string>, yon: -1 | 1): Adim[] {
  const l = yon === -1 ? sirali(adimlar) : sirali(adimlar).reverse();
  for (let i = 1; i < l.length; i++) {
    const a = l[i]; const once = l[i - 1];
    if (a && once && idler.has(a.id) && !idler.has(once.id)) { l[i - 1] = a; l[i] = once; }
  }
  return yenidenNumarala(yon === -1 ? l : l.reverse());
}
export const topluSil = (adimlar: readonly Adim[], idler: ReadonlySet<string>): Adim[] => yenidenNumarala(sirali(adimlar).filter((x) => !idler.has(x.id)));
export const adimGuncelle = (adimlar: readonly Adim[], id: string, f: (a: Adim) => Adim): Adim[] => adimlar.map((a) => (a.id === id ? f(a) : a));

export function sonrakiBagimlilik(d: Bagimlilik): Bagimlilik {
  return BAGIMLILIK_SIRASI[(BAGIMLILIK_SIRASI.indexOf(d) + 1) % BAGIMLILIK_SIRASI.length] ?? 'bagimli';
}
export const bagimlilikYaz = (a: Adim, d: Bagimlilik): Adim => ({ ...a, dep: d, depQty: d === 'ortulu' && !((a.depQty ?? 0) > 0) ? 1 : a.depQty });

// İstasyon değişince makine seçimi kalkar; istasyon seçilen fason adım içeri döner.
export function istasyonYaz(a: Adim, sid: string | null): Adim {
  const b: Adim = { ...a, stationId: sid, machineId: a.stationId === sid ? a.machineId : null };
  return sid && (a.fasonId || a.fason) ? { ...b, fasonId: null, fason: false, terminGun: null } : b;
}
// Operasyon değişince istasyon (fasonda değil), hazırlık ve süreler katalogdan gelir; adım adı operasyonun adı olur.
export function operasyonYaz(a: Adim, op: Operasyon | undefined): Adim {
  if (!op) return { ...a, opId: '' };
  const proc = sureSayisi(op.cycle);
  // 4298: dış kontrolde operasyon yine kontrol tipiyse adım dış kalır; başka tipe geçince iç üretime döner.
  // 5526: muayene tanımı yalnız işaretli operasyonda kalır; istenen belgeler yeni tipten gelir. Firmadaki muayene işaretsiz tipe geçince içeri döner.
  const m = muayeneOperasyonuMu(op) ? { muayene: { ...muayeneTanimi(a, op), belgeler: [...(op.belgeler ?? [])] } } : a.muayene == null ? {} : { muayene: null };
  if (disKontrolMu(a)) {
    return muayeneOperasyonuMu(op) || (kontrolOperasyonuMu(op) && a.muayene?.yer !== 'firmada') ? { ...a, opId: op.id, name: op.name, ...m } : operasyonYaz(disKontroleCevir(a, op, false), op);
  }
  const b: Adim = { ...a, ...m, opId: op.id, name: op.name, setup: op.setup, ...toplamdanBolum(op.setup), proc, chg: null, cycle: cevrimToplami(proc, null) };
  return fasonMu(a) ? b : istasyonYaz(b, op.stationId);
}
// 4298: dış kontrol (GKK ya da kaynağında muayene) atölyede yapılmaz: istasyon, makine, aday ve süre yoktur; bekleme gün olarak girilir.
// Kapatılınca adım iç üretime, operasyonun istasyonuna ve katalog süresine döner.
const yersiz = (a: Adim): Pick<Adim, 'muayene'> => (a.muayene?.yer == null ? {} : { muayene: { ...a.muayene, yer: null } });
export function disKontroleCevir(a: Adim, op: Operasyon | undefined, acik: boolean): Adim {
  if (acik) {
    return {
      ...a, machineId: null, stationId: null, kisiId: null, fasonId: null, fason: false, kontrolDisi: true, alts: [], altTimes: {}, digerAdaylar: [], split: 'tek', minLot: null,
      setup: null, proc: null, chg: null, cycle: null, hazirlik: null, ayarli: false, ayarDk: null, girisYeriId: null, cikisYeriId: null,
      ...(a.cevrimdeParca === undefined ? {} : { cevrimdeParca: 1 }),
      ...(muayeneOperasyonuMu(op) ? { muayene: { ...muayeneTanimi(a, op), yer: 'firmada' as const } } : {}),
    };
  }
  const b: Adim = { ...a, kontrolDisi: false, terminGun: null, ...yersiz(a) };
  return op ? katalogaDon(b, op) : b;
}
// 5526: muayenenin yeri. Firmada olan istasyonsuzdur ve gün beklemesidir; bizde olan istasyonda yapılır.
export function muayeneYeriYaz(a: Adim, op: Operasyon | undefined, yer: MuayeneYeri): Adim {
  if (yer === 'firmada') return { ...disKontroleCevir(fasonMu(a) ? fasonaCevir(a, null, op) : a, op, true), terminGun: disKontrolMu(a) ? a.terminGun : null };
  const b = disKontrolMu(a) ? disKontroleCevir(a, op, false) : fasonMu(a) ? fasonaCevir(a, null, op) : a;
  return { ...b, muayene: { ...muayeneTanimi(b, op), yer } };
}
export const katalogaDon = (a: Adim, op: Operasyon): Adim => {
  const proc = sureSayisi(op.cycle);
  return { ...istasyonYaz(a, op.stationId), setup: op.setup, ...toplamdanBolum(op.setup), proc, chg: null, cycle: cevrimToplami(proc, null) };
};
export const katalogdanFarkli = (a: Adim, op: Operasyon): boolean =>
  op.stationId !== a.stationId || op.setup !== a.setup || sureSayisi(op.cycle) !== a.proc || a.chg !== null;
// Fason adımın kaynağı fason firmadır: istasyon, makine, aday ve süre yoktur. İçeri alınınca operasyonun istasyonuna döner.
// Firma sonra da seçilebilir (2682 a): `dis` ile firmasız dış üretime geçer; böylece seçim kaydedilir, başka yere geçince kaybolmaz.
// Fason adımının görünen türü: kayıtlı tür, yoksa operasyon grubundan varsayılan (KAL ise Dış muayene).
export const fasonTuruAdi = (a: Pick<Adim, 'fasonTuru'>, op: Pick<Operasyon, 'group'> | undefined): string =>
  FASON_TURU_ADLARI[a.fasonTuru ?? fasonTuruVarsayilani(op ? { grup: op.group ?? null } : undefined)];
export function fasonaCevir(a: Adim, firmaId: string | null, op: Operasyon | undefined, dis = firmaId !== null): Adim {
  if (dis) {
    return {
      ...a, machineId: null, stationId: null, kisiId: null, alts: [], altTimes: {}, digerAdaylar: [], split: 'tek', minLot: null, fasonId: firmaId, fason: true,
      fasonTuru: a.fasonTuru ?? fasonTuruVarsayilani(op ? { grup: op.group ?? null } : undefined),
      ...(a.kontrolDisi === undefined ? {} : { kontrolDisi: false }), ...yersiz(a),
      // Fasonda tezgâh çevrimi yoktur; sunucuya 1 gider. Değer burada görünür biçimde 1'e döner, geri alınabilir.
      ...(a.cevrimdeParca === undefined ? {} : { cevrimdeParca: 1 }),
    };
  }
  const b: Adim = {
    ...a, fasonId: null, fason: false, fasonTuru: null, terminGun: null, kontrolTuru: 'gkk', muayeneSuresiSaat: null,
    ...(a.donusKontrolu === undefined ? {} : { donusKontrolu: null }), ...(a.kontrolBeklemeGun === undefined ? {} : { kontrolBeklemeGun: null }),
  };
  return b.stationId ? b : { ...b, stationId: op?.stationId ?? null };
}
// Çevrimde parça (3814 a): saklanan yalnız çevrimde parça ve işlem / adet. Makine çevrimi türetilir (işlem × k, iki ondalık gösterim);
// yazılınca işlem / adet = çevrim ÷ k (dört ondalık, sunucu sütunu numeric 10,4). k değişince işlem / adet korunur. Dört ondalık yüzünden
// gidiş-dönüşte çevrim en çok k × 0,00005 dk kayar (k = 1000: 0,05 dk); sıfıra yuvarlanan süre en küçük değer olur (sunucu sıfırı reddeder).
export const CEVRIMDE_PARCA_EN_COK = 1000;
export const cevrimdeParca = (a: Pick<Adim, 'cevrimdeParca'>): number => a.cevrimdeParca ?? 1;
export const cevrimdeParcaYaz = (a: Adim, v: number | null): Adim => ({ ...a, cevrimdeParca: v === null ? 1 : Math.min(CEVRIMDE_PARCA_EN_COK, Math.max(1, Math.round(v))) });
export const makineCevrimi = (a: Pick<Adim, 'proc' | 'cevrimdeParca'>): number | null =>
  a.proc === null ? null : Math.round(a.proc * cevrimdeParca(a) * 100) / 100;
export const makineCevrimiYaz = (a: Adim, v: number | null): Adim =>
  sureYaz(a, 'proc', v === null ? null : Math.max(1, Math.round((v / cevrimdeParca(a)) * 10_000)) / 10_000);
// Çevrimde parça yalnız adetle ölçülen işte anlamlıdır; kg, m gibi birimde alan çıkmaz. Birimi boş kart adet sayılır.
export const adetBirimiMi = (birim: string): boolean => birim.trim() === '' || /^ad(et)?\.?$/i.test(birim.trim());

export function sureYaz(a: Adim, alan: 'setup' | 'proc' | 'chg', deger: number | null): Adim {
  if (alan === 'setup') return toplamYaz(a, deger);
  const b = { ...a, [alan]: deger };
  return { ...b, cycle: cevrimToplami(b.proc, b.chg) };
}

// Hızlı ekleme satırı: operasyon, sonra sayılar ("FRZ 30 5"). Yalnız sondaki sayılar süredir; operasyon adının içindeki sayı ada aittir.
// "fason" sözcüğü adımı dış üretim yapar, sayısı termin gündür.
export interface HizliYazi { aranan: string; fason: boolean; sayilar: string[] }
export function hizliCozumle(metin: string): HizliYazi {
  const p = metin.trim().split(/\s+/).filter((x) => x !== '');
  let i = p.length;
  while (i > 0 && /^\d+([.,]\d+)?$/.test(p[i - 1] ?? '')) i -= 1;
  const adlar = p.slice(0, i);
  const kalan = adlar.filter((x) => kucuk(x) !== 'fason');
  const fason = kalan.length > 0 && kalan.length < adlar.length;
  return { aranan: (fason ? kalan : adlar).join(' '), fason, sayilar: p.slice(i) };
}
const HIZLI_ONERI = 8;
// Sıra: kısaltması ya da kodu tam uyan, öyle başlayan, adı öyle başlayan, gerisi.
export function hizliOneriler(ops: readonly Operasyon[], aranan: string, enCok = HIZLI_ONERI): Operasyon[] {
  const sade = (x: string) => kucuk(x).replace(/ı/g, 'i');
  const s = sade(aranan);
  const puan = (o: Operasyon): number => {
    const kodlar = [sade(o.abbr ?? ''), sade(o.code)];
    if (kodlar.includes(s)) return 0;
    if (kodlar.some((x) => x.startsWith(s))) return 1;
    return sade(o.name).startsWith(s) ? 2 : 3;
  };
  return ops.filter((o) => o.aktif && urunAra({ code: `${o.abbr ?? ''} ${o.code}`, name: o.name }, aranan))
    .sort((a, b) => puan(a) - puan(b) || a.name.localeCompare(b.name, 'tr')).slice(0, enCok);
}
export function hizliAdim(op: Operasyon, y: HizliYazi, id: string): Adim {
  const [ilk, ikinci] = y.sayilar.map(sayiGirisi);
  const a = yeniAdim(op, id);
  if (y.fason) return { ...fasonaCevir(a, null, op, true), terminGun: ilk ?? null };
  const b = ilk == null ? a : sureYaz(a, 'setup', ilk);
  return ikinci == null ? b : sureYaz(b, 'proc', ikinci);
}

// Hazırlık bölümü (1310 a): setup toplamdır (hazırlık + ayar). Bölümü taşımayan adımda (eski kayıt, katalogdan gelen süre) sunucunun göç
// kuralı geçerlidir: süre varsa ayardır.
export interface HazirlikBolumu { hazirlik: number | null; ayarli: boolean; ayarDk: number | null }
export function toplamdanBolum(setup: number | null): HazirlikBolumu {
  const t = sureSayisi(setup);
  return t !== null && t > 0 ? { hazirlik: 0, ayarli: true, ayarDk: t } : { hazirlik: t, ayarli: false, ayarDk: null };
}
export function hazirlikBolumu(a: Adim): HazirlikBolumu {
  if (a.ayarli === undefined) return toplamdanBolum(a.setup);
  return { hazirlik: a.hazirlik ?? null, ayarli: a.ayarli, ayarDk: a.ayarli ? a.ayarDk ?? null : null };
}
// Yalnız toplam girilen yerde (akış tablosu) sunucunun kuralı: ayar işaretliyse fark ayara, değilse hazırlığa yazılır.
function toplamYaz(a: Adim, toplam: number | null): Adim {
  const h = hazirlikBolumu(a);
  if (toplam === null) return hazirlikYaz(a, { hazirlik: null, ayarDk: null });
  if (!h.ayarli) return hazirlikYaz(a, { hazirlik: toplam });
  const hazirlik = Math.min(h.hazirlik ?? 0, toplam);
  return hazirlikYaz(a, { hazirlik, ayarDk: Math.round((toplam - hazirlik) * 100) / 100 });
}
export function hazirlikYaz(a: Adim, d: Partial<HazirlikBolumu>): Adim {
  const b = { ...hazirlikBolumu(a), ...d };
  const ayarDk = b.ayarli ? b.ayarDk : null;
  const setup = b.hazirlik === null && ayarDk === null ? null : (b.hazirlik ?? 0) + (ayarDk ?? 0);
  return { ...a, hazirlik: b.hazirlik, ayarli: b.ayarli, ayarDk, setup };
}

/* ---------------- revizyon farkı ---------------- */

export interface FarkAdlari { op: (id: string) => string; istasyon: (id: string | null) => string; malzeme: (id: string) => string }
const J = (v: unknown): string => JSON.stringify(v);
const sayiBicim = (v: number, n: number) => v.toLocaleString('tr-TR', { maximumFractionDigits: n });
// Kayıtlı adım operasyonuyla eşlenir: araya adım girince OP numarası ve onunla kimliği kayar. Kaydedilmemiş adımın operasyonu yoktur.
const farkKimligi = (s: Adim): string => (s.opNo !== null && s.operasyonId !== undefined ? `op-${String(s.operasyonId)}` : s.id);
export function rotaFarki(A: readonly Adim[], B: readonly Adim[], ad: FarkAdlari): string[] {
  const out: string[] = [];
  const nm = (s: Adim) => `OP ${String(statuNo(s))} ${ad.op(s.opId)}`;
  const am = new Map(A.map((s) => [farkKimligi(s), s])); const bm = new Map(B.map((s) => [farkKimligi(s), s]));
  for (const s of B) if (!am.has(farkKimligi(s))) out.push(`Yeni adım: ${nm(s)}`);
  for (const s of A) if (!bm.has(farkKimligi(s))) out.push(`Silinen adım: ${nm(s)}`);
  const ao = sirali(A).map(farkKimligi).filter((id) => bm.has(id)); const bo = sirali(B).map(farkKimligi).filter((id) => am.has(id));
  if (J(ao) !== J(bo)) out.push('Adım sırası değişti');
  const dk = (v: number | null) => (v === null ? 'boş' : `${sayiBicim(v, 2)} dk`);
  const ALANLAR: readonly [keyof Adim, string, (v: Adim) => string][] = [
    ['opId', 'operasyon', (v) => ad.op(v.opId)], ['stationId', 'istasyon', (v) => ad.istasyon(v.stationId)],
    ['setup', 'hazırlık', (v) => dk(v.setup)], ['proc', 'işlem', (v) => dk(v.proc)], ['chg', 'değişim', (v) => dk(v.chg)],
    ['dep', 'bağlılık', (v) => ({ bagimli: 'bağımlı', ortulu: 'örtülü', bagimsiz: 'bağımsız' })[v.dep]],
    ['depQty', 'örtüşme', (v) => `${sayiBicim(v.depQty ?? 1, 0)} adet`], ['rejectPct', 'fire payı', (v) => `%${sayiBicim(v.rejectPct, 1)}`],
    ['split', 'makine kullanımı', (v) => (v.split === 'bol' ? 'paralel böl' : 'tek')],
    ['alts', 'alternatif', (v) => v.alts.map((x) => ad.istasyon(x)).join(', ') || 'yok'],
  ];
  for (const s of B) {
    const o = am.get(farkKimligi(s));
    if (!o) continue;
    const ch: string[] = [];
    for (const [f, l, fv] of ALANLAR) {
      if (f === 'depQty' && s.dep !== 'ortulu') continue;
      if (J(o[f]) !== J(s[f])) ch.push(`${l} ${fv(o)} → ${fv(s)}`);
    }
    s.ins.forEach((x, i) => {
      const p = o.ins.find((y) => y.itemId === x.itemId) ?? (o.ins[i]?.itemId === x.itemId ? o.ins[i] : undefined);
      if (!p) ch.push(`giren eklendi ${ad.malzeme(x.itemId)} ${sayiBicim(x.qty, 3)}`);
      else if (J(p) !== J(x)) {
        ch.push(`giren ${ad.malzeme(x.itemId)} ${sayiBicim(p.qty, 3)} → ${sayiBicim(x.qty, 3)}${p.scrap !== x.scrap ? `, fire %${sayiBicim(p.scrap, 1)} → %${sayiBicim(x.scrap, 1)}` : ''}`);
      }
    });
    for (const x of o.ins) if (!s.ins.some((y) => y.itemId === x.itemId)) ch.push(`giren çıkarıldı ${ad.malzeme(x.itemId)}`);
    if (J(o.outs) !== J(s.outs)) ch.push('yan ürünler değişti');
    if (fasonMu(o) !== fasonMu(s)) ch.push(`üretim yeri ${fasonMu(o) ? 'dış üretim' : 'iç üretim'} → ${fasonMu(s) ? 'dış üretim' : 'iç üretim'}`);
    else if (fasonMu(s) && o.fasonId !== s.fasonId) ch.push(!s.fasonId ? 'fason firma kaldırıldı' : o.fasonId ? 'fason firma değişti' : 'fason firma seçildi');
    if (muayeneTanimiMetni(o.muayene) !== muayeneTanimiMetni(s.muayene)) ch.push(`kaynağında muayene ${muayeneTanimiMetni(o.muayene) ?? 'seçilmedi'} → ${muayeneTanimiMetni(s.muayene) ?? 'seçilmedi'}`);
    if (adimDali(o) !== adimDali(s)) ch.push(`dal ${adimDali(o) ?? 'ana hat'} → ${adimDali(s) ?? 'ana hat'}`);
    if ((o.ciktiId ?? null) !== (s.ciktiId ?? null)) ch.push(`çıktı ${o.ciktiId ? ad.malzeme(o.ciktiId) : 'statülü'} → ${s.ciktiId ? ad.malzeme(s.ciktiId) : 'statülü'}`);
    if ((o.girisYeriId ?? null) !== (s.girisYeriId ?? null)) ch.push(s.girisYeriId ? 'giriş yeri seçildi' : 'giriş yeri varsayılan');
    if ((o.cikisYeriId ?? null) !== (s.cikisYeriId ?? null)) ch.push(s.cikisYeriId ? 'çıkış yeri seçildi' : 'çıkış yeri istasyonun yeri');
    if (J(adimBirlesen(o)) !== J(adimBirlesen(s))) ch.push(`birleşen ${adimBirlesen(o).join(', ') || 'yok'} → ${adimBirlesen(s).join(', ') || 'yok'}`);
    if (ch.length) out.push(`${nm(s)}: ${ch.join('; ')}`);
  }
  return out;
}

// Şartname adıma OP numarasıyla bağlıdır; adım bulunduktan sonra kendi revizyonundaki numarasıyla okunur. Silinen adımın şartnamesi ayrıca
// yazılmaz, yeni adımınki yazılır.
type SartnameliAdim = RevizyonSartnameleriCevabi['adimlar'][number];
export function sartnameFarki(A: readonly Adim[], B: readonly Adim[], eski: readonly SartnameliAdim[], yeni: readonly SartnameliAdim[], op: (id: string) => string): string[] {
  const am = new Map(A.map((s) => [farkKimligi(s), s]));
  const bagli = (l: readonly SartnameliAdim[], s: Adim | undefined): readonly AdimSartnamesi[] => l.find((x) => x.opNo === s?.opNo)?.sartnameler ?? [];
  const deger = (x: AdimSartnamesi | undefined): string => (x === undefined ? 'yok' : sartnameDegerleriMetni(x.yururlukte?.parametreler ?? [], x.degerler));
  return sirali(B).flatMap((s) => {
    const [e, y] = [bagli(eski, am.get(farkKimligi(s))), bagli(yeni, s)];
    const esi = (l: readonly AdimSartnamesi[], x: AdimSartnamesi) => l.find((k) => k.sartname.id === x.sartname.id);
    const satir = (once: AdimSartnamesi | undefined, sonra: AdimSartnamesi | undefined, ad: string) =>
      `OP ${String(statuNo(s))} ${op(s.opId)}: Şartname: ${ad}, ${deger(once)} → ${deger(sonra)}`;
    return [
      ...y.filter((x) => J(esi(e, x)?.degerler) !== J(x.degerler)).map((x) => satir(esi(e, x), x, x.sartname.ad)),
      ...e.filter((x) => esi(y, x) === undefined).map((x) => satir(x, undefined, x.sartname.ad)),
    ];
  });
}

/* ---------------- ara adımın çıktısı (3320 a) ---------------- */

// Çıktı, girenler gibi malzeme listesinden seçilir; yalnız aktif yarı mamul ve mamul kartı. Rotanın ürünü, rotada giren olan kart ve başka
// adımın çıktısı listelenmez (sunucunun ciktiDenetle kuralı). Kendi rotası olan kart listelenir ama seçilemez (uyarı ile; ciktiEngeli).
export const ciktiOlur = (m: Malzeme | undefined): boolean => !!m && m.aktif !== false && (yerelTur(m.type) === 'yari' || yerelTur(m.type) === 'mamul');
export function ciktiAdaylari(liste: readonly Malzeme[], q: string, sahipId: string, adimlar: readonly Adim[], adimId: string): Malzeme[] {
  const giren = new Set(adimlar.flatMap((a) => a.ins.map((g) => g.itemId)));
  const baskaCikti = new Set(adimlar.flatMap((a) => (a.id !== adimId && a.ciktiId != null ? [a.ciktiId] : [])));
  return malzemeAra(liste, q, 'all', false, sahipId).filter((m) => ciktiOlur(m) && !giren.has(m.id) && !baskaCikti.has(m.id));
}
export const ciktiEngeli = (m: Malzeme, rotali: (id: string) => boolean): string | null =>
  (rotali(m.id) ? `${m.code} kartının kendi rotası var; çıktı olamaz. Bu kartı girenlere ekleyebilirsin.` : null);
export const ciktiYaz = (a: Adim, id: string | null): Adim => ({ ...a, ciktiId: id });
// 4352, 5784: rotadan YM kartı açan Malzeme Ekle adresi: tür YM, ürünün adı ve kodu, parça tipini öneren operasyon kodu. Yarı mamul başka operasyonlara da girdiği için adına
// operasyon ve numarası yazılmaz. Kayıttan sonra aynı ürün ve adıma döner (sayfa: rota adresi).
export function ymOlusturYolu(sahip: Pick<Malzeme, 'id' | 'name' | 'code'>, a: Pick<Adim, 'id'>, opKodu: string | null, sayfa: string): string {
  const donus = `${sayfa}?urun=${encodeURIComponent(sahip.id)}&adim=${encodeURIComponent(a.id)}`;
  return `/malzemeler/yeni?${new URLSearchParams({ tur: 'yarimamul', ad: sahip.name.trim(), mamul: sahip.code, ...(opKodu ? { op: opKodu } : {}), donus }).toString()}`;
}
// 4248 R: adımın varsayılan giriş ve çıkış yeri (stok konumu); null istasyonun yeri.
export const adimYeriYaz = (a: Adim, alan: 'girisYeriId' | 'cikisYeriId', id: string | null): Adim => ({ ...a, [alan]: id });
// 4338: boş giriş yerinin varsayılanı, sunucunun kuralıyla aynı (stok rota-yeri): tek öncül fason değilse onun çıkış yeri, yoksa istasyonu;
// ilk adım, dal başı, birleşen adım, fason ya da istasyonsuz öncülde adımın kendi istasyonu.
export function girisVarsayilani(
  onculler: readonly Pick<Adim, 'fasonId' | 'fason' | 'stationId' | 'machineId' | 'cikisYeriId'>[], kendi: string, istasyonKodu: (id: string) => string | undefined,
): string {
  const o = onculler.length === 1 ? onculler[0]! : null;
  if (o === null || fasonMu(o)) return kendi;
  if (o.cikisYeriId) return 'Önceki adımın çıkış yeri';
  if (!o.stationId) return kendi;
  const kod = istasyonKodu(o.stationId);
  return `Önceki istasyonun yeri${kod ? ` (${kod})` : ''}`;
}
const YER_TURU_ADI: Readonly<Record<string, string>> = { istasyon: 'İstasyon', ara_alan: 'Ara alan', raf_gozu: 'Depo', depo_zemini: 'Depo' };
export const adimYeriBasligi = (y: { code: string; name: string | null; tur: string }): string =>
  `${YER_TURU_ADI[y.tur] ?? 'Yer'} · ${[y.code, y.name].filter(Boolean).join(' ')}`;

/* ---------------- kaydet gövdesi ---------------- */

const kimlik = (v: string, s: Adim, ne: string): number => {
  if (!/^\d+$/.test(v)) throw new Error(`OP ${String(statuNo(s))}: ${ne} sunucudaki kayıtla eşleşmiyor (eski kayıt); rota rota modülüne kaydedilmedi.`);
  return Number(v);
};
const BAGIMLILIK_SUNUCU: Readonly<Record<Bagimlilik, string>> = { bagimli: 'bekleyen', ortulu: 'akisli', bagimsiz: 'bagimsiz' };

// 4878: iki rota aynı mı. Adım kimliği ve OP numarası sayılmaz: yeni adımın kimliğini kayıttan sonra sunucu verir; kaydedilecek içerik karşılaştırılır.
export function ayniIcerik(a: readonly Adim[], b: readonly Adim[], operasyon: (id: string) => Operasyon | undefined): boolean {
  const icerik = (l: readonly Adim[]) => JSON.stringify(kaydetGovdesi(l.map(({ sartnameKaynagi: _s, ...x }) => x), [], operasyon));
  try { return icerik(a) === icerik(b); } catch { return false; }
}

// Taslak rota modülünün kaydet gövdesine çevrilir (prototipte rotaGovdesi). OP numarası yalnız revizyonda zaten varsa gider; yeni adım
// numarasını sunucudan alır. Sunucuya gidemeyecek adım (katalogda olmayan operasyon, eski kimlik) açıklamayla durur.
export function kaydetGovdesi(adimlar: readonly Adim[], izinliOpNolar: readonly number[], operasyon: (id: string) => Operasyon | undefined): Record<string, unknown>[] {
  const izinli = new Set(izinliOpNolar);
  const siralilar = sirali(adimlar);
  return siralilar.map((s, i) => {
    const op = operasyon(s.opId);
    if (!op) throw new Error(`OP ${String(statuNo(s))}: operasyon tanımı Operasyonlar bölümündeki karta bağlı değil; rota rota modülüne kaydedilmedi.`);
    const son = i === siralilar.length - 1;
    const mk = s.machineId ? kimlik(s.machineId, s, 'Makine') : null;
    const ist = s.stationId ? kimlik(s.stationId, s, 'İstasyon') : null;
    // 4298: dış kontrol adımı kaynaksızdır; süresi gün beklemesidir (fason gibi).
    const disKontrol = disKontrolMu(s);
    const kaynak = disKontrol ? null : mk ? { tur: 'makine', id: mk } : ist ? { tur: 'istasyon', id: ist } : s.fasonId ? { tur: 'fason', id: Number(s.fasonId) }
      : s.fason ? { tur: 'fason', id: null } : s.kisiId ? { tur: 'kisi', id: Number(s.kisiId) } : null;
    const fason = kaynak?.tur === 'fason' || disKontrol;
    const proc = (sureSayisi(s.proc) ?? 0) > 0 ? s.proc : null;
    const chg = proc === null ? null : sureSayisi(s.chg);
    return {
      ...(s.opNo !== null && izinli.has(s.opNo) ? { opNo: s.opNo } : { opNo: null, ...(s.sartnameKaynagi ? { sartnameKaynagi: s.sartnameKaynagi } : {}) }),
      operasyonTipiId: Number(op.id),
      ad: s.name.trim() !== '' ? s.name : op.name,
      kaynak,
      ayarSuresiDk: fason ? null : sureSayisi(s.setup) ?? 0,
      // Sunucu toplamı bölümden yeniden hesaplar; fasonda süre yoktur.
      ...(fason ? { hazirlikDk: null, ayar: false, ayarDk: null } : (() => {
        const h = hazirlikBolumu(s);
        return { hazirlikDk: h.hazirlik ?? (h.ayarDk === null ? 0 : null), ayar: h.ayarli, ayarDk: h.ayarDk };
      })()),
      islemSuresiDk: fason ? null : proc,
      degisimSuresiDk: fason ? null : chg,
      birimSureDk: null,
      terminGun: fason ? s.terminGun : null,
      ...(s.kontrolDisi === undefined ? {} : { kontrolDisi: disKontrol }),
      // 5526: tanım yalnız işaretli operasyonda gider; adımın bugünkü yerine uymayan seçim boş gider, yeniden seçilir.
      ...(s.muayene === undefined ? {} : {
        muayene: s.muayene === null || !muayeneOperasyonuMu(op) ? null
          : { ...s.muayene, yer: (s.muayene.yer === 'firmada') === disKontrol && kaynak?.tur !== 'fason' ? s.muayene.yer : null },
      }),
      // 4360: tür yalnız fasonda gider; seçilmemişse operasyon grubundan varsayılan yazılır ki kayıtlı adım ekranda gördüğüyle aynı olsun.
      fasonTuru: kaynak?.tur === 'fason' ? s.fasonTuru ?? fasonTuruVarsayilani({ grup: op.group ?? null }) : null,
      // 4477: taşımayan yerel taslakta gönderilmez (sunucu korur). Yalnız fasonda; "yalnız adet ve hasar"da bekleme yoktur.
      ...(s.donusKontrolu === undefined ? {} : { donusKontrolu: kaynak?.tur === 'fason' ? s.donusKontrolu : null }),
      ...(s.kontrolBeklemeGun === undefined ? {} : { kontrolBeklemeGun: kaynak?.tur === 'fason' && s.donusKontrolu !== 'adet_hasar' ? s.kontrolBeklemeGun : null }),
      bagimlilik: BAGIMLILIK_SUNUCU[s.dep],
      devirAdedi: s.dep === 'ortulu' ? Math.max(1, Math.round(s.depQty ?? 1)) : null,
      firePayiYuzde: Number(s.rejectPct) || 0,
      makineKullanimi: s.split === 'bol' ? 'paralel' : 'tek',
      enKucukParca: s.split === 'bol' && (s.minLot ?? 0) > 0 ? Math.round(s.minLot ?? 0) : null,
      yenidenAyar: s.resetup !== false,
      // Seçimi bilinmeyen adımda alan gönderilmez: sunucu kayıtlı seçimi korur.
      ...(s.ilkParca === undefined ? {} : { ilkParca: s.ilkParca }),
      // 3708: kontrol türü yalnız fason adımda anlamlıdır; sunucu geçersiz seçimi (sonraki adım fason değil) GKK'ya çevirir.
      ...(s.kontrolTuru === undefined ? {} : { kontrolTuru: fason && !disKontrol ? s.kontrolTuru : 'gkk', muayeneSuresiSaat: fason && !disKontrol && s.kontrolTuru === 'kaynakta' ? s.muayeneSuresiSaat ?? null : null }),
      dal: adimDali(s),
      birlesen: [...adimBirlesen(s)],
      // Çarpanı taşımayan yerel taslakta alan gönderilmez: sunucu kayıtlı çarpanı korur.
      ...(s.adetCarpani === undefined ? {} : { adetCarpani: adimDali(s) === null ? null : s.adetCarpani }),
      // Taşımayan yerel taslakta gönderilmez: sunucu kayıtlı değeri korur (3814 a). Fasonda tezgâh çevrimi yoktur.
      ...(s.cevrimdeParca === undefined ? {} : { cevrimdeParca: fason ? 1 : s.cevrimdeParca }),
      // 4366 a: taşımayan yerel taslakta gönderilmez (sunucu korur). Bekleme fasonda da geçerlidir (dönüşte kuruma gibi).
      ...(s.beklemeDk === undefined ? {} : { beklemeDk: s.beklemeDk }),
      // Çıktıyı taşımayan yerel taslakta alan gönderilmez: sunucu kayıtlı çıktıyı korur (3320 a).
      // Son adımın çıktısı ürünün kendisidir: sona taşınan adımın seçimi gönderilmez (sunucu son adımda çıktıyı reddeder).
      ...(s.ciktiId === undefined ? {} : { ciktiMalzemeId: s.ciktiId === null || son ? null : kimlik(s.ciktiId, s, 'Çıktı kalemi') }),
      // 4248 R: yeri taşımayan adımda alan gönderilmez (sunucu kayıtlı yeri korur); fason adımın yeri yoktur.
      ...(s.girisYeriId === undefined ? {} : { girisKonumId: s.girisYeriId === null || fason ? null : kimlik(s.girisYeriId, s, 'Giriş yeri') }),
      ...(s.cikisYeriId === undefined ? {} : { cikisKonumId: s.cikisYeriId === null || fason ? null : kimlik(s.cikisYeriId, s, 'Çıkış yeri') }),
      adaylar: [
        ...s.alts.map((id) => {
          const t = s.altTimes[id];
          return {
            kaynak: { tur: 'istasyon', id: kimlik(id, s, 'Alternatif istasyon') }, ayarSuresiDk: sureSayisi(t?.setup ?? null),
            birimSureDk: (t?.cycle ?? 0) > 0 ? t?.cycle ?? null : null, islemSuresiDk: null, degisimSuresiDk: null,
          };
        }),
        ...s.digerAdaylar.map((x) => ({
          kaynak: { tur: x.tur, id: Number(x.id) }, ayarSuresiDk: x.setup, birimSureDk: null,
          islemSuresiDk: (x.proc ?? 0) > 0 ? x.proc : null, degisimSuresiDk: (x.proc ?? 0) > 0 ? x.chg : null,
        })),
      ],
      bilesenler: s.ins.map((x) => ({ malzemeId: kimlik(x.itemId, s, 'Girdi kalemi'), miktar: Number(x.qty) || 0, fireYuzde: Number(x.scrap) || 0 })),
      yanUrunler: s.outs.map((x) => ({ malzemeId: kimlik(x.itemId, s, 'Yan ürün'), miktar: Number(x.qty) || 0 })),
    };
  });
}

// Sunucunun reddettiği alan "adimlar.<n>..." ise ileti adımı ekrandaki OP numarası ve operasyon adıyla başlar.
export function rotaHataMetni(ileti: string, alan: string | null, adimlar: readonly Adim[], opAdi: (id: string) => string | null): string {
  const n = /^adimlar\.(\d+)\b/.exec(alan ?? '');
  const s = n ? sirali(adimlar)[Number(n[1])] : undefined;
  if (!s) return ileti;
  const ad = opAdi(s.opId);
  return `OP ${String(statuNo(s))}${ad ? ` ${ad}` : ''}: ${ileti.replace(/^OP \d+: /, '')}`;
}

// Malzeme seçici (Girenler, Yan ürünler): koda ve ada göre süzer, türe göre süzgeç; kodu yazılanla başlayan önce gelir.
export const SECICI_TURLERI: readonly (readonly [string, string])[] = [['all', 'Tümü'], ['mamul', 'MM'], ['yari', 'YM'], ['ham', 'HM']];
// Tablo önerisinin ikinci satırı: aynı üründen çıkan yarı mamullerin adı aynıdır, onları parça tipi ayırır (5784).
export const malzemeEki = (m: Malzeme): string => [m.name, m.parcaTipi].filter(Boolean).join(' · ');
export function malzemeAra(liste: readonly Malzeme[], q: string, tur: string, girdi: boolean, haricId: string | null): Malzeme[] {
  const s = kucuk(q.trim());
  return liste
    .filter((m) => (tur === 'all' || m.type === tur) && (!girdi || girdiOlur(m)) && m.id !== haricId && (!s || kucuk(`${m.code} ${m.name}`).includes(s)))
    .map((m) => ({ m, bas: s && kucuk(m.code).startsWith(s) ? 0 : 1 }))
    .sort((a, b) => a.bas - b.bas || a.m.code.localeCompare(b.m.code, 'tr'))
    .map((x) => x.m);
}

/* ---------------- adımın şartnameleri (971 a, 989 a) ---------------- */

// Sözleşmedeki AZAMI_ADIM_SARTNAMESI; istemci sözleşmeden yalnız tip alır.
export const AZAMI_ADIM_SARTNAMESI = 5;
export type AdimSartnamesi = RevizyonSartnameleriCevabi['adimlar'][number]['sartnameler'][number];

export const kapsamaUyar = (kapsam: SartnameKapsami, fason: boolean): boolean => kapsam === 'ikisi' || (kapsam === 'fason') === fason;

// Eklenebilen: kullanımda, yayınlanmış sürümü olan, adımın türüne (iç ya da fason) uyan ve adımda olmayan şartname. Sunucu da aynısını reddeder.
export function eklenebilirSartnameler(liste: readonly SartnameOzeti[], bagli: ReadonlySet<number>, fason: boolean): SartnameOzeti[] {
  return liste
    .filter((s) => s.aktif && s.yururlukteSurumNo !== null && !bagli.has(s.id) && kapsamaUyar(s.kapsam, fason))
    .sort((a, b) => a.kod.localeCompare(b.kod, 'tr'));
}

// Satırın durumu: onaya göndermede ve emir açılırken reddedilecek eksikler önce gelir.
export function adimSartnameDurumu(x: AdimSartnamesi): { tamam: boolean; metin: string } {
  if (x.yururlukte === null) return { tamam: false, metin: 'Yayınlanmış sürümü yok' };
  if (x.kapsamUyumsuz) return { tamam: false, metin: x.sartname.kapsam === 'fason' ? 'Yalnız fason adıma uyar' : 'Yalnız iç adıma uyar' };
  if (x.eksikler.length > 0) return { tamam: false, metin: `Eksik: ${x.eksikler.join(', ')}` };
  return { tamam: true, metin: 'Tam' };
}

// Şartname taslak revizyonda ve OP numarası olan adımda değişir. Rotanın kaydı beklerken yazılmaz: iki yazım aynı sürümü okur, biri reddedilir.
export function adimSartnameKilidi(g: { revDurumu: RevDurumu | null; opNo: number | null; kayitBekliyor: boolean }): string | null {
  if (g.revDurumu === null) return 'Rota kaydedilince şartname eklenir.';
  if (g.opNo === null) return 'Adım kaydedilip OP numarası alınca şartname eklenir.';
  if (g.revDurumu === 'onay') return 'Revizyon onayda; şartnameyi değiştirmek için taslağa geri gönder.';
  if (g.revDurumu !== 'taslak') return 'Şartname taslak revizyonda değişir.';
  if (g.kayitBekliyor) return 'Rota değişikliği kaydedilince şartname değişir.';
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Patlamış rota (1476-F): sunucunun önizlemesinin gösterimi. Numara, dal ve kök başına adet sunucudadır; burada yalnız sıra ve özet.
export type OnizlemeDugumu = PatlatmaOnizlemeCevabi['dugumler'][number];

const yolParcalari = (dugum: string): number[] => dugum.split('.').map(Number);
// Ağaç sırası: kök önce, her düğümün altı yol sırasıyla (tüketen adım sırası). Emir sırası sunucudan geldiği gibidir (alt önce).
export function agacSirasi(dugumler: readonly OnizlemeDugumu[]): OnizlemeDugumu[] {
  return [...dugumler].sort((a, b) => {
    const x = yolParcalari(a.dugum);
    const y = yolParcalari(b.dugum);
    for (let i = 0; i < Math.min(x.length, y.length); i += 1) if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0);
    return x.length - y.length;
  });
}

export function onizlemeOzeti(dugumler: readonly OnizlemeDugumu[]): { katman: number; parca: number; adim: number } {
  return {
    katman: dugumler.length === 0 ? 0 : Math.max(...dugumler.map((d) => d.katman)) + 1,
    parca: dugumler.length,
    adim: dugumler.reduce((t, d) => t + d.adimlar.length, 0),
  };
}

// Düğümün adedi: kök başına adet x gösterilen miktar (baz kipte 1). Kök başına adet ondalık metindir.
export const dugumAdedi = (d: Pick<OnizlemeDugumu, 'kokBasina'>, miktar: number): number => Math.round(Number(d.kokBasina) * miktar * 10_000) / 10_000;

// ----- hammadde önerisi (1709; 1726 a, 1727 a) -----
type HamOneri = HamOnerisiCevabi['oneriler'][number];
const yuvarla = (x: number, basamak: number): number => Math.round(x * 10 ** basamak) / 10 ** basamak;

// Kartın bir adedinden kesilen ürün sayısı, stok kontrolünün hesabıyla aynı: kesim boyunda kesme payı vardır, son parçadan sonra kesim
// yapılmaz. Blok ve disk tek parçadır. Levhada yerleşim bilinmediği için null.
export function kartaDusenParca(o: Pick<HamOneri, 'form' | 'olcu' | 'kesimBoyuMm'> & { kesmeMm: number | null }): number | null {
  switch (o.form) {
    case 'blok':
    case 'disk': return 1;
    case 'levha': return null;
    case 'cubuk':
    case 'altigen':
    case 'lama':
    case 'boru': {
      const boy = o.olcu['l'];
      if (boy === undefined || o.kesimBoyuMm === null || o.kesimBoyuMm <= 0) return null;
      const n = Math.floor((boy + (o.kesmeMm ?? 0)) / o.kesimBoyuMm + 1e-9);
      return n >= 1 ? n : null;
    }
  }
}

// 1 ürün için önerilen kartın miktarı, kartın biriminde: kg ham hacim x yoğunluk; m ve mm kesim boyu (1727 a); adet kartın payı (5430).
// Pay aşağı yuvarlanır: yukarı yuvarlansa bir çubuğun son parçasına malzeme yetmez görünür. Başka birimde ya da ölçü bilinmiyorsa null:
// sayı uydurulmaz, kullanıcı yazar.
export function hamOneriMiktari(o: Pick<HamOneri, 'hamHacimMm3' | 'yogunluk' | 'form' | 'olcu' | 'kesimBoyuMm'> & { kesmeMm: number | null }, birim: string | null): number | null {
  switch ((birim ?? '').trim().toLocaleLowerCase('tr')) {
    case 'kg': return o.yogunluk === null || o.hamHacimMm3 <= 0 ? null : yuvarla((o.hamHacimMm3 / 1000) * o.yogunluk / 1000, 3);
    case 'm': return o.kesimBoyuMm === null ? null : yuvarla(o.kesimBoyuMm / 1000, 4);
    case 'mm': return o.kesimBoyuMm;
    case 'adet': {
      const n = kartaDusenParca(o);
      const pay = n === null ? 0 : Math.floor(10_000 / n) / 10_000;
      return pay > 0 ? pay : null;
    }
    default: return null;
  }
}

// Öneri yalnız rotada ham madde girdisi yokken gösterilir (1726 a); listede olmayan ya da girdi olamayan kart önerilmez.
export const hamGirdisiVar = (adimlar: readonly Adim[], malzeme: ReadonlyMap<string, Malzeme>): boolean =>
  adimlar.some((a) => a.ins.some((g) => malzeme.get(g.itemId)?.type === 'ham'));
export const onerilebilirKartlar = (oneriler: readonly HamOneri[], malzeme: ReadonlyMap<string, Malzeme>): { oneri: HamOneri; kart: Malzeme }[] =>
  oneriler.flatMap((oneri) => {
    const kart = malzeme.get(String(oneri.malzemeNo));
    return kart !== undefined && kart.aktif && kart.girdiOlabilir ? [{ oneri, kart }] : [];
  });

// 2557: önizlemeye gönderilecek sipariş miktarı. Sunucu yalnız 1..1 000 000 tam sayı alır; baz kipte, 1'de ve tam sayı olmayan miktarda
// parametre gönderilmez (sunucu 1 alır) ve ekran sayıları kök başına gösterir. `kesirli` tam sayı olmayan sipariş miktarını bildirir.
export const ONIZLEME_AZAMI_MIKTAR = 1_000_000;
export function onizlemeMiktari(baz: boolean, miktar: number): { gonderilen: number | null; kesirli: boolean } {
  if (baz) return { gonderilen: null, kesirli: false };
  const gecerli = Number.isInteger(miktar) && miktar >= 1 && miktar <= ONIZLEME_AZAMI_MIKTAR;
  return { gonderilen: gecerli && miktar !== 1 ? miktar : null, kesirli: !gecerli };
}

// 4366: süre her zaman dakika saklanır; ekran birimi yalnız gösterimdir. Gün takvim günüdür (yalnız beklemede: tezgâhı tutan sürede vardiya belirsiz).
export type SureBirimi = 'dk' | 'sa' | 'gun';
export const SURE_BIRIM_DK: Readonly<Record<SureBirimi, number>> = { dk: 1, sa: 60, gun: 1440 };
export const SURE_BIRIM_ADI: Readonly<Record<SureBirimi, string>> = { dk: 'dk', sa: 'sa', gun: 'gün' };
export function uygunBirim(dk: number | null, izinli: readonly SureBirimi[]): SureBirimi {
  for (const b of ['gun', 'sa'] as const) if (izinli.includes(b) && dk !== null && dk > 0 && dk % SURE_BIRIM_DK[b] === 0) return b;
  return 'dk';
}
export const birimliSure = (dk: number, izinli: readonly SureBirimi[] = ['dk', 'sa', 'gun']): string => {
  const b = uygunBirim(dk, izinli);
  return `${String(Math.round((dk / SURE_BIRIM_DK[b]) * 100) / 100).replace('.', ',')} ${SURE_BIRIM_ADI[b]}`;
};
export const beklemeYaz = (a: Adim, dk: number | null): Adim => ({ ...a, beklemeDk: dk === null || dk === 0 ? null : dk });
