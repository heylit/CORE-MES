import type { Db } from '#cekirdek/db.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { ACIK_EMIR_DURUMLARI, type HataliKaydiOzeti, type RefakatKartiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { projeKodAdlari } from '../projeler/disari.ts';
import { siparisSatirlari, siparisSatirlarininEmri } from '../satin-alma/disari.ts';
import { etiketHammaddeleri, iadelerinAsilLotlari, lotlarinIsleri, malzemelerinAyrilanlari, uretimYeriMi, type EtiketParcasi, type RefakatPartisiOzeti } from '../stok/disari.ts';
import { emirDurumlari, emirlerinProjeleri, emirMalzemeleri, emirNolari } from '../uretim-emirleri/disari.ts';
import { gkkOzetleri } from './gkk-ozeti.ts';
import { hataliKunyesi, koliKunyesi, malzemeKunyesi, projeYazisi, refakatKunyesi, uretimKunyesi, type EtiketIsi, type KaynakGirdisi, type LotunKaynagi } from './kunye-kurallar.ts';
import type { AlanDegerleri, MalzemeEtiketiGirdisi } from './kurallar.ts';

// 5702: ortak künyenin iş, proje, ham madde lotu, GKK ve ayrılan bilgisi sahiplerinden okunur. Okumalar topludur: sorgu sayısı etiket sayısıyla
// büyümez. Sorgular sırayla gider (aynı istemciye eşzamanlı sorgu verilmez).

const tekil = (l: readonly (number | null | undefined)[]): number[] => [...new Set(l.filter((x) => x != null))];

async function etiketIsleri(db: Db, okuyan: Kullanici | null, emirIdler: readonly number[]): Promise<Map<number, EtiketIsi>> {
  if (emirIdler.length === 0) return new Map();
  const nolar = await emirNolari(db, [...emirIdler]);
  const bag = await emirlerinProjeleri(db, emirIdler);
  const projeler = await projeKodAdlari(db, [...bag.values()]);
  const adiGorur = okuyan !== null && islemVarMi(okuyan, 'projeler.oku');
  return new Map([...nolar].map(([id, emirNo]) => {
    const p = projeler.get(bag.get(id) ?? 0);
    return [id, { emirNo, proje: p === undefined ? null : projeYazisi(p, adiGorur) }];
  }));
}

// Sonuç istenen sıradadır; malzemesi bilinmeyen parçanın (null) lotu da bilinmez. uretimEmriId: parçanın işi, yazılı değilse lotununki.
interface Kaynak { kaynak: KaynakGirdisi; uretimEmriId: number | null; urun: boolean; siparisSatirId: number | null }
async function kaynaklar(db: Db, parcalar: readonly (EtiketParcasi | null)[]): Promise<Kaynak[]> {
  const okunan = await etiketHammaddeleri(db, parcalar.filter((p) => p !== null));
  const lotlar = okunan.flatMap((h) => h.lotlar);
  const girisler = await gkkOzetleri(db, tekil(lotlar.map((l) => l.malKabulSatirId)));
  const malzemeler = await malzemeOzetleri(db, tekil(lotlar.map((l) => l.malzemeId)));
  let sira = 0;
  return parcalar.map((p) => {
    const h = p === null ? undefined : okunan[sira++];
    if (h === undefined) return { kaynak: { lotlar: [], lotsuz: false, altParcali: false, isiBilinmiyor: false }, uretimEmriId: null, urun: false, siparisSatirId: null };
    return { uretimEmriId: h.uretimEmriId, urun: h.urun, siparisSatirId: h.lotlar[0]?.siparisSatirId ?? null, kaynak: {
      lotsuz: h.lotsuz, altParcali: h.altParcali, isiBilinmiyor: h.isiBilinmiyor,
      lotlar: h.lotlar.map((l) => {
        const m = malzemeler.get(l.malzemeId);
        return { lotNo: l.lotNo, sertifikaNo: l.sertifikaNo, dokumNo: l.dokumNo, tedarikciPartiNo: l.tedarikciPartiNo, ad: m?.ad ?? null, birim: m?.birim ?? null, gkkyeGirdi: l.gkkyeGirdi, gkk: l.malKabulSatirId === null ? null : girisler.get(l.malKabulSatirId) ?? null };
      }),
    } };
  });
}

// son: etiketin son gözü (teslim, etiket ya da kart numarası).
export interface UretimEtiketiSatiri { parca: EtiketParcasi; degerler: AlanDegerleri; son: { ad: string; deger: string } }
export async function uretimKunyeleri(db: Db, okuyan: Kullanici | null, satirlar: readonly UretimEtiketiSatiri[]): Promise<AlanDegerleri[]> {
  if (satirlar.length === 0) return [];
  const kaynak = await kaynaklar(db, satirlar.map((s) => s.parca));
  const isler = await etiketIsleri(db, okuyan, tekil(kaynak.map((k) => k.uretimEmriId)));
  return satirlar.map((s, i) => uretimKunyesi(s.degerler, { is: isler.get(kaynak[i]!.uretimEmriId ?? 0) ?? null, kaynak: kaynak[i]!.kaynak, son: s.son }));
}

export async function hataliKunyeleri(db: Db, okuyan: Kullanici | null, satirlar: readonly { h: HataliKaydiOzeti; degerler: AlanDegerleri }[]): Promise<AlanDegerleri[]> {
  if (satirlar.length === 0) return [];
  const emirler = tekil(satirlar.map((s) => s.h.uretimEmri.id));
  const isler = await etiketIsleri(db, okuyan, emirler);
  const urunler = await emirMalzemeleri(db, emirler);
  const kaynak = await kaynaklar(db, satirlar.map((s) => {
    const malzemeId = urunler.get(s.h.uretimEmri.id)?.malzemeNo ?? null;
    return malzemeId === null ? null : { malzemeId, statuId: null, partiId: null, uretimEmriId: s.h.uretimEmri.id };
  }));
  // Bölünen parçanın emri koldur; kolun numarası üst emrinkini içinde taşır.
  return satirlar.map((s, i) => hataliKunyesi(s.degerler, s.h, {
    is: { emirNo: s.h.hedefEmir.emirNo, proje: isler.get(s.h.uretimEmri.id)?.proje ?? null }, kaynak: kaynak[i]!.kaynak,
  }));
}

export interface MalzemeEtiketiSatiri {
  e: MalzemeEtiketiGirdisi; partiId: number | null; statuId: number | null; siparisSatirId: number | null; degerler: AlanDegerleri;
}
// Üretimde işlenmemiş malzemenin işi verildiği iştir, işlenmişinki işleyen iştir; ikisi de yazılı değilse lotun kaydındaki iştir. Depoda duran
// malzeme, iş sürdükçe, alındığı iştir: lotun bir kısmını almış işe yazılmaz. Üretilen parçanın işi kapansa da depoda da kendi işidir.
export async function malzemeKunyeleri(db: Db, okuyan: Kullanici | null, satirlar: readonly MalzemeEtiketiSatiri[], basim: Date): Promise<AlanDegerleri[]> {
  if (satirlar.length === 0) return [];
  const partiler = tekil(satirlar.map((s) => s.partiId));
  const bagi = await lotlarinIsleri(db, partiler);
  const asillar = await iadelerinAsilLotlari(db, partiler);
  // Üretimde doğan lotun mal kabulü yoktur: ham maddesinin alış lotuna inilir.
  const uretimden = satirlar.map((s) => s.e.malKabulSatirId === null && !asillar.has(s.partiId ?? 0) && bagi.get(s.partiId ?? 0)?.uretimEmriId != null);
  const kaynak = await kaynaklar(db, satirlar.map((s, i) => (uretimden[i] ? { malzemeId: s.e.malzemeId, statuId: s.statuId, partiId: s.partiId, uretimEmriId: null } : null)));
  const siparisler = new Map((await siparisSatirlari(db, tekil(kaynak.map((k) => k.siparisSatirId)))).map((r) => [r.id, r]));
  const alindigi = await siparisSatirlarininEmri(db, tekil(satirlar.map((s) => s.siparisSatirId)));
  const durumlar = await emirDurumlari(db, tekil([...alindigi.values(), ...[...bagi.values()].map((b) => b.uretimEmriId)]));
  const ayrilanlar = await malzemelerinAyrilanlari(db, tekil(satirlar.map((s) => s.e.malzemeId)));
  const suren = (id: number | null | undefined): number[] => (id != null && (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(id) ?? '') ? [id] : []);
  const baglar = satirlar.map((s, i): { isler: number[]; kalaniIssiz?: boolean; isiBilinmiyor?: boolean } => {
    const b = bagi.get(s.partiId ?? 0), kendi = tekil([b?.uretimEmriId]);
    if (s.statuId !== null) { const isler = b === undefined || b.islenmis.length === 0 ? kendi : b.islenmis; return { isler, isiBilinmiyor: isler.length === 0 }; }
    if (b !== undefined && uretimYeriMi(s.e.konumTur ?? null)) return b.kalaniIssiz ? { isler: tekil([...b.islenmemis, ...kendi]), kalaniIssiz: kendi.length === 0 } : { isler: b.islenmemis };
    const alinan = suren(alindigi.get(s.siparisSatirId ?? 0));
    return { isler: alinan.length > 0 ? alinan : kaynak[i]!.urun ? kendi : suren(b?.uretimEmriId) };
  });
  const isler = await etiketIsleri(db, okuyan, tekil(baglar.flatMap((b) => b.isler)));
  return satirlar.map((s, i) => {
    const { kaynak: k, urun, siparisSatirId } = kaynak[i]!;
    const lotunKaynagi: LotunKaynagi | null = uretimden[i] ? { kaynak: k, urun, tedarikci: siparisler.get(siparisSatirId ?? 0)?.tedarikciAdi ?? null } : null;
    return malzemeKunyesi(s.degerler, s.e, {
      ...baglar[i]!, isler: baglar[i]!.isler.flatMap((id) => isler.get(id) ?? []), asilLot: asillar.get(s.partiId ?? 0) ?? null, uretimden: lotunKaynagi,
      ayrilanlar: (ayrilanlar.get(s.e.malzemeId) ?? []).map((a) => ({ emirNo: a.emirNo ?? `İş ${a.emirId}`, miktar: a.miktar })),
    }, basim);
  });
}

// Koli başına bir satır: kalemin kolileri aynı işi ve projeyi taşır.
export interface KoliEtiketiSatiri { uretimEmriId: number | null; belgeNo: string | null; tarih: string | null; degerler: AlanDegerleri }
export async function koliKunyeleri(db: Db, okuyan: Kullanici | null, satirlar: readonly KoliEtiketiSatiri[]): Promise<AlanDegerleri[]> {
  const isler = await etiketIsleri(db, okuyan, tekil(satirlar.map((s) => s.uretimEmriId)));
  return satirlar.map((s) => koliKunyesi(s.degerler, { is: isler.get(s.uretimEmriId ?? 0) ?? null, belgeNo: s.belgeNo, tarih: s.tarih }));
}

export interface RefakatEtiketiSatiri { kart: RefakatKartiCevabi; r: RefakatPartisiOzeti; degerler: AlanDegerleri }
// Kartın lotu kendi ham madde lotudur, işin öteki lotları karışmaz. Lotu yazılmamış kartta ürünün ham maddesi işinden aranır.
export async function refakatKunyeleri(db: Db, okuyan: Kullanici | null, satirlar: readonly RefakatEtiketiSatiri[]): Promise<AlanDegerleri[]> {
  if (satirlar.length === 0) return [];
  const emirler = tekil(satirlar.map((s) => s.r.uretimEmriId));
  const isler = await etiketIsleri(db, okuyan, emirler);
  const urunler = await emirMalzemeleri(db, emirler);
  const kaynak = await kaynaklar(db, satirlar.map(({ r }) => {
    if (r.partiId !== null) return { malzemeId: r.malzemeId, statuId: null, partiId: r.partiId, uretimEmriId: null };
    const urunNo = urunler.get(r.uretimEmriId)?.malzemeNo ?? null;
    return urunNo === null ? null : { malzemeId: urunNo, statuId: null, partiId: null, uretimEmriId: r.uretimEmriId };
  }));
  return satirlar.map((s, i) => refakatKunyesi(s.degerler, {
    is: isler.get(s.r.uretimEmriId) ?? null, urunKod: s.kart.urun.kod, kod: s.r.qr, emirAdedi: s.kart.adet, rotaRevizyonu: s.r.uretimLot?.rotaRevizyonu ?? null, kaynak: kaynak[i]!.kaynak,
  }));
}
