import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { KararKodu, StokEtkisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { lotlardaKalan, lotlarinRedPaylari, malzemePartiBakiyeleri, uygunsuzlukAyirmalari } from '../stok/disari.ts';
import { degisiklikNcrGovdesi, kararNotuEkle, kararPlani, kimlikSirasi } from './degisiklik-uygunsuzlugu-kurallar.ts';
import { binde, bindeMetni, kapanmisKayitMi, serbestBirakanMrb, UYGUNSUZLUK_KOLEKSIYONU } from './kurallar.ts';
import { iadeKarariBekleyenPartiler, ncrNo, sistemNcrYaz, yeniNcrNo } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { yenidenIsleMi } from './yapilmis-parca-kurallar.ts';

// 5411: değişiklik emrindeki stok kararı lotu kendisi ayırmaz, bağlı uygunsuzluk açar; lotu uygunsuzluğun kendi yolu ayırır. Değişiklik
// yönetimi kararla aynı işlemde çağırır (bağ kablolamada). Yetkiyi kararın ucu denetler.

// Lotlu stokta partiId dolu; lotsuz stokta null, hedef malzemenin kendisidir.
export interface StokKarari { emirNo: string; kod: KararKodu; not: string | null; ayirir: boolean; malzemeIdler: readonly number[]; kararId: number; partiId: number | null; malzemeId: number | null }

const metin = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const topla = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
const kapali = (govde: Record<string, unknown>): boolean => kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, govde);
// "Yeniden işle" ile kapanan kaydın bırakılmayan parçasını sonraki kaydın kapanışı sorar; "Hurda" ve iadeninkini hiçbir kayıt bırakmaz.
const birakir = (govde: Record<string, unknown>): boolean => serbestBirakanMrb(govde) !== null || yenidenIsleMi(govde);

// Açılan uygunsuzluğun numarası; yeni kayıt gerekmediyse null.
export async function degisiklikKarariniIsle(db: Db, kullanici: Kullanici, k: StokKarari): Promise<string | null> {
  // Kilit okumadan önce alınır: o anda kapatılan kayda not yazılmaz. Sıra: değişiklik emri, kalite kayıtları, üretim emri, stok.
  await sorgular.yazmaKilidi(db);
  const kayitlar = (await sorgular.degisiklikKayitlari(db, [k.kararId])).flatMap((x) => (x.govde === null ? [] : [{ ...x, govde: x.govde }]));
  const hedef = (await malzemePartiBakiyeleri(db, k.malzemeIdler)).find((b) => (k.partiId === null ? b.partiId === null && b.malzemeId === k.malzemeId : b.partiId === k.partiId));
  const toplam = hedef === undefined ? 0n : binde(hedef.miktar);
  const iade = k.partiId !== null && (await iadeKarariBekleyenPartiler(db, [k.partiId])).has(k.partiId);
  const ayrilmamis = k.partiId === null || iade ? 0n : topla(await lotlardaKalan(db, [k.partiId]));
  const plan = kararPlani(k.kararId, {
    ayirir: k.ayirir, toplam, ayrilmamis,
    kayitlar: kayitlar.map((x) => ({ kimlik: x.kimlik, acik: !kapali(x.govde), birakir: birakir(x.govde) })),
  });
  for (const x of kayitlar.filter((y) => plan.notlar.includes(y.kimlik))) await sistemNcrYaz(db, kullanici, { kimlik: x.kimlik, surum: x.surum, govde: kararNotuEkle(x.govde, k) });
  if (plan.ac === null || hedef === undefined) return null;
  const malzeme = (await malzemeOzetleri(db, [hedef.malzemeId])).get(hedef.malzemeId);
  if (malzeme === undefined) throw new Error(`Kararın malzeme kartı bulunamadı: ${String(hedef.malzemeId)}`);
  const no = await yeniNcrNo(db);
  await sistemNcrYaz(db, kullanici, {
    kimlik: plan.ac, surum: null,
    govde: degisiklikNcrGovdesi({
      emirNo: k.emirNo, kod: k.kod, not: k.not, malzemeKod: malzeme.kod, malzemeAd: malzeme.ad ?? '', revizyon: hedef.parcaRevizyonu, birim: malzeme.birim ?? 'adet', lotNo: hedef.lotNo, toplam,
      sonradan: plan.notlar.length > 0 ? ayrilmamis : null,
    }, no, kullanici.ad, tesisGunu(Date.now())),
  });
  return no;
}

// Kararların bugünkü stok etkisi: bağlı uygunsuzluklar, ayrılan, ayrılmadan duran ve başka uygunsuzluğun tuttuğu parça. Karar anı değil bugün
// okunur; sorgu sayısı karar sayısıyla artmaz. Salt okur, yetki denetlemez.
export async function degisiklikStokEtkileri(db: Db, malzemeIdler: readonly number[], hedefler: readonly { kararId: number; malzemeId: number | null; partiId: number | null }[]): Promise<Map<number, StokEtkisi>> {
  if (hedefler.length === 0) return new Map();
  const partiler = [...new Set(hedefler.flatMap((h) => h.partiId ?? []))];
  const bakiyeler = await malzemePartiBakiyeleri(db, malzemeIdler), ozetler = await malzemeOzetleri(db, [...malzemeIdler]);
  const kalanlar = await lotlardaKalan(db, partiler), redler = await lotlarinRedPaylari(db, partiler), iadeler = await iadeKarariBekleyenPartiler(db, partiler);
  const kayitlar = await sorgular.degisiklikKayitlari(db, hedefler.map((h) => h.kararId));
  const defter = await sorgular.karantinaDefterleri(db, kayitlar.map((k) => k.kimlik));
  const ayirmalar = new Map((await uygunsuzlukAyirmalari(db, defter.map((d) => d.hareketId))).map((a) => [a.hareketId, a]));
  const sahipler = [...new Set([...redler.values()].flatMap((r) => r.paylar.flatMap((p) => p.sahip ?? [])))];
  const sahipGovdeleri = new Map((await sorgular.kayitGovdeleri(db, UYGUNSUZLUK_KOLEKSIYONU, sahipler)).map((k) => [k.kimlik, k.govde]));
  return new Map(hedefler.map((h) => {
    const b = bakiyeler.find((x) => (h.partiId === null ? x.partiId === null && x.malzemeId === h.malzemeId : x.partiId === h.partiId));
    const kalan = kalanlar.filter((x) => x.partiId === h.partiId), kendi = kayitlar.filter((x) => x.kararId === h.kararId).sort((x, y) => kimlikSirasi(x.kimlik, y.kimlik));
    const paylar = h.partiId === null ? [] : redler.get(h.partiId)?.paylar ?? [];
    const baskalari = [...new Set(paylar.flatMap((p) => (p.sahip === null || kendi.some((k) => k.kimlik === p.sahip) ? [] : [p.sahip])))];
    return [h.kararId, {
      birim: b === undefined ? null : ozetler.get(b.malzemeId)?.birim ?? null,
      toplam: b?.miktar === undefined ? '0' : bindeMetni(binde(b.miktar)),
      ayrilmayan: kalan.filter((x) => x.miktar > 0n).map((x) => ({ parca: x.parca, miktar: bindeMetni(x.miktar) })),
      yolda: bindeMetni(kalan.reduce((t, x) => t + x.yolda, 0n)),
      iadeBekliyor: h.partiId !== null && iadeler.has(h.partiId),
      silinen: kendi.some((k) => k.govde === null),
      uygunsuzluklar: kendi.flatMap((k) => {
        if (k.govde === null) return [];
        const lotun = defter.filter((d) => d.ncrKimlik === k.kimlik).flatMap((d) => ayirmalar.get(d.hareketId) ?? []).filter((a) => a.partiId === h.partiId);
        const lot = metin(k.govde.lot);
        return [{
          kimlik: k.kimlik, no: ncrNo(k.kimlik, k.govde), acik: !kapali(k.govde), sonuc: kapali(k.govde) ? metin(k.govde.mrb) || null : null,
          tutuyor: !kapali(k.govde) || !birakir(k.govde),
          ayrilan: bindeMetni(topla(lotun.filter((a) => a.miktar > 0n))), birakilan: bindeMetni(-topla(lotun.filter((a) => a.miktar < 0n))),
          baskaLot: h.partiId !== null && b !== undefined && b.lotNo !== lot ? lot : null,
        }];
      }),
      // Bırakmayan kararla kapanmış kaydın parçası bir daha serbest kalmaz; yalnız açık olan söylenir.
      baskaKayitlar: baskalari.flatMap((kimlik) => {
        const govde = sahipGovdeleri.get(kimlik);
        return govde === undefined || kapali(govde) ? [] : [{ kimlik, no: ncrNo(kimlik, govde), miktar: bindeMetni(topla(paylar.filter((p) => p.sahip === kimlik))) }];
      }),
    } satisfies StokEtkisi] as const;
  }));
}
