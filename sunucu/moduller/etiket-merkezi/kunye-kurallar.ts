import type { HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { okunurKod } from '#paylasilan/kod-sozlugu.ts';
import { tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import {
  altAlta, anYazisi, birlestir, gkkSonucu, gunAyYil, miktarYazisi, SATIR_BASI, type AlanDegerleri, type MalzemeEtiketiGirdisi, type MalzemeGirisOzeti,
} from './kurallar.ts';

// 5702: ortak künyenin (kunye-cizimi.ts) göz değerleri. Kutu boş kalmaz: bilinmeyen değerin nedeni yazar. Yanlış numara boş numaradan kötüdür:
// emin olunmayan hâlde tek numara çıkmaz. Kodun (qr) içeriği burada değişmez.

type Ikili = readonly [ust: string | null, alt: string | null];
interface KunyeGozleri {
  parca: Ikili; emir: string; proje: string; cikis: Ikili; sonuc: Ikili; adet: string | null; statu: Ikili; gkk: Ikili; kim: Ikili; kaynak: Ikili; son: Ikili;
  sonAdi?: string; simge: string | null;
  // Küçük etikette başka yazılan gözler; verilmezse büyüğündeki iki satır alt alta gelir.
  emirKucuk?: string; kaynakKucuk?: string | null; sonKucuk?: string | null;
}

// Alt satırı olan ikilide üst büyük basılır, olmayanda değer göze yayılır (çizimdeki bol).
const bol = (alan: string, [ust, alt]: Ikili): AlanDegerleri =>
  alt === null ? { [`${alan}Tek`]: ust, [`${alan}Ust`]: null, [`${alan}Alt`]: null } : { [`${alan}Tek`]: null, [`${alan}Ust`]: ust, [`${alan}Alt`]: alt };
// Uzun parça adı iki satıra yayılır, altındaki satır yazının arkasından gelir.
const UZUN_PARCA = 34;
const UZUN_PARCA_KUCUK = 28;
// Bu boydan uzun iş yazısı (iki iş, uzun numara ve kalanı) iki küçük satıra bölünür; tek numara boşluksuzdur, kendi küçülür.
const UZUN_EMIR = 26;
// Küçük etikette boşluksuz uzun numara okunmayacak kadar küçülmesin diye tiresinden iki satıra bölünür.
const SATIRA_SIGAN = 17;
const kir = (v: string, sigan = SATIRA_SIGAN): string => {
  const i = v.length <= sigan || v.includes(' ') ? -1 : v.lastIndexOf('-', sigan - 1);
  return i < 1 ? v : `${v.slice(0, i + 1)}${SATIR_BASI}${v.slice(i + 1)}`;
};
// Büyük etiketlerin ortak ilk üç satırı.
function kimlikAlanlari(k: Pick<KunyeGozleri, 'parca' | 'emir' | 'proje'>): AlanDegerleri {
  const uzun = (k.parca[0]?.length ?? 0) > UZUN_PARCA;
  const emirUzun = k.emir.includes(SATIR_BASI) && k.emir.length > UZUN_EMIR;
  return {
    kParca: uzun ? null : k.parca[0], kParcaAlt: uzun ? null : k.parca[1], kParcaUzun: uzun ? altAlta(k.parca) : null,
    kEmir: emirUzun ? null : k.emir.replace(SATIR_BASI, ' '), kEmirUzun: emirUzun ? k.emir : null, kProje: k.proje,
  };
}
function kunyeAlanlari(k: KunyeGozleri): AlanDegerleri {
  const uzunK = (k.parca[0]?.length ?? 0) > UZUN_PARCA_KUCUK;
  return {
    ...kimlikAlanlari(k),
    kParcaK: uzunK ? null : k.parca[0], kParcaAltK: uzunK ? null : k.parca[1], kParcaUzunK: uzunK ? altAlta(k.parca) : null,
    kEmirK: kir(k.emirKucuk ?? k.emir), ...bol('kCikis', k.cikis), ...bol('kSonuc', k.sonuc), kSimge: beyazKaro(k.simge), kAdet: k.adet,
    kStatu: k.statu[0], kStatuAlt: k.statu[1], kStatuK: altAlta(k.statu), kGkk: k.gkk[0], kGkkAlt: k.gkk[1], kGkkK: altAlta(k.gkk),
    kKim: k.kim[0], kKimAlt: k.kim[1], kKimK: altAlta(k.kim), kKaynak: k.kaynak[0], kKaynakAlt: k.kaynak[1], kKaynakK: k.kaynakKucuk ?? altAlta(k.kaynak),
    kSon: k.son[0], kSonAlt: k.son[1], kSonK: k.sonKucuk ?? altAlta(k.son), kSonAdi: k.sonAdi ?? null,
  };
}
// Piktogram siyah alanın üstünde beyaz karoda durur.
const beyazKaro = (simge: string | null): string | null => (simge === null ? null : `beyaz:${simge.slice(simge.indexOf(':') + 1)}`);
const ikiyeBol = (v: string | null): Ikili => {
  const [ust = '', ...kalan] = (v ?? '').split(' · ');
  return [ust || null, kalan.length === 0 ? null : kalan.join(' · ')];
};

export const ISE_BAGLI_DEGIL = 'İşe bağlı değil';
export const PROJESIZ = 'Projesiz';
export const BELLI_DEGIL = 'Belli değil';
export interface EtiketIsi { emirNo: string; proje: string | null }
// Bir göze sığmayan numaralarda sayı tamdır: ilki ve kalanın sayısı yazar.
const numaralar = (l: readonly string[], birim: string): string => (l.length <= 2 ? l.join(SATIR_BASI) : `${l[0]!}${SATIR_BASI}ve ${l.length - 1} ${birim} daha`);
// kalaniIssiz: malzemenin bir kısmının işi yazılı değil. isiBilinmiyor: işlenmiş, işi yazılı olmayan parça.
interface IsHali { kalaniIssiz?: boolean; isiBilinmiyor?: boolean }
const isYazilari = (isler: readonly EtiketIsi[], hal: IsHali = {}): { emir: string; emirKucuk: string; proje: string } => {
  if (isler.length === 0 && hal.isiBilinmiyor === true) return { emir: 'İşi bilinmiyor', emirKucuk: 'İşi bilinmiyor', proje: BELLI_DEGIL };
  const projeler = [...new Set(isler.map((x) => x.proje ?? PROJESIZ))];
  if (isler.length > 0 && hal.kalaniIssiz === true) {
    const emir = `${isler[0]!.emirNo}${isler.length > 1 ? ` ve ${isler.length - 1} iş daha` : ''},${SATIR_BASI}kalanı işsiz`;
    return { emir, emirKucuk: isler[0]!.emirNo.length > SATIRA_SIGAN ? `${isler.length} iş, kalanı işsiz` : emir, proje: projeler.length === 1 ? projeler[0]! : `${projeler.length} proje` };
  }
  const emir = isler.length === 0 ? ISE_BAGLI_DEGIL : isler.length <= 2 ? isler.map((x) => x.emirNo).join(`,${SATIR_BASI}`) : `${isler[0]!.emirNo}${SATIR_BASI}ve ${isler.length - 1} iş daha`;
  return {
    emir, emirKucuk: isler.length > 1 && isler.some((x) => x.emirNo.length > SATIRA_SIGAN) ? `${isler.length} iş, no ekranda` : emir,
    proje: projeler.length === 0 ? PROJESIZ : projeler.length === 1 ? projeler[0]! : `${projeler.length} proje`,
  };
};
// Projenin adını yalnız projeleri görebilen kişinin bastığı etiket taşır; kodu hepsinde yazar.
export const projeYazisi = (p: { kod: string; ad: string }, adiGorur: boolean): string => (adiGorur ? birlestir([p.kod, p.ad])! : p.kod);

// ---- Ham maddenin lotu ve GKK'sı ---------------------------------------------------------------------------------------------------
export const GKK_YOK = 'GKK yok';
// Numara, "Bekliyor" ve "Gerekmez" ayrı hâllerdir; mal kabulü olmayan lotta (açılış, devir) GKK yoktur.
type GkkGirdisi = { gkk: MalzemeGirisOzeti | null; gkkyeGirdi: boolean | null };
const gkkHali = (x: GkkGirdisi): string => (x.gkk !== null ? x.gkk.gkkNo ?? 'Numarasız GKK' : x.gkkyeGirdi === null ? GKK_YOK : x.gkkyeGirdi ? 'Bekliyor' : 'Gerekmez');
const gkkAlti = (g: MalzemeGirisOzeti | null, birim: string | null): string | null =>
  g === null ? null : birlestir([g.gkkZaman && gunAyYil(tesisGunu(new Date(g.gkkZaman))), gkkSonucu(g, birim), g.ncrNo]);
export interface KaynakLotu extends GkkGirdisi, Pick<MalzemeEtiketiGirdisi, 'sertifikaNo' | 'dokumNo' | 'tedarikciPartiNo'> { lotNo: string; ad: string | null; birim: string | null }
export interface KaynakGirdisi { lotlar: readonly KaynakLotu[]; lotsuz: boolean; altParcali: boolean; isiBilinmiyor: boolean }
export const LOT_BILINMIYOR = 'Lot bilinmiyor';
const LOTSUZ = 'Bir kısmının lotu yok';
const ISI_BILINMIYOR = 'Lotun işi bilinmiyor';
export function kaynakGozleri({ lotlar, lotsuz, altParcali, isiBilinmiyor }: KaynakGirdisi): { kaynak: Ikili; gkk: Ikili } {
  if (altParcali) return { kaynak: ['Alt parçalardan', 'Lotu alt parçaların etiketinde'], gkk: ['Alt parçalarda', 'Alt parçaların etiketinde'] };
  const ilk = lotlar[0];
  if (ilk === undefined) return { kaynak: [LOT_BILINMIYOR, lotsuz ? 'Malzemenin lotu yazılmamış' : 'İşe malzeme verilmemiş'], gkk: ['Bulunamadı', 'Ham madde lotu bilinmiyor'] };
  if (lotlar.length === 1) {
    const kesinDegil = lotsuz ? LOTSUZ : isiBilinmiyor ? ISI_BILINMIYOR : null;
    return { kaynak: [ilk.lotNo, kesinDegil ?? ilk.ad], gkk: [gkkHali(ilk), kesinDegil ?? gkkAlti(ilk.gkk, ilk.birim)] };
  }
  const kaynak: Ikili = [`${lotlar.length} lot${lotsuz ? ', kalanı lotsuz' : ''}`, numaralar(lotlar.map((l) => l.lotNo), 'lot')];
  const nolar = lotlar.filter((l) => l.gkk !== null).map(gkkHali);
  const numarasiz = new Map<string, number>();
  for (const l of lotlar) if (l.gkk === null) numarasiz.set(gkkHali(l), (numarasiz.get(gkkHali(l)) ?? 0) + 1);
  // Numaranın yanına tek hâl sığar.
  const haller = nolar.length > 0 && numarasiz.size > 1 ? `${lotlar.length - nolar.length} lot numarasız` : [...numarasiz].map(([hal, n]) => `${n} lot: ${hal}`).join(', ');
  if (nolar.length === 0) return { kaynak, gkk: numarasiz.size === 1 ? [[...numarasiz.keys()][0]!, null] : ['Numara yok', haller] };
  return { kaynak, gkk: [`${nolar.length} GKK`, haller === '' ? numaralar(nolar, 'GKK') : `${nolar[0]!}${nolar.length > 1 ? ` ve ${nolar.length - 1} daha` : ''}${SATIR_BASI}${haller}`] };
}

// ---- Üretim malzemesi: teslim, malzeme kartı, üretim etiketi ------------------------------------------------------------------------
export interface UretimKunyesiEki { is: EtiketIsi | null; kaynak: KaynakGirdisi; son: { ad: string; deger: string } }
// d: teslimDegerleri'nin alanları.
export function uretimKunyesi(d: AlanDegerleri, ek: UretimKunyesiEki): AlanDegerleri {
  return kunyeAlanlari({
    parca: [d['parca'] ?? null, null], ...isYazilari(ek.is === null ? [] : [ek.is], ek.kaynak), cikis: ucu(d['cikanOp'], d['cikanYer']), sonuc: ucu(d['sonrakiOp'], d['sonrakiYer']),
    adet: d['adet'] ?? null, statu: [d['statu'] ?? null, null], ...kaynakGozleri(ek.kaynak), kim: [d['gonderenKisi'] ?? null, d['gonderenZaman'] ?? null],
    son: [ek.son.deger, null], sonAdi: ek.son.ad, simge: null,
  });
}
const ucu = (op: string | null | undefined, yer: string | null | undefined): Ikili => (op == null ? [yer ?? null, null] : [op, yer ?? null]);

// ---- Malzeme: lot, mal kabul, kalite durumu, açılış sayımı ---------------------------------------------------------------------------
// isler: lotun kendi bağı (işe verilmiş ya da o iş için alınmış); ayırma bağ değildir, yalnız kendi gözünde yazar.
// uretimden: üretimde doğan lotun ham maddesi; urun: lot o işin ürünüdür, değilse ham maddenin kendisidir (üretim lotu).
export interface LotunKaynagi { kaynak: KaynakGirdisi; urun: boolean; tedarikci: string | null }
export interface MalzemeKunyesiEki extends IsHali {
  uretimden?: LotunKaynagi | null; isler: readonly EtiketIsi[]; ayrilanlar: readonly { emirNo: string; miktar: string }[]; asilLot: string | null;
}
// Uzun firma unvanı sözcük arasından kısalır: ayırt eden baş tarafı kalır, altındaki belge numaralarına yer kalır.
function kisalt(v: string, sinir: number): string {
  const i = v.length <= sinir ? -1 : v.lastIndexOf(' ', sinir);
  return i < 1 ? v : v.slice(0, i);
}
// Ayrılan işlerin satırı: tek uzun numara tiresinden bölünür, saat ikinci satırın sonuna gelir.
const AYRILAN_SATIRI = 24;
const FIRMA_SATIRI = 17, FIRMA_ALTI = 26, FIRMA_KUCUK = 30;
type MalzemeBilgisi = Pick<MalzemeEtiketiGirdisi, 'malzemeKod' | 'malzemeAd' | 'birim' | 'giris' | 'belgeNo' | 'siparisNo' | 'tedarikci' | 'musteriMali' | 'sertifikaNo' | 'dokumNo' | 'tedarikciPartiNo' | 'gkk' | 'gkkyeGirdi'>;
// d: malzemeEtiketiDegerleri'nin ya da acilisSatiriDegerleri'nin alanları.
export function malzemeKunyesi(d: AlanDegerleri, lotunKendi: MalzemeBilgisi, ek: MalzemeKunyesiEki, basim: Date): AlanDegerleri {
  const u = ek.uretimden ?? null, tek = u !== null && kesinMi(u.kaynak) ? u.kaynak.lotlar[0]! : null;
  // Üretim lotu tek alış lotundansa onun belgeleri yazar.
  const alis = u === null || u.urun || tek === null ? null : { ...tek, tedarikci: u.tedarikci };
  const e = alis === null ? lotunKendi : { ...lotunKendi, sertifikaNo: alis.sertifikaNo, dokumNo: alis.dokumNo, tedarikciPartiNo: alis.tedarikciPartiNo, tedarikci: alis.tedarikci, gkk: alis.gkk, gkkyeGirdi: alis.gkkyeGirdi };
  const asilNo = ek.asilLot ?? alis?.lotNo ?? null;
  const asil = asilNo === null ? null : `Asıl lot ${asilNo}`;
  const kimden = e.musteriMali ?? e.tedarikci ?? (ek.asilLot === null ? 'Kayıtta yok' : 'Müşteri iadesi');
  const firma = kisalt(kimden, FIRMA_SATIRI);
  const firmaAlti = firma === kimden ? null : kisalt(kimden.slice(firma.length + 1), FIRMA_ALTI);
  const kucukBelge = kimden.length <= SATIRA_SIGAN ? [e.sertifikaNo, e.dokumNo, e.tedarikciPartiNo] : [e.sertifikaNo ?? e.dokumNo ?? e.tedarikciPartiNo];
  const parti = e.tedarikciPartiNo && `Parti ${e.tedarikciPartiNo}`;
  const [gun = '', saat = ''] = tesisSaati(basim).split(' ');
  const an = `${gunAyYil(gun)} ${saat}`;
  const toplam = ek.ayrilanlar.reduce((t, a) => t + Number(a.miktar), 0);
  const ayrilan = ek.ayrilanlar.length === 0 ? 'Ayrılan yok' : [miktarYazisi(toplam.toFixed(3)), e.birim].filter(Boolean).join(' ');
  const nolar = ek.ayrilanlar.map((a) => a.emirNo);
  const yanyana = nolar.length === 0 ? null : nolar.length <= 2 ? nolar.join(', ') : `${nolar[0]!} ve ${nolar.length - 1} iş daha`;
  const isler = nolar.length > 1 && yanyana!.length > AYRILAN_SATIRI ? `${nolar.length} iş, no ekranda` : yanyana;
  const kisaAn = `${gunAyYil(gun).slice(0, 5)} ${saat}`;
  const altta = isler === null ? null : kir(isler, AYRILAN_SATIRI);
  return kunyeAlanlari({
    parca: [birlestir([e.malzemeKod, e.malzemeAd]), d['olcuKalite'] ?? null], ...isYazilari(ek.isler, ek), cikis: lotunKendi.gkk === null ? ikiyeBol(d['yapildigi'] ?? null) : ['GKK', null], sonuc: ikiyeBol(d['sonraki'] ?? null),
    adet: d['adet'] ?? null, statu: [d['statu'] ?? null, d['durumAlt'] ?? null], gkk: [gkkHali(e), gkkAlti(e.gkk, e.birim)],
    kim: [gunAyYil(tesisGunu(new Date(e.giris))), altAlta([e.belgeNo, e.siparisNo ? `Sip. ${e.siparisNo}` : null])],
    kaynak: [firma, altAlta([firmaAlti, asil, asil !== null && firmaAlti !== null ? null : birlestir([e.sertifikaNo, e.dokumNo && `Döküm ${e.dokumNo}`]), asil === null && firmaAlti === null ? parti : null])],
    kaynakKucuk: altAlta([kisalt(kimden, FIRMA_KUCUK), asil ?? birlestir(kucukBelge)]), ...(u === null || alis !== null ? {} : uretimdenGozleri(u, tek)),
    son: [ayrilan, altta?.includes(SATIR_BASI) ? `${altta} · ${kisaAn}` : altAlta([isler, an])], sonKucuk: ayrilanKucuk(ayrilan, isler, kisaAn, an), simge: d['bantSimge'] ?? null,
  });
}
const kesinMi = (k: KaynakGirdisi): boolean => k.lotlar.length === 1 && !k.lotsuz && !k.altParcali && !k.isiBilinmiyor;
// Üretilen parçanın kendi alışı ve GKK'sı yoktur, ham maddesininki yazar; tek alış lotuna inmeyen üretim lotunda lotların hepsi.
function uretimdenGozleri(u: LotunKaynagi, tek: KaynakLotu | null): { kaynak: Ikili; gkk: Ikili; kaynakKucuk: string | null } {
  const g = kaynakGozleri(u.kaynak);
  if (!u.urun) return { ...g, kaynakKucuk: altAlta(g.kaynak) };
  const { lotlar, lotsuz, altParcali } = u.kaynak;
  const lotu = altParcali ? 'Alt parçalardan' : lotlar.length === 0 ? 'Ham madde lotu bilinmiyor' : `Ham madde ${lotlar[0]!.lotNo}`;
  const kalani = lotlar.length > 1 ? `ve ${lotlar.length - 1} lot daha${lotsuz ? ', kalanı lotsuz' : ''}` : tek === null && !altParcali ? g.kaynak[1] : null;
  return { kaynak: ['Üretimden', altAlta([lotu, kalani])], gkk: tek === null ? g.gkk : [g.gkk[0], 'Ham maddesinin GKK\'sı'], kaynakKucuk: altAlta(['Üretimden', lotlar.length > 1 ? `Ham madde ${lotlar.length} lot` : lotu]) };
}
// Uzun numara iki satır tutarsa miktar ile saat aynı satıra girer.
function ayrilanKucuk(miktar: string, isler: string | null, kisaAn: string, an: string): string {
  const no = isler === null ? null : kir(isler);
  return no?.includes(SATIR_BASI) ? altAlta([`${miktar} · ${kisaAn}`, no])! : altAlta([miktar, isler, an])!;
}

// ---- Hatalı parça ------------------------------------------------------------------------------------------------------------------
export interface HataliKunyesiEki { is: EtiketIsi; kaynak: KaynakGirdisi }
const HATALI_STATUSU: Partial<Record<NonNullable<HataliKaydiOzeti['karar']>, string>> = { kabul: 'KABUL', sartli_kabul: 'ŞARTLI KABUL', red: 'RED' };
// d: hataliParcaDegerleri'nin alanları.
export function hataliKunyesi(d: AlanDegerleri, h: HataliKaydiOzeti, ek: HataliKunyesiEki): AlanDegerleri {
  return kunyeAlanlari({
    parca: [d['parca'] ?? null, null], ...isYazilari([ek.is]), cikis: [`OP ${h.isEmri.opNo}`, h.isEmri.ad], sonuc: [d['durum'] ?? null, h.kararNotu || null],
    adet: `${h.adet} adet`, statu: [(h.karar === null ? undefined : HATALI_STATUSU[h.karar]) ?? 'HATALI', h.hurdaNedeni.ad], ...kaynakGozleri(ek.kaynak),
    kim: [h.kisi.ad ?? 'Kayıtta yok', anYazisi(h.zaman)],
    son: h.karar === null ? ['Karar bekliyor', null] : [h.kararKisi?.ad ?? 'Kayıtta yok', altAlta([h.kararZamani && anYazisi(h.kararZamani), h.ncrKimlik])], simge: d['kararSimge'] ?? null,
  });
}

// ---- Yer, teslim yeri, raf, malzeme kodu ----------------------------------------------------------------------------------------------
// d: rafDegerleri, istasyonDegerleri ya da malzemeDegerleri'nin alanları.
export const rafKunyesi = (d: AlanDegerleri): AlanDegerleri => ({
  ySalon: d['salon'] ?? 'Kayıtta yok', yDepo: d['depo'] ?? 'Kayıtta yok', yAd: d['ad'] ?? 'Koduyla aynı', yBolmeKat: d['bolmeKatKisa'] ?? 'Gözü tanımlı değil',
});
export const adliKunye = (d: AlanDegerleri): AlanDegerleri => ({ yAd: d['ad'] ?? 'Adı yazılmamış' });

// ---- Sevk kolisi ----------------------------------------------------------------------------------------------------------------------
// Koli ürünün etiketidir: ham maddenin GKK'sı ve malzeme ayırması yazılmaz.
// Bundan uzun belge numarası başlığa yalnız sığar; boşluksuz numara kesilmez, küçülür.
const BELGE_NO_SATIRI = 14;
export interface KoliKunyesiEki { is: EtiketIsi | null; belgeNo: string | null; tarih: string | null }
// d: sevkKoliDegerleri'nin alanları. İşi olmayan kalemin kodu yoktur; kodun yerinde nedeni yazar.
export function koliKunyesi(d: AlanDegerleri, ek: KoliKunyesiEki): AlanDegerleri {
  return {
    ...kimlikAlanlari({ parca: [d['parca'] ?? 'Kayıtta yok', d['revizyon'] == null ? null : `Rev ${d['revizyon']}`], ...isYazilari(ek.is === null ? [] : [ek.is]) }),
    kBelge: ek.belgeNo === null ? 'Belge yok' : ek.belgeNo.length > BELGE_NO_SATIRI ? ek.belgeNo : `Belge ${ek.belgeNo}`, kMusteri: d['musteri'] ?? 'Kayıtta yok', kKoliAdetAdi: d['adetBaslik'] ?? null, kKoliAdet: d['adetSayi'] == null ? 'Yazılmamış' : `${d['adetSayi']} adet`,
    kMusteriSiparisNo: d['musteriSiparisNo'] ?? 'Kayıtta yok', kSevkTarihi: ek.tarih === null ? 'Belli değil' : gunAyYil(ek.tarih), kLot: d['lot'] ?? 'Lot bilinmiyor',
    kKodYok: d['qr'] == null ? 'Karekod yok: kalemin işi yok' : null, kSimge: 'beyaz:koli',
  };
}

// ---- Refakat kartı --------------------------------------------------------------------------------------------------------------------
// İşlem satırına sığmayan yer adı ortasından kısalır: tezgâhı ayırt eden numara sondadır. Fason sözü önce düşer, satırın kamyonu onu söyler.
const YER_SATIRI = 22;
export function yerKisalt(yer: string): string {
  const v = yer.length > YER_SATIRI ? yer.replace(/ · fason$/, '') : yer;
  const son = v.slice(v.lastIndexOf(' ') + 1);
  if (v.length <= YER_SATIRI || son.length === v.length) return v;
  return `${kisalt(v.slice(0, v.length - son.length - 1), Math.max(YER_SATIRI - son.length - 4, 1))}... ${son}`;
}
export interface RefakatKunyesiEki { is: EtiketIsi | null; urunKod: string; kod: string; emirAdedi: number; rotaRevizyonu: string | null; kaynak: KaynakGirdisi }
// d: refakatPartisiDegerleri'nin alanları. Kartın lotu bellidir: altında malzemesi, dökümü ve sertifikası yazar; değilse nedeni.
export function refakatKunyesi(d: AlanDegerleri, ek: RefakatKunyesiEki): AlanDegerleri {
  const { kaynak: [lot, lotAlti], gkk } = kaynakGozleri(ek.kaynak);
  const belge = d['lotEk']?.replace('Sertifika ', 'Sert. ').replace('Tedarikçi partisi ', 'Parti ') ?? null;
  return {
    ...kimlikAlanlari({ parca: [birlestir([ek.urunKod, d['urunAd'] ?? null]), d['revizyon'] ?? null], ...isYazilari(ek.is === null ? [] : [ek.is]) }),
    kAdet: d['adet'] == null ? 'Yazılmamış' : `${d['adet']} adet`, kAdetAlt: `Emir adedi ${ek.emirAdedi}`,
    kKaynak: d['lotNo'] ?? lot, kKaynakAlt: d['lotNo'] == null ? lotAlti : altAlta([d['lotMalzeme'] ?? null, belge]),
    ...Object.fromEntries(Object.entries(d).flatMap(([ad, v]) => (/^adim\d+Yer$/.test(ad) && v != null ? [[ad, yerKisalt(v)]] : []))),
    kTermin: d['termin'] ?? 'Yok', kRota: ek.rotaRevizyonu === null ? 'Kayıtta yok' : `Rev ${ek.rotaRevizyonu}`, kGkk: gkk[0], kKartKodu: okunurKod(ek.kod),
  };
}
