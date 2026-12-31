import type { KaliteDurumu, KartKalani, KonumTuru, OkutCozCevabi, OkutYeri, SepetEkleGovdesi, SepetSatiri, TasimaGovdesi, TeslimGonderGovdesi, TeslimYeri } from '#paylasilan/sozlesme/stok.ts';
import { miktarMetni } from './gorunum.ts';
import { kaliteGovdesi, teslimeUygun } from './sepet-kalitesi.ts';

// QR Okut paneli (karar 91 a, 93): önce ne (malzeme, lot ya da alınacak yer), sonra nereye (istasyon, konum ya da harita kutusu).
// Saf: okuma cevabını adıma çevirir; gönderimi panel yapar.
export interface OkutKaynagi {
  malzemeId: number;
  malzemeAd: string;
  birim: string | null;
  yer: OkutYeri;
  partiId: number | null;
  partiEtiketi: string | null;
  statuId: number | null;
  // Aynı lotun iki kalitesi iki ayrı kaynaktır; karar bekleyen ve red görünür ama alınmaz.
  kaliteDurumu?: KaliteDurumu | undefined;
  // Alınabilecek serbest miktar (yoldaki düşülmüş); numarasız refakat kartında depodan kartın kalanı kadar (4703).
  miktar: string;
  // Çubuktan kesilmiş bir parçanın kaç birim olduğu; ekran parçayla yazar ve okur, sunucuya stok miktarı gider.
  birAdet?: number | undefined;
  // Refakat kartı okutulduysa (kart #123): teslim kartla, emre gider.
  refakatPartisiId?: number;
}
// Nereye adımında okutulan kişi kodu (372 a): teslim kişinin bulunduğu istasyona, yalnız o kişiye gider; sunucu kodu yeniden doğrular.
export interface KisiHedefi { alici: { kod: string; ad: string | null }; istasyon: { id: number; kod: string; ad: string } }
export type OkutHedefi = OkutYeri | KisiHedefi;
// Kişi kodu okutulmuş teslim gönderilince kapanır (537 a); alıcı taraf vardiya sonuna kadar itiraz eder.
export const ELDEN_NOTU = (ad: string | null): string => `Alıcı: ${ad ?? 'okutulan kişi'}. Teslim edince hemen kapanır; alıcı vardiya sonuna kadar itiraz edebilir.`;
export const kisiHedefiMi = (h: OkutHedefi): h is KisiHedefi => 'alici' in h;
export const hedefAdi = (h: OkutHedefi): string => (kisiHedefiMi(h) ? h.alici.ad ?? h.istasyon.ad : h.ad ?? h.kod);
export type OkutDurumu =
  | { adim: 'ne'; ileti: string | null }
  | { adim: 'kaynak-sec'; secenekler: OkutKaynagi[]; ileti: string | null }
  | { adim: 'nereye'; kaynak: OkutKaynagi; ileti: string | null }
  | { adim: 'onay'; kaynak: OkutKaynagi; hedef: OkutHedefi };

export const OKUT_BASI: OkutDurumu = { adim: 'ne', ileti: null };

// Kişiye teslim (299 b) kişinin bulunduğu istasyona ve o kişiye yazılır. Kişi kaynak olmaz; ilk okutmada panel Teslim et'i açar (panelOkutuldu).
const KISI_ILETISI = 'Kişinin kodu kaynak olmaz; önce malzemeyi okut, kişiyi nereye adımında okut.';
// 614 3a: emir kimliğini (UE:) taşıyan etiket teslimde geçmez; malzeme depodan verilen refakat kartıyla gider. Aynı QR'ı emrin kartı,
// sevk kolisi, hatalı parça etiketi ve fason belgesi taşır; ileti hangisi olduğunu bilmediği için hepsini sayar.
export const EMIR_ETIKETI_ILETISI = (emirId: number): string =>
  `Üretim emri etiketi (Emir #${emirId}: emir kartı, koli, hatalı parça ya da fason). Okut'ta taşınmaz; lot etiketini ya da depodan verilen malzeme kartını okut.`;
// Raf stok yeri değildir: göz seçilir (panel rafın gözlerini düğme olarak gösterir) ya da gözün etiketi okutulur.
export const RAF_ILETISI = (kod: string): string => `Raf ${kod}: gözü seç ya da gözün etiketini okut.`;
const yerAdi = (y: OkutYeri): string => (y.ad ? `${y.ad} (${y.kod})` : y.kod);

// 4404 D4 (A2, R1): malzeme etiketi okutulunca okuyucunun iletisi. Teslim almak okutma sonucundaki düğmeyledir; kapanmış etiket eskidir,
// onunla teslim alınmaz ve parçanın şimdiki yeri söylenir (aynı emrin malzemesiyle açılan son teslimden).
type TeslimOkutmasi = Extract<OkutCozCevabi, { tur: 'teslim' }>;
const ucAdi = (u: TeslimOkutmasi['teslim']['hedef']): string => u.ad ?? u.kod;
function parcaYeri(t: TeslimOkutmasi['teslim']): string {
  if (t.durum === 'yolda') return `yolda, hedef ${ucAdi(t.hedef)}`;
  return ucAdi(t.durum === 'teslim' ? t.hedef : t.kaynak);
}
export function teslimOkutIletisi(c: TeslimOkutmasi): string {
  const t = c.teslim;
  switch (c.eylem) {
    case 'teslim-al': return `${t.no}: etiketli, sizi bekliyor; teslim alın.`;
    case 'isi-ac': return `${t.no}: teslim alındı, iş bu istasyonda; işi açın (başlatma terminalde).`;
    case 'ise-git': return `${t.no}: iş bu istasyonda sürüyor; işe gidin.`;
    case 'gonderdin': return `${t.no}: bu teslimi siz gönderdiniz; ${ucAdi(t.hedef)} alınca kapanır.`;
    case 'yolda': return `${t.no}: yolda, hedef ${ucAdi(t.hedef)}; orada teslim alınır.`;
    case 'bekliyor': return `${t.no}: parça bırakıldığı yerde bekliyor (${ucAdi(t.hedef)}); sıradaki adım ${c.siradaki ? `OP ${String(c.siradaki.opNo)} ${c.siradaki.ad}` : 'bilinmiyor'}. Burada iş açılmaz.`;
    case 'kapandi': return c.guncel
      ? `Bu etiket eski (${t.no} kapandı). Parça şimdi: ${parcaYeri(c.guncel)}; güncel etiket ${c.guncel.no}.`
      : `Bu etiket eski (${t.no} kapandı). Parça şimdi: ${parcaYeri(t)}.`;
  }
}

// 4703: numarasız kart depodaki lottan kalanı kadar alır. Kalan yoksa (malzemesi verilmiş) ihtiyacı kadar önerilir ve okutan seçer.
// Üretim yerindeki malzeme emre verilmiştir, sunucu orada kartın payını verir; tür eklenince burası derlenmez.
const DEPO_YERI: Record<KonumTuru, boolean> = { raf_gozu: true, kabul: true, uretim_cikisi: false, depo_zemini: true, fason: false, istasyon: false, ara_alan: false, hurda: true, yolda: false, oda: true, cam_oda: true, bolge: true, karantina: true, sevkiyat: true, palet: true, kisi: true, bileme_bekler: false, bilemede: false };
export const kartinKaynakMiktari = (tur: KonumTuru, statuId: number | null, serbest: string, k: KartKalani | undefined): string => {
  if (!k || statuId !== null || !DEPO_YERI[tur]) return serbest;
  const kartin = Number(k.kalan) > 0 ? k.kalan : k.ihtiyac;
  return Number(kartin) > 0 && Number(kartin) < Number(serbest) ? kartin : serbest;
};
// Kartın malzemesi verilmiş: depodaki serbest satır kartın payı değildir.
export const karttanFazla = (tur: KonumTuru, statuId: number | null, k: KartKalani | undefined): boolean => k !== undefined && statuId === null && DEPO_YERI[tur] && Number(k.kalan) <= 0;
const KART_VERILMIS_ILETISI = (k: KartKalani): string => `Kartın malzemesi verilmiş (ihtiyaç ${miktarMetni(k.ihtiyac)}). Yine de vermek için gözü seçin.`;

// Okutulan lotun sepetteki satırı (sunucudaki sepetSatiriSec ile aynı eşleme): kart kendi satırıyla, yoksa kartsız satırla; kartsız okutma
// kartsız satırla, yoksa tek satırla eşleşir.
type SepetLotu = Pick<SepetSatiri, 'id' | 'malzemeId' | 'partiId' | 'kaynakKonumId' | 'refakat' | 'miktar'>;
export function lotunSatiri<S extends SepetLotu>(satirlar: readonly S[], k: { malzemeId: number; partiId: number | null; konumId: number | null; refakatPartisiId?: number | undefined }): S | null {
  const ayniLot = satirlar.filter((s) => s.malzemeId === k.malzemeId && s.partiId === k.partiId && s.kaynakKonumId === k.konumId);
  const kartsiz = ayniLot.find((s) => s.refakat == null) ?? null;
  if (k.refakatPartisiId === undefined) return kartsiz ?? (ayniLot.length === 1 ? ayniLot[0]! : null);
  return ayniLot.find((s) => s.refakat?.id === k.refakatPartisiId) ?? kartsiz;
}
// Okutulan kalem zaten sepetteyse oradaki miktar, değilse null (3085: ikinci okutma eklemez). Lot etiketi iki kartın satırlarına düşüyorsa
// lotun bütünü sepettedir ya da kalanı kartsız satır olarak eklenir.
export function zatenSepetteki(satirlar: readonly SepetLotu[], k: OkutKaynagi): string | null {
  const satir = lotunSatiri(satirlar, { ...k, konumId: k.yer.konumId });
  if (satir) return satir.miktar;
  if (k.refakatPartisiId !== undefined) return null;
  const toplam = satirlar.filter((s) => s.malzemeId === k.malzemeId && s.partiId === k.partiId && s.kaynakKonumId === k.yer.konumId).reduce((t, s) => t + Math.round(Number(s.miktar) * 1000), 0);
  return toplam > 0 && toplam >= Math.round(Number(k.miktar) * 1000) ? String(toplam / 1000) : null;
}

// 4703: kartla depodan alınan miktar kartın kalanını aşınca uyarı; Teslim et geçer. Aynı kartın satırları birlikte sayılır.
export function kartFazlalari(satirlar: readonly (Pick<SepetSatiri, 'refakat' | 'kartKalani'> & { miktar: string })[]): Map<number, string> {
  const toplam = new Map<number, { kalan: number; giden: number }>();
  for (const s of satirlar) {
    const miktar = Math.round(Number(s.miktar) * 1000);
    if (!s.refakat || !s.kartKalani || !Number.isFinite(miktar)) continue;
    const t = toplam.get(s.refakat.id) ?? { kalan: Math.round(Number(s.kartKalani.kalan) * 1000), giden: 0 };
    toplam.set(s.refakat.id, { ...t, giden: t.giden + miktar });
  }
  return new Map([...toplam].filter(([, t]) => t.giden > t.kalan)
    .map(([id, t]) => [id, `Kartta kalan ${miktarMetni(String(t.kalan / 1000))}; ${miktarMetni(String((t.giden - t.kalan) / 1000))} fazla gidiyor.`]));
}

const ALINMAZ_ILETISI = (ne: string, l: readonly { kaliteDurumu?: KaliteDurumu | undefined }[]): string =>
  (l.every((x) => x.kaliteDurumu === 'red') ? `${ne}: parça kalitece reddedildi; alınamaz.` : `${ne}: parça kalite kararı bekliyor; karar verilince alınır.`);
const malzemeAdi = (c: Extract<OkutCozCevabi, { tur: 'malzeme' }>): string => c.malzeme.ad ?? c.malzeme.kod ?? `Malzeme #${c.malzeme.id}`;
export function malzemeKaynaklari(c: Extract<OkutCozCevabi, { tur: 'malzeme' }>): OkutKaynagi[] {
  const kart = c.refakat ? { refakatPartisiId: c.refakat.id } : {};
  return c.yerler.map(({ partiId, partiEtiketi, statuId, kaliteDurumu, miktar, birAdet, siradaki: _siradaki, ...yer }) => ({ malzemeId: c.malzeme.id, malzemeAd: malzemeAdi(c), birim: c.malzeme.birim, yer, partiId, partiEtiketi, statuId, kaliteDurumu, miktar: kartinKaynakMiktari(yer.tur, statuId, miktar, c.kartKalani), birAdet, ...kart }));
}
function kaynaklar(c: OkutCozCevabi): OkutKaynagi[] | string {
  if (c.tur === 'bilinmiyor') return `Kod tanınmadı: ${c.kod}`;
  if (c.tur === 'kisi') return KISI_ILETISI;
  if (c.tur === 'eski-kart') return EMIR_ETIKETI_ILETISI(c.uretimEmriId);
  if (c.tur === 'raf') return RAF_ILETISI(c.raf.kod);
  if (c.tur === 'teslim') return teslimOkutIletisi(c);
  if (c.tur === 'malzeme') {
    const ad = malzemeAdi(c);
    if (!c.yerler.some(teslimeUygun)) {
      if ((c.gelenler?.length ?? 0) > 0) return `${c.refakat?.etiket ?? ad}: sana gelen teslim var; aşağıdan teslim al.`;
      return c.yerler.length === 0 ? `${ad}: alabileceğin bir yerde serbest stok yok.` : ALINMAZ_ILETISI(ad, c.yerler);
    }
    return malzemeKaynaklari(c);
  }
  if (c.satirlar === null) return `${yerAdi(c.yer)} yerinden alamazsın; önce malzemeyi okut.`;
  if (c.satirlar.length === 0) return `${yerAdi(c.yer)} yerinde serbest stok yok.`;
  if (!c.satirlar.some(teslimeUygun)) return ALINMAZ_ILETISI(yerAdi(c.yer), c.satirlar);
  return c.satirlar.map((s) => ({
    malzemeId: s.malzemeId, malzemeAd: s.ad ?? s.kod ?? `Malzeme #${s.malzemeId}`, birim: null, yer: c.yer, partiId: s.partiId, partiEtiketi: s.partiEtiketi, statuId: s.statuId, kaliteDurumu: s.kaliteDurumu, miktar: s.miktar, birAdet: s.birAdet,
  }));
}

const ayniYer = (a: OkutYeri, b: OkutYeri): boolean => a.konumId === b.konumId || (a.istasyonId !== null && a.istasyonId === b.istasyonId);

export function okutuldu(d: OkutDurumu, c: OkutCozCevabi): OkutDurumu {
  if (d.adim === 'nereye' || d.adim === 'onay') {
    const kaynak = d.kaynak;
    if (c.tur === 'kisi') {
      if (kaynak.yer.istasyonId === c.istasyon.id) return { adim: 'nereye', kaynak, ileti: `Malzeme zaten ${c.istasyon.ad} istasyonunda; başka bir yer okut.` };
      return { adim: 'onay', kaynak, hedef: { alici: { kod: c.kod, ad: c.kisi.ad }, istasyon: c.istasyon } };
    }
    if (c.tur === 'raf') return { adim: 'nereye', kaynak, ileti: RAF_ILETISI(c.raf.kod) };
    if (c.tur !== 'yer') return { adim: 'nereye', kaynak, ileti: c.tur === 'bilinmiyor' ? `Kod tanınmadı: ${c.kod}` : 'Nereye bırakılacağını okut: istasyon, raf ya da alan etiketi.' };
    if (ayniYer(kaynak.yer, c.yer)) return { adim: 'nereye', kaynak, ileti: 'Malzeme zaten burada; başka bir yer okut.' };
    return { adim: 'onay', kaynak, hedef: c.yer };
  }
  const k = kaynaklar(c);
  if (typeof k === 'string') return { adim: 'ne', ileti: k };
  if (c.tur === 'malzeme' && c.kartKalani && Number(c.kartKalani.kalan) <= 0) return { adim: 'kaynak-sec', secenekler: k, ileti: KART_VERILMIS_ILETISI(c.kartKalani) };
  const alinir = k.filter(teslimeUygun);
  return alinir.length === 1 ? { adim: 'nereye', kaynak: alinir[0]!, ileti: null } : { adim: 'kaynak-sec', secenekler: k, ileti: null };
}

// Depo işlemi olan, serbest stoğu istasyon dışı yerler arasında doğrudan taşır (Yerleştir). Öteki her durum teslim kaydıdır: ara alana
// bırakılan hemen kapanır, istasyona ve depo konumuna giden alan taraf onaylayınca.
const serbestMi = (k: OkutKaynagi): boolean => k.kaliteDurumu === undefined || k.kaliteDurumu === 'serbest';
export type OkutYolu = 'tasima' | 'teslim';
// Refakat kartıyla okutulan malzeme her zaman teslim kaydıyla emre gider; taşımada kartın emri kaybolur. Taşıma yalnız serbest satırdan
// çeker: şartlı parça da teslimle gider.
export function okutYolu(kaynak: OkutKaynagi, hedef: OkutHedefi, depocu: boolean): OkutYolu {
  return depocu && kaynak.refakatPartisiId === undefined && !kisiHedefiMi(hedef) && kaynak.statuId === null && serbestMi(kaynak) && kaynak.yer.tur !== 'istasyon' && hedef.tur !== 'istasyon' ? 'tasima' : 'teslim';
}

const teslimYeri = (y: OkutYeri): TeslimYeri => (y.istasyonId !== null ? { istasyonId: y.istasyonId } : { konumId: y.konumId });

// Teslim et'te "Nereye" okutularak da seçilir: yer etiketi ya da alacak kişinin kodu (o kişinin istasyonu, teslim o kişiye).
export interface OkutulanHedef { yer: TeslimYeri; alici: { kod: string; ad: string | null } | null }
export function okutulanHedef(c: OkutCozCevabi): OkutulanHedef | string {
  if (c.tur === 'yer') return { yer: teslimYeri(c.yer), alici: null };
  if (c.tur === 'kisi') return { yer: { istasyonId: c.istasyon.id }, alici: { kod: c.kod, ad: c.kisi.ad } };
  return c.tur === 'bilinmiyor' ? `Kod tanınmadı: ${c.kod}` : 'Nereye bırakılacağını okut: istasyon, raf ya da alan etiketi.';
}

export function tasimaGovdesi(kaynak: OkutKaynagi, hedef: OkutYeri, miktar: string): TasimaGovdesi {
  return { malzemeId: kaynak.malzemeId, kaynakKonumId: kaynak.yer.konumId, partiId: kaynak.partiId, hedefKonumId: hedef.konumId, miktar, aciklama: 'QR okut' };
}
// Kaynak kimliği okutma başına bir kez üretilir: bağlantı kopup yeniden gönderilen kayıt ikinci teslim açmaz (karar 95 a).
// birak: taşıyan varışta bıraktı (Soru 133); teslim anında kapanır, hedef taraf süre içinde itiraz eder.
export function teslimGovdesi(kaynak: OkutKaynagi, hedef: OkutHedefi, miktar: string, kaynakKimligi: string, birak = false): TeslimGonderGovdesi {
  const ortak = {
    ...(birak ? { birak: true } : {}),
    malzemeId: kaynak.malzemeId, miktar, partiId: kaynak.partiId, statuId: kaynak.statuId, ...kaliteGovdesi(kaynak), kaynak: teslimYeri(kaynak.yer), not: 'QR okut', kaynakKimligi,
    ...(kaynak.refakatPartisiId === undefined ? {} : { refakatPartisiId: kaynak.refakatPartisiId }),
  };
  return kisiHedefiMi(hedef) ? { ...ortak, hedef: { istasyonId: hedef.istasyon.id }, aliciKodu: hedef.alici.kod } : { ...ortak, hedef: teslimYeri(hedef) };
}

// Malzeme penceresinin üstündeki okuyucu (372 a): ilk okutmada kişi kodu Teslim et'i o kişiye hedefli açar; öteki her kod akışa girer.
export type PanelOkutmasi = { tur: 'akis'; durum: OkutDurumu } | { tur: 'teslim-et'; hedef: OkutulanHedef };
// Tek kart (614 1a): refakat kartının ana eylemi teslim al, işi aç ya da işe git (3744) ise akış başlamaz, iş sonuç kartından tek dokunuşla yapılır.
export function panelOkutuldu(d: OkutDurumu, c: OkutCozCevabi): PanelOkutmasi {
  if (d.adim === 'ne' && c.tur === 'kisi') return { tur: 'teslim-et', hedef: { yer: { istasyonId: c.istasyon.id }, alici: { kod: c.kod, ad: c.kisi.ad } } };
  if (d.adim === 'ne' && c.tur === 'malzeme' && (c.anaEylem === 'teslim-al' || c.anaEylem === 'isi-ac' || c.anaEylem === 'ise-git')) return { tur: 'akis', durum: OKUT_BASI };
  return { tur: 'akis', durum: okutuldu(d, c) };
}

// Taşıma sepeti (1338 a): statüsüz kaynak ilk okutmada kişinin sepetine atılır; sepet doluyken okutulan yer ya da kişi bırakma hedefidir.
// Statülü parça sepete girmez (sunucu da reddeder), şartlı parça da (sepet satırı kaliteyi tutmaz); eski "nereye, onay" akışıyla gider. Sepet stok ayırmaz (1342 a).
export type SepetliOkutma = PanelOkutmasi | { tur: 'sepete-at'; kaynak: OkutKaynagi } | { tur: 'birak'; hedef: OkutHedefi };
export const sepeteAtilir = (k: OkutKaynagi): boolean => k.statuId === null && serbestMi(k);
export function sepetliOkutuldu(d: OkutDurumu, c: OkutCozCevabi, sepetDolu: boolean): SepetliOkutma {
  if (d.adim === 'ne' && sepetDolu) {
    if (c.tur === 'kisi') return { tur: 'birak', hedef: { alici: { kod: c.kod, ad: c.kisi.ad }, istasyon: c.istasyon } };
    if (c.tur === 'yer') return { tur: 'birak', hedef: c.yer };
  }
  const p = panelOkutuldu(d, c);
  if (d.adim === 'ne' && p.tur === 'akis' && p.durum.adim === 'nereye' && sepeteAtilir(p.durum.kaynak)) return { tur: 'sepete-at', kaynak: p.durum.kaynak };
  return p;
}
export function sepetEkleGovdesi(k: OkutKaynagi): SepetEkleGovdesi {
  return {
    malzemeId: k.malzemeId, miktar: k.miktar, kaynakKonumId: k.yer.konumId, partiId: k.partiId,
    ...(k.refakatPartisiId === undefined ? {} : { refakatPartisiId: k.refakatPartisiId }),
  };
}
// Bırakma: istasyon ve kişi teslimdir (alan taraf ya da kişi kodu); depo işlemi olan, kartsız satırı istasyon dışı yere taşır.
export const birakmaHedefi = (h: OkutHedefi): TeslimYeri => (kisiHedefiMi(h) ? { istasyonId: h.istasyon.id } : teslimYeri(h));
export const sepetTasinir = (depocu: boolean, kartli: boolean, h: OkutHedefi): boolean => depocu && !kartli && !kisiHedefiMi(h) && h.tur !== 'istasyon';
