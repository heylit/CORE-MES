import type { Db } from '#cekirdek/db.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { ACIK_EMIR_DURUMLARI, type HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { projeKodAdlari } from '../projeler/disari.ts';
import { siparisSatirlarininEmri } from '../satin-alma/disari.ts';
import { etiketHammaddeleri, iadelerinAsilLotlari, lotlarinIsleri, malzemelerinAyrilanlari, uretimYeriMi, type EtiketParcasi } from '../stok/disari.ts';
import { emirDurumlari, emirlerinProjeleri, emirMalzemeleri, emirNolari } from '../uretim-emirleri/disari.ts';
import { gkkOzetleri } from './gkk-ozeti.ts';
import { hataliKunyesi, malzemeKunyesi, projeYazisi, uretimKunyesi, type EtiketIsi, type KaynakGirdisi } from './kunye-kurallar.ts';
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

// Sonuç istenen sıradadır; malzemesi bilinmeyen parçanın (null) lotu da bilinmez.
async function kaynaklar(db: Db, parcalar: readonly (EtiketParcasi | null)[]): Promise<KaynakGirdisi[]> {
  const okunan = await etiketHammaddeleri(db, parcalar.filter((p) => p !== null));
  const lotlar = okunan.flatMap((h) => h.lotlar);
  const girisler = await gkkOzetleri(db, tekil(lotlar.map((l) => l.malKabulSatirId)));
  const malzemeler = await malzemeOzetleri(db, tekil(lotlar.map((l) => l.malzemeId)));
  let sira = 0;
  return parcalar.map((p) => {
    const h = p === null ? undefined : okunan[sira++];
    if (h === undefined) return { lotlar: [], lotsuz: false, altParcali: false, isiBilinmiyor: false };
    return {
      lotsuz: h.lotsuz, altParcali: h.altParcali, isiBilinmiyor: h.isiBilinmiyor,
      lotlar: h.lotlar.map((l) => {
        const m = malzemeler.get(l.malzemeId);
        return { lotNo: l.lotNo, ad: m?.ad ?? null, birim: m?.birim ?? null, gkkyeGirdi: l.gkkyeGirdi, gkk: l.malKabulSatirId === null ? null : girisler.get(l.malKabulSatirId) ?? null };
      }),
    };
  });
}

// son: etiketin son gözü (teslim, etiket ya da kart numarası).
export interface UretimEtiketiSatiri { parca: EtiketParcasi; degerler: AlanDegerleri; son: { ad: string; deger: string } }
export async function uretimKunyeleri(db: Db, okuyan: Kullanici | null, satirlar: readonly UretimEtiketiSatiri[]): Promise<AlanDegerleri[]> {
  if (satirlar.length === 0) return [];
  const isler = await etiketIsleri(db, okuyan, tekil(satirlar.map((s) => s.parca.uretimEmriId)));
  const kaynak = await kaynaklar(db, satirlar.map((s) => s.parca));
  return satirlar.map((s, i) => uretimKunyesi(s.degerler, { is: isler.get(s.parca.uretimEmriId ?? 0) ?? null, kaynak: kaynak[i]!, son: s.son }));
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
    is: { emirNo: s.h.hedefEmir.emirNo, proje: isler.get(s.h.uretimEmri.id)?.proje ?? null }, kaynak: kaynak[i]!,
  }));
}

export interface MalzemeEtiketiSatiri {
  e: MalzemeEtiketiGirdisi; partiId: number | null; siparisSatirId: number | null; degerler: AlanDegerleri;
}
// Lot üretimde duruyorsa işi verildiği iştir; depoda duruyorsa, iş sürdükçe, alındığı iştir. Depodaki kalan, lotun bir kısmını almış işe yazılmaz.
export async function malzemeKunyeleri(db: Db, okuyan: Kullanici | null, satirlar: readonly MalzemeEtiketiSatiri[], basim: Date): Promise<AlanDegerleri[]> {
  if (satirlar.length === 0) return [];
  const partiler = tekil(satirlar.map((s) => s.partiId));
  const verilen = await lotlarinIsleri(db, partiler);
  const alindigi = await siparisSatirlarininEmri(db, tekil(satirlar.map((s) => s.siparisSatirId)));
  const durumlar = await emirDurumlari(db, tekil([...alindigi.values()]));
  const asillar = await iadelerinAsilLotlari(db, partiler);
  const ayrilanlar = await malzemelerinAyrilanlari(db, tekil(satirlar.map((s) => s.e.malzemeId)));
  const emirleri = (s: MalzemeEtiketiSatiri): number[] => {
    if (uretimYeriMi(s.e.konumTur ?? null)) return verilen.get(s.partiId ?? 0) ?? [];
    const id = alindigi.get(s.siparisSatirId ?? 0);
    return id !== undefined && (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(id) ?? '') ? [id] : [];
  };
  const isler = await etiketIsleri(db, okuyan, tekil(satirlar.flatMap(emirleri)));
  return satirlar.map((s) => malzemeKunyesi(s.degerler, s.e, {
    isler: emirleri(s).flatMap((id) => isler.get(id) ?? []), asilLot: asillar.get(s.partiId ?? 0) ?? null,
    ayrilanlar: (ayrilanlar.get(s.e.malzemeId) ?? []).map((a) => ({ emirNo: a.emirNo ?? `İş ${a.emirId}`, miktar: a.miktar })),
  }, basim));
}
