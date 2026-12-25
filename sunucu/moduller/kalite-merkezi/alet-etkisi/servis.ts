import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import type { KmAletEtkileriCevabi, KmAletEtkisi, KmAletEtkisiCevabi } from '#paylasilan/sozlesme/kalite-merkezi-alet-etkisi.ts';
import { type UygunsuzKayit, uygunsuzKayitlar, uygunsuzKaydiKilitle } from '../../kalibrasyon/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import * as sorgular from './sorgular.ts';

export const ETKI_BITTI = 'Bu iş bitti: kararı verilmiş ya da kalibrasyon kaydı iptal edilmiş.';
export const ARALIK_DEGISTI = 'Aletin kalibrasyon kayıtları değişti, ölçüm aralığı artık farklı. Listeye yeniden bakın.';
const OLCUM_SINIRI = 500;

async function etkileriKur(db: Db, kayitlar: readonly UygunsuzKayit[]): Promise<KmAletEtkisi[]> {
  if (kayitlar.length === 0) return [];
  const sayimlar = new Map((await sorgular.etkiSayimlari(db, kayitlar)).map((s) => [s.kayitId, s]));
  const adlar = await kisiAdlari(db, [...new Set([...sayimlar.values()].flatMap((s) => s.kisiId ?? []))]);
  return kayitlar.flatMap((k): KmAletEtkisi[] => {
    const s = sayimlar.get(k.kayitId);
    // Etkilenen ölçümü olmayan kayıt iş değildir; yalnız izden önceki ölçümler de iş açmaz.
    if (s === undefined || s.sonOlcumId === null) return [];
    return [{
      kayitId: k.kayitId, aletId: k.aletId, aletNo: k.aletNo, aletTuru: k.aletTuru, tarih: k.tarih, oncekiUygun: k.oncekiUygun, sonrakiUygun: k.sonrakiUygun,
      olcum: s.olcum, aletsiz: s.aletsiz, izsiz: s.izsiz, sonOlcumId: s.sonOlcumId,
      oncekiKarar: s.gerekce === null || s.zaman === null ? null : { gerekce: s.gerekce, kisi: s.kisiId === null ? null : adlar.get(s.kisiId) ?? null, zaman: s.zaman },
    }];
  });
}

export async function emirlerinAletEtkisi(db: Db, emirIdler: readonly number[]): Promise<{ aletNo: string; olcum: number }[]> {
  const kayitlar = new Map((await uygunsuzKayitlar(db)).map((k) => [k.kayitId, k]));
  if (kayitlar.size === 0) return [];
  return (await sorgular.emirlerinEtkisi(db, [...kayitlar.values()], emirIdler)).map((e) => ({ aletNo: kayitlar.get(e.kayitId)!.aletNo, olcum: e.olcum }));
}

export async function aletEtkileri(db: Db): Promise<KmAletEtkileriCevabi> {
  return { etkiler: await etkileriKur(db, await uygunsuzKayitlar(db)) };
}

async function etkiOku(db: Db, kayitId: number): Promise<{ kayit: UygunsuzKayit; etki: KmAletEtkisi }> {
  const [kayit] = await uygunsuzKayitlar(db, kayitId);
  const [etki] = kayit === undefined ? [] : await etkileriKur(db, [kayit]);
  if (kayit === undefined || etki === undefined) throw bulunamadi(ETKI_BITTI);
  return { kayit, etki };
}

export async function aletEtkisi(db: Db, kayitId: number): Promise<KmAletEtkisiCevabi> {
  const { kayit, etki } = await etkiOku(db, kayitId);
  const satirlar = await sorgular.etkiOlcumleri(db, kayit, OLCUM_SINIRI + 1);
  const gosterilen = satirlar.slice(0, OLCUM_SINIRI);
  const emirler = await uretimEmriOzetleri(db, [...new Set(gosterilen.map((o) => o.uretimEmriId))]);
  const parcalar = await malzemeOzetleri(db, [...new Set([...emirler.values()].flatMap((e) => e.malzemeNo ?? []))]);
  const adlar = await kisiAdlari(db, [...new Set(gosterilen.map((o) => o.kisiId))]);
  return {
    etki, kirpildi: satirlar.length > OLCUM_SINIRI,
    olcumler: gosterilen.map(({ uretimEmriId, kisiId, ...o }) => {
      const emir = emirler.get(uretimEmriId);
      return { ...o, emirNo: emir?.emirNo ?? '', parcaNo: (emir?.malzemeNo == null ? undefined : parcalar.get(emir.malzemeNo))?.kod ?? '', kisi: adlar.get(kisiId) ?? null };
    }),
  };
}

// Karar yalnız kişinin gördüğü aralığa ve son ölçüme kadar geçer. Kalibrasyon kaydının aleti kilitlenir: kaydın iptali ve ikinci karar sırayla işlenir.
export async function aletEtkisiniKapat(db: Db, kisiId: number, kayitId: number, g: { sonOlcumId: number; oncekiUygun: string | null; gerekce: string }): Promise<{ tamam: true }> {
  await uygunsuzKaydiKilitle(db, kayitId);
  const [kayit] = await uygunsuzKayitlar(db, kayitId);
  const [etki] = kayit === undefined ? [] : await etkileriKur(db, [kayit]);
  if (kayit === undefined || etki === undefined) throw cakisma(ETKI_BITTI);
  if (kayit.oncekiUygun !== g.oncekiUygun) throw cakisma(ARALIK_DEGISTI);
  if (!(await sorgular.olcumEtkidenMi(db, kayit, g.sonOlcumId)) || !(await sorgular.kararEkle(db, { kayitId, ...g, kisiId }))) throw cakisma(ETKI_BITTI);
  return { tamam: true };
}
