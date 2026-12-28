import type { BekleyenHatali, GelecekSepetCevabi, IsMalzemeleriCevabi, IstasyonSepetiCevabi, IstasyonSepetiSatiri, OkutCozCevabi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import { kaliteyeVerilmedi } from '../kalite-merkezi/disari.ts';
import { acikIstek, eldekiMalzeme, isteMiktari, malzemeYetiyor, yerdenAlinacak } from './is-malzeme-durumu.ts';
import { fasonIsEmri, satirAnahtari, teslimeUygun } from './sepet-kalitesi.ts';
import { birakmaGeriAlinir } from './son-adim-yeri.ts';

// İşim ekranının Malzeme ve Gönder içi (4868): dört okuma tek iş görünümüne çevrilir. Satır malzemenin aynı hâldeki parçasıdır (hâl, kalite,
// miktar) ve en çok bir düğmesi vardır; düğme malzemenin değil parçanındır. Saf: hiçbir şey yazmaz, okumaz.
type Is = IsMalzemeleriCevabi['isler'][number];
type Girdi = Is['malzemeler'][number];
type Onceki = GelecekSepetCevabi['satirlar'][number];
export type ParcaEylemi = 'al' | 'cek' | 'iste' | 'gonder' | 'geri' | 'geri-cek' | 'bildir' | 'fason-alana' | 'sevkiyata' | 'geri-al';
export type ParcaKaynagi =
  | { tur: 'teslim'; t: Teslim }
  | { tur: 'onceki'; x: Onceki }
  | { tur: 'girdi'; is: Is; m: Girdi }
  | { tur: 'kabul'; is: Is; m: Girdi; konumId: number; konum: string }
  | { tur: 'artan'; is: Is; m: Girdi; bildirildi: boolean }
  | { tur: 'sepet'; x: IstasyonSepetiSatiri };
export interface Parca { anahtar: string; miktar: string; durum: string; ton: RozetTonu; eylem: ParcaEylemi | null; kaynak: ParcaKaynagi }
// burada: istasyonda ve emre verilmiş; gereken kalan iş içindir. İkisi de okunan sayıdır.
export interface GirdiBasligi { anahtar: string; is: Is; m: Girdi; burada: string; parcalar: Parca[] }
export interface IsimGorunumu {
  girdiler: GirdiBasligi[];
  // Seçili işe gelen ama hiçbir girdisine yazılmayan (reçetede olmayan ya da başka adımın malzemesi).
  girdisiz: Parca[];
  gonder: Parca[];
  // Aşağıdakiler seçili işin değildir; "Diğer"de kaybolmasın diye sayısıyla görünür.
  belirsiz: Parca[];
  artan: Parca[];
  // Hatalı kaydı olmayan ama kalitenin ayırdığı parça (lot reddi, giriş kontrolü); geri verilmez.
  ayrilan: Parca[];
  alinmadi: Parca[];
  // Alan beklemeden bırakılmış, süresi dolmadan geri alınabilen.
  birakilan: Parca[];
  oteki: Parca[];
}
export interface IsimVerisi {
  istasyonId: number; uretimEmriId: number | null; opNo: number | null;
  isler: IsMalzemeleriCevabi['isler']; gelenler: readonly Teslim[]; gelecek: GelecekSepetCevabi['satirlar'];
  sepet: Pick<IstasyonSepetiCevabi, 'emirler' | 'satirlar'>; gonderdiklerim: readonly Teslim[]; simdi: number;
}

const metin = (n: number): string => (Math.round(n * 1000) / 1000).toFixed(3);
const topla = (l: readonly { miktar: string }[]): number => l.reduce((t, x) => t + Number(x.miktar), 0);
const teslimParcasi = (t: Teslim): Parca => ({ anahtar: `t${String(t.id)}`, miktar: t.miktar, durum: 'Geldi', ton: 'bilgi', eylem: 'al', kaynak: { tur: 'teslim', t } });
const sepetAnahtari = (x: IstasyonSepetiSatiri): string => `s${satirAnahtari(x)}-${String(x.uretimEmriId ?? 0)}`;

// Burada üretilmiş parça: rotada gideceği yer varsa gönderilir. Fasona gidecek parça sevkiyat alanına götürülebilir ama bu operatörün görevi
// değildir (depo alır), "Sıradaki"ye girmez. Kararı bekleyen, red ve aynı istasyonda süren parçanın düğmesi yoktur; nedeni ekranda yazar.
export function gonderParcasi(x: IstasyonSepetiSatiri): Parca {
  const ortak = { anahtar: sepetAnahtari(x), miktar: x.miktar, kaynak: { tur: 'sepet' as const, x } };
  if (Number(x.miktar) <= 0) return { ...ortak, miktar: x.yolda, durum: 'Yolda', ton: 'uyari', eylem: null };
  if (x.kaliteDurumu === 'red') return { ...ortak, durum: 'Red', ton: 'hata', eylem: null };
  if (!teslimeUygun(x)) return { ...ortak, durum: 'Karar bekliyor', ton: 'uyari', eylem: null };
  if (x.depoda !== undefined) return { ...ortak, durum: 'Depoda', ton: 'tamam', eylem: x.depoda.sevkiyatAlani ? 'sevkiyata' : null };
  if (x.sonraki !== null || x.sonrakiYok === 'son-adim') return { ...ortak, durum: 'Hazır', ton: 'tamam', eylem: 'gonder' };
  if (x.sonrakiYok === 'fason') return { ...ortak, durum: 'Fasona gidecek', ton: 'bilgi', eylem: fasonIsEmri(x) === null ? null : 'fason-alana' };
  if (x.sonrakiYok === 'ayni-istasyon') return { ...ortak, durum: 'Burada sürecek', ton: 'bilgi', eylem: null };
  return { ...ortak, durum: 'Rota dışı', ton: 'uyari', eylem: null };
}
// İşi bitmiş hammadde depoya geri verilir; sonraki istasyona gönderilemez.
const artanParcasi = (x: IstasyonSepetiSatiri): Parca => {
  const ortak = { anahtar: sepetAnahtari(x), miktar: x.miktar, kaynak: { tur: 'sepet' as const, x } };
  return teslimeUygun(x) ? { ...ortak, durum: x.uretimEmriId === null ? 'İşi yok' : 'Arttı', ton: 'uyari', eylem: 'geri' }
    : { ...ortak, durum: x.kaliteDurumu === 'red' ? 'Red' : 'Karar bekliyor', ton: x.kaliteDurumu === 'red' ? 'hata' : 'uyari', eylem: null };
};

// Bitmiş işten artan parça bu işe yalnız Planlama verir (4985); operatör bir kez bildirir. Sayısı gereken toplamına girmez: henüz bu işin değildir.
function artanSatiri(is: Is, m: Girdi): Parca[] {
  if (m.artan === undefined) return [];
  const bildirildi = m.artan.bildirildi !== null;
  return [{
    anahtar: `a${String(is.uretimEmriId)}-${String(is.opNo)}-${String(m.malzemeId)}`, miktar: m.artan.miktar, durum: bildirildi ? 'Planlamaya bildirildi' : 'Onay gerekir', ton: bildirildi ? 'bilgi' : 'uyari',
    eylem: bildirildi ? null : 'bildir', kaynak: { tur: 'artan', is, m, bildirildi },
  }];
}
// Girdinin parçaları: gereken = burada + gelen + önceki istasyonda bekleyen + istenen + eksik. Aynı teslim iki adıma birden yazılmaz.
function girdiParcalari(is: Is, m: Girdi, gelenler: readonly Teslim[], onceki: readonly Onceki[]): Parca[] {
  const k = `${String(is.uretimEmriId)}-${String(is.opNo)}-${String(m.malzemeId)}`;
  const l: Parca[] = [
    ...gelenler.map(teslimParcasi),
    ...onceki.map((x): Parca => ({ anahtar: `o${String(x.kaynak.id)}-${satirAnahtari(x)}`, miktar: x.miktar, durum: 'Önceki istasyonda', ton: 'bilgi', eylem: 'cek', kaynak: { tur: 'onceki', x } })),
  ];
  if (malzemeYetiyor(m)) return l;
  const parca = (tur: string, miktar: number, durum: string, ton: RozetTonu, eylem: ParcaEylemi | null): Parca => ({ anahtar: `${tur}${k}`, miktar: metin(miktar), durum, ton, eylem, kaynak: { tur: 'girdi', is, m } });
  // Yolda olup bu kişinin gelenlerinde görünmeyen (birleşmiş kol, başka alıcı): istenmez, alınamaz da.
  const gizliYolda = Number(m.yolda ?? '0') - topla(gelenler);
  if (gizliYolda > 0.0005) l.push(parca('y', gizliYolda, 'Yolda', 'bilgi', null));
  // Fasondan dönen önceki adım parçası mal kabuldedir; oradan alınır, depodan istenmez (3919).
  const kabul = m.tasinan ? m.yerler.find((y) => y.tur === 'kabul') : undefined;
  const kabulde = kabul === undefined ? 0 : Number(yerdenAlinacak(m, kabul.konumId, null));
  if (kabul !== undefined && kabulde > 0.0005) l.push({ ...parca('k', kabulde, 'Mal kabulde', 'bilgi', 'cek'), kaynak: { tur: 'kabul', is, m, konumId: kabul.konumId, konum: kabul.konum } });
  const oncekide = topla(onceki);
  const kalan = Number(isteMiktari(m)) - kabulde - oncekide;
  const acik = m.istek !== null && acikIstek(m.istek.durum);
  if (kalan <= 0.0005) return l;
  if (acik) l.push(parca('i', kalan, 'İstendi', 'uyari', null));
  // Önceki adımın parçası depodan istenmez (sunucu reddeder); önceki istasyon bitirince gelir.
  else if (m.tasinan) l.push(parca('b', kalan, 'Önceki adımda', 'uyari', null));
  // Sunucu isteği önceki istasyondakini düşmeden bekler; o alınmadan istenirse aynı malzeme iki kez gelir. Alınınca kalan istenir.
  else l.push(parca('e', kalan, 'Eksik', 'hata', oncekide > 0.0005 ? null : 'iste'));
  return l;
}

const adimIsleri = (isler: readonly Is[], uretimEmriId: number | null, opNo: number | null): Is[] => isler.filter((x) => x.uretimEmriId === uretimEmriId && (opNo === null || x.opNo === opNo));
// Satırları adımın girdilerine dağıtır; her satır en çok bir girdiye yazılır, sırası gelen ilk girdi alır.
type GirdiSatiri = { uretimEmriId: number | null; malzemeId: number; statuId: number | null };
function girdiyeDagitan(): <T extends GirdiSatiri>(is: Is, m: Girdi, l: readonly T[], ad: (x: T) => string) => T[] {
  const kullanilan = new Set<string>();
  return (is, m, l, ad) => l.filter((x) => {
    // Ham girdi ile önceki adımın parçası aynı malzeme numarasını taşıyabilir; statü ayırır.
    if (x.uretimEmriId !== is.uretimEmriId || x.malzemeId !== m.malzemeId || (x.statuId !== null && !m.tasinan) || kullanilan.has(ad(x))) return false;
    kullanilan.add(ad(x));
    return true;
  });
}
const oncekiAdi = (x: Onceki): string => `o${String(x.kaynak.id)}-${satirAnahtari(x)}-${String(x.uretimEmriId ?? 0)}`;
// Eldeki kalan işe yetiyorsa önceki istasyonda bekleyen parçayı almak iş değildir.
const cekilir = (m: Girdi): boolean => !malzemeYetiyor(m);
// Önceki istasyonda bekleyenlerden bu adımın alacakları: iş akışı şeridi ile İşim aynı satırları sayar.
export function cekilecekler(isler: readonly Is[], uretimEmriId: number, opNo: number | null, bekleyen: readonly Onceki[]): Onceki[] {
  const dagit = girdiyeDagitan();
  return adimIsleri(isler, uretimEmriId, opNo).flatMap((is) => is.malzemeler.flatMap((m) => {
    const benim = dagit(is, m, bekleyen, oncekiAdi);
    return cekilir(m) ? benim : [];
  }));
}

export function isimKur(v: IsimVerisi): IsimGorunumu {
  const buIs = adimIsleri(v.isler, v.uretimEmriId, v.opNo);
  const dagit = girdiyeDagitan();
  const kullanilan = new Set<number>();
  const buraya = v.gelenler.filter((t) => t.durum === 'yolda' && t.hedef.istasyonId === v.istasyonId);
  const girdiler = buIs.flatMap((is) => is.malzemeler.map((m): GirdiBasligi => {
    const gelen = dagit(is, m, buraya, (t) => `t${String(t.id)}`);
    for (const t of gelen) kullanilan.add(t.id);
    const onceki = dagit(is, m, v.gelecek, oncekiAdi);
    return { anahtar: `${String(is.opNo)}-${String(m.malzemeId)}-${m.tasinan ? 't' : 'h'}`, is, m, burada: metin(eldekiMalzeme(m)), parcalar: [...girdiParcalari(is, m, gelen, onceki), ...artanSatiri(is, m)] };
  }));
  const acikEmirler = new Set([...v.sepet.emirler.map((e) => e.id), ...v.isler.map((x) => x.uretimEmriId)]);
  const uretilen = v.sepet.satirlar.filter((x) => x.koken === 'uretim' && (Number(x.miktar) > 0 || Number(x.yolda) > 0));
  const isliMi = (id: number | null): boolean => id !== null && acikEmirler.has(id);
  const isiKalmayan = v.sepet.satirlar.filter((x) => x.koken !== 'uretim' && Number(x.miktar) > 0 && !isliMi(x.uretimEmriId));
  return {
    girdiler,
    gonder: uretilen.filter((x) => x.uretimEmriId !== null && x.uretimEmriId === v.uretimEmriId).map(gonderParcasi),
    oteki: [...buraya.filter((t) => t.uretimEmriId !== null && t.uretimEmriId !== v.uretimEmriId && isliMi(t.uretimEmriId)).map(teslimParcasi), ...uretilen.filter((x) => x.uretimEmriId === null || x.uretimEmriId !== v.uretimEmriId).map(gonderParcasi)],
    artan: isiKalmayan.filter(teslimeUygun).map(artanParcasi),
    ayrilan: isiKalmayan.filter((x) => !teslimeUygun(x)).map(artanParcasi),
    girdisiz: buraya.filter((t) => !kullanilan.has(t.id) && t.uretimEmriId !== null && t.uretimEmriId === v.uretimEmriId).map(teslimParcasi),
    // Emri olmayan ya da emrinin burada işi kalmamış gelen; öteki işlerin gelenleri `oteki`dedir.
    belirsiz: buraya.filter((t) => t.uretimEmriId === null || (t.uretimEmriId !== v.uretimEmriId && !isliMi(t.uretimEmriId))).map(teslimParcasi),
    alinmadi: v.gonderdiklerim.filter((t) => t.kaynak.istasyonId === v.istasyonId && (t.durum === 'yolda' || t.durum === 'red'))
      .map((t): Parca => ({ anahtar: `g${String(t.id)}`, miktar: t.miktar, durum: t.durum === 'red' ? 'Almadı' : 'Alınmadı', ton: t.durum === 'red' ? 'hata' : 'uyari', eylem: t.durum === 'yolda' ? 'geri-cek' : null, kaynak: { tur: 'teslim', t } })),
    birakilan: v.gonderdiklerim.filter((t) => t.kaynak.istasyonId === v.istasyonId && birakmaGeriAlinir(t, v.simdi))
      .map((t): Parca => ({ anahtar: `b${String(t.id)}`, miktar: t.miktar, durum: 'Bırakıldı', ton: 'tamam', eylem: 'geri-al', kaynak: { tur: 'teslim', t } })),
  };
}

// Seçili işin bekleyen malzeme işleri, eylem başına bir satır; hangisinin görev olduğuna terminal karar verir. Aynı eylemin satırları tek kutuda
// sorulur. Önceki istasyondaki ve eksik malzeme yalnız eldeki kalan işe yetmiyorsa iştir.
export type MalzemeEylemi = 'al' | 'cek' | 'iste' | 'gonder';
export interface MalzemeIsi { eylem: MalzemeEylemi; parcalar: Parca[] }
// Yeri seçilecek (son adım) parça toplu gönderilmez; kendi satırından gider.
export const topluya = (p: Parca): boolean => p.eylem !== 'gonder' || (p.kaynak.tur === 'sepet' && p.kaynak.x.sonraki !== null);
export function malzemeIsleri(g: Pick<IsimGorunumu, 'girdiler' | 'girdisiz' | 'gonder'>): MalzemeIsi[] {
  const l = [...g.girdiler.flatMap((x) => x.parcalar.filter((p) => p.eylem !== 'cek' || cekilir(x.m))), ...g.girdisiz, ...g.gonder];
  return (['al', 'cek', 'iste', 'gonder'] as const).flatMap((eylem) => {
    const benim = l.filter((p) => p.eylem === eylem);
    const birlikte = benim.filter(topluya);
    const parcalar = birlikte.length > 0 ? birlikte : benim.slice(0, 1);
    return parcalar.length === 0 ? [] : [{ eylem, parcalar }];
  });
}

// Okutulan etiketin gösterdiği satırlar: malzeme (partisi yazıyorsa o parti) ya da teslimin kendisi.
export function okutulanParcalar(c: OkutCozCevabi, parcalar: readonly Parca[]): Parca[] {
  if (c.tur === 'teslim') return parcalar.filter((p) => p.kaynak.tur === 'teslim' && p.kaynak.t.id === c.teslim.id);
  if (c.tur !== 'malzeme') return [];
  return parcalar.filter(({ kaynak: k }) => {
    // Artan parça bu işin değildir: okutmak onu işe almaz, Planlama verir.
    if (k.tur === 'artan') return false;
    if (k.tur === 'girdi' || k.tur === 'kabul') return k.m.malzemeId === c.malzeme.id;
    const x = k.tur === 'teslim' ? k.t : k.x;
    return x.malzemeId === c.malzeme.id && (c.parti === null || x.partiId === c.parti.id);
  });
}

// "Hatalı, kalite bekliyor" bölümünün satırları (5427). Aynı işin, operasyonun ve hâlin hatalıları tek satırdadır; yoldaki her teslim kendi
// satırında geri çekilir. Kararı verilen satır listeden düşer.
export interface HataliSatiri { anahtar: string; hatalilar: BekleyenHatali[]; adet: number; durum: string; ton: RozetTonu; kaliteye: boolean }
function hataliHali(h: BekleyenHatali): Pick<HataliSatiri, 'durum' | 'ton' | 'kaliteye'> {
  const kaliteye = kaliteyeVerilmedi(h.yer);
  if (h.karar === 'red') return { durum: kaliteye ? 'Red, kaliteye teslim edilmedi' : h.yer?.durum === 'yolda' ? 'Red, kaliteye yolda' : 'Red', ton: 'hata', kaliteye };
  if (kaliteye) return { durum: 'Kaliteye teslim edilmedi', ton: 'hata', kaliteye };
  if (h.yer?.durum === 'yolda') return { durum: 'Kaliteye yolda', ton: 'bilgi', kaliteye };
  return { durum: h.yer?.durum === 'karantinada' ? 'Karantinada' : 'Kalitede', ton: 'bilgi', kaliteye };
}
export function hataliSatirlari(l: readonly BekleyenHatali[]): HataliSatiri[] {
  const m = new Map<string, HataliSatiri>();
  for (const h of l) {
    const hal = hataliHali(h);
    const anahtar = [h.uretimEmri.id, h.opNo, hal.durum, h.yer?.durum === 'yolda' ? h.id : h.yer?.ad ?? ''].join('|');
    const s = m.get(anahtar);
    if (s === undefined) m.set(anahtar, { ...hal, anahtar, hatalilar: [h], adet: h.adet });
    else { s.hatalilar.push(h); s.adet += h.adet; }
  }
  const sira = (s: HataliSatiri): number => (s.kaliteye ? 0 : s.hatalilar[0]!.yer?.durum === 'yolda' ? 1 : 2);
  return [...m.values()].sort((a, b) => sira(a) - sira(b));
}
export const teslimBekleyen = (l: readonly HataliSatiri[]): number => l.filter((s) => s.kaliteye).length;
// Etiketteki numaranın ayırt eden sonu ("H05"); lotun tek hatalısında (-H) numaranın tamamı.
export const hataliNo = (lotNo: string): string => /-(H\d+)$/u.exec(lotNo)?.[1] ?? lotNo;
// Aynı lotun birden çok hatalısında ortak baş bir kez yazar; aradaki numaralar satırın başlığındadır. Başlıkla aynıysa yazılmaz.
export function etiketMetni(lotNolar: readonly string[]): string | null {
  const m = new Map<string, string[]>();
  for (const l of lotNolar) { const no = hataliNo(l), bas = l.slice(0, l.length - no.length); m.set(bas, [...(m.get(bas) ?? []), no]); }
  if (m.size === 1 && m.has('')) return null;
  return [...m].map(([bas, l]) => (l.length < 3 ? `${bas}${l.join(', ')}` : `${bas}${l[0]!} … ${l.at(-1)!}`)).join(', ');
}
