import type { Db } from '#cekirdek/db.ts';
import type { KmGirisAyrintisi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { malzemeOzetleri, malzemeResimAnahtarlari } from '../malzemeler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { projeKodFirmalari } from '../projeler/disari.ts';
import { emirlerinMusterileri, emirlerinMusteriSiparisNolari, emirlerinProjeleri, emirMalzemeleri, emirNolari } from '../uretim-emirleri/disari.ts';
import { parcaKarakteristikSayilari } from './sorgular.ts';

// GKK listesinde gelen malın hangi iş için geldiği (5676): iş emri, o emrin parçası, projesi ve müşterisi. Emirsiz talepte proje talebin
// kendisindedir, müşteri de projeden okunur. Bilinmeyen alan null kalır. Yetki denetlemez: GKK listesi ucu (kalite-merkezi.onayla) korur.
export interface IsKunyesi { emirNo: string | null; parcaNo: string | null; projeKodu: string | null; musteriAdi: string | null }
export const BOS_KUNYE: IsKunyesi = { emirNo: null, parcaNo: null, projeKodu: null, musteriAdi: null };

export async function isKunyeleri<K>(db: Db, isler: readonly { anahtar: K; uretimEmriId: number | null; projeId?: number | null }[]): Promise<Map<K, IsKunyesi>> {
  const emirIdler = [...new Set(isler.flatMap((i) => i.uretimEmriId ?? []))];
  const nolar = await emirNolari(db, emirIdler);
  const emirKartlari = await emirMalzemeleri(db, emirIdler);
  const kartlar = await malzemeOzetleri(db, [...new Set([...emirKartlari.values()].flatMap((e) => e.malzemeNo ?? []))]);
  const emirProjeleri = await emirlerinProjeleri(db, emirIdler);
  const musteriler = await emirlerinMusterileri(db, emirIdler);
  const projesi = (i: { uretimEmriId: number | null; projeId?: number | null }): number | null =>
    (i.uretimEmriId === null ? i.projeId : emirProjeleri.get(i.uretimEmriId)) ?? null;
  const projeler = await projeKodFirmalari(db, [...new Set(isler.flatMap((i) => projesi(i) ?? []))]);
  const projeFirmasi = (id: number | null): number[] => (id === null ? [] : [projeler.get(id)?.firmaId ?? []].flat());
  const firmasi = (i: { uretimEmriId: number | null; projeId?: number | null }): number[] =>
    (i.uretimEmriId === null ? projeFirmasi(projesi(i)) : musteriler.get(i.uretimEmriId) ?? []);
  const adlar = await firmaAdlari(db, isler.flatMap(firmasi));
  return new Map(isler.map((i) => {
    const kartNo = i.uretimEmriId === null ? null : emirKartlari.get(i.uretimEmriId)?.malzemeNo ?? null;
    const proje = projesi(i);
    return [i.anahtar, {
      emirNo: i.uretimEmriId === null ? null : nolar.get(i.uretimEmriId) ?? null,
      parcaNo: kartNo === null ? null : kartlar.get(kartNo)?.kod ?? null,
      projeKodu: proje === null ? null : projeler.get(proje)?.kod ?? null,
      musteriAdi: firmasi(i).flatMap((f) => adlar.get(f) ?? []).join(', ') || null,
    }];
  }));
}

// GKK formunun iş künyesinde listede olmayan alanlar (5677). Parça, gelen yarı mamul ya da mamulse kartın kendisi, değilse emrin yapacağı parçadır.
export async function parcaKunyesi(db: Db, g: { malzemeId: number; kartTuru: string | null; uretimEmriId: number | null; irsaliyeTarihi: string | null }): Promise<NonNullable<KmGirisAyrintisi['kunye']>> {
  const kendisi = g.kartTuru === 'yarimamul' || g.kartTuru === 'mamul';
  const parca = kendisi ? g.malzemeId : g.uretimEmriId === null ? null : (await emirMalzemeleri(db, [g.uretimEmriId])).get(g.uretimEmriId)?.malzemeNo ?? null;
  const nolar = g.uretimEmriId === null ? [] : (await emirlerinMusteriSiparisNolari(db, [g.uretimEmriId])).get(g.uretimEmriId) ?? [];
  const sayi = parca === null ? null : await parcaKarakteristikSayilari(db, parca);
  return {
    irsaliyeTarihi: g.irsaliyeTarihi, musteriSiparisNo: nolar.join(', ') || null,
    parcaAdi: parca === null ? null : (await malzemeOzetleri(db, [parca])).get(parca)?.ad ?? null,
    parcaRev: parca === null ? null : (await malzemeResimAnahtarlari(db, [parca])).get(parca)?.revizyon ?? null,
    kritik: sayi === null || sayi.toplam === 0 ? null : sayi.kritik > 0, anahtarSayisi: sayi === null || sayi.toplam === 0 ? null : sayi.anahtar,
  };
}

// Parçanın kendisi geldiyse (yarı mamul, mamul) numarası kartındadır; hammadde ve sarfta emrin yapacağı parçadır.
export const gelenParcaNo = (kart: { tur: string | null; kod: string | null }, k: IsKunyesi): string | null =>
  (kart.tur === 'yarimamul' || kart.tur === 'mamul' ? kart.kod : k.parcaNo);
