import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, gecersiz } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { RfqBelgeEtiketVerisi, RfqBelgeTuru, RfqBelgeleriCevabi, TeklifBelgeleriCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { kisininKayitKlasoruDosyalari } from '../ortak-dosyalar/disari.ts';
import { RFQ_BELGESI_YOK, RFQ_YOK, TEKLIF_YOK, rfqBelgeDurumu, rfqBelgeEtiketReddi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// 3829 dilim 4b (KURGU 8): RFQ belgeleri Ortak Dosyalar'daki RFQ klasöründedir ve hep kişinin kendi düzeyiyle okunur (ADR 0030 seçici).
// Görmediği alt klasör (özel düzeyli Anlaşmalar) ne listede ne teklif izinde ne de sayıda görünür.
const KAYNAK_TUR = 'rfq';

const turu = (t: string): RfqBelgeTuru => t as RfqBelgeTuru;

export async function rfqBelgeleri(db: Db, kullanici: Kullanici, rfqId: number): Promise<RfqBelgeleriCevabi> {
  const rfq = await sorgular.rfqGetir(db, rfqId);
  if (rfq === null) throw bulunamadi(RFQ_YOK);
  const son = await sorgular.rfqSonTeklifSurumu(db, rfqId);
  const ust = { teklifNo: rfq.teklif_no, teklifSurumNo: son?.surum_no ?? null };
  const dosyalar = await kisininKayitKlasoruDosyalari(db, kullanici, KAYNAK_TUR, rfqId);
  if (dosyalar === null) return { belgeler: null, ...ust };
  const etiketler = new Map((await sorgular.rfqBelgeEtiketleri(db, rfqId)).map((e) => [e.dosya_id, e]));
  const kayit = new Map(son === null ? [] : (await sorgular.teklifSurumuBelgeleri(db, [son.id])).map((b) => [b.dosya_id, b.dosya_surumu]));
  const kisiler = await kisiAdlari(db, dosyalar.map((d) => d.yukleyenId));
  return {
    ...ust,
    belgeler: dosyalar.map((d) => {
      const e = etiketler.get(d.dosyaId);
      const teklifteki = kayit.get(d.dosyaId) ?? null;
      return {
        dosyaId: d.dosyaId, ad: d.ad, altYol: d.altYol, tur: turu(e?.tur ?? 'diger'), etiketli: e !== undefined, musteriRev: e?.musteri_rev ?? null,
        surumSirasi: d.surumSirasi, boyut: d.boyut, yukleyen: kisiler.get(d.yukleyenId) ?? null, zaman: d.zaman,
        teklifteki, durum: rfqBelgeDurumu(teklifteki, d.surumSirasi, son !== null),
      };
    }),
  };
}

// Etiket satışın notudur, dosyanın kendisine dokunmaz. Kişinin bu RFQ klasöründe görmediği dosya etiketlenmez (varlığı sızmaz: 404).
export async function rfqBelgeEtiketle(db: Db, kullanici: Kullanici, rfqId: number, g: RfqBelgeEtiketVerisi): Promise<RfqBelgeleriCevabi> {
  const mevcut = await sorgular.rfqKilitle(db, rfqId);
  if (mevcut === null) throw bulunamadi(RFQ_YOK);
  const ret = rfqBelgeEtiketReddi(mevcut.durum);
  if (ret !== null) throw gecersiz(ret);
  const dosyalar = await kisininKayitKlasoruDosyalari(db, kullanici, KAYNAK_TUR, rfqId);
  if (dosyalar === null || !dosyalar.some((d) => d.dosyaId === g.dosyaId)) throw bulunamadi(RFQ_BELGESI_YOK);
  await sorgular.rfqBelgeEtiketYaz(db, rfqId, g, kullanici.id);
  return rfqBelgeleri(db, kullanici, rfqId);
}

// Teklif sürümü verilirken sürümü verenin RFQ klasöründe gördüğü dosyalar o anki sürümleriyle yazılır; kayıt sonradan değişmez.
export async function teklifSurumuBelgeIzi(db: Db, kullanici: Kullanici, rfqId: number, surumId: number): Promise<void> {
  const dosyalar = await kisininKayitKlasoruDosyalari(db, kullanici, KAYNAK_TUR, rfqId);
  if (dosyalar === null) return;
  const etiketler = new Map((await sorgular.rfqBelgeEtiketleri(db, rfqId)).map((e) => [e.dosya_id, e]));
  await sorgular.teklifSurumuBelgeleriniYaz(db, surumId, dosyalar.map((d) => {
    const e = etiketler.get(d.dosyaId);
    return { dosyaId: d.dosyaId, dosyaSurumu: d.surumSirasi, ad: d.ad, tur: e?.tur ?? 'diger', musteriRev: e?.musteri_rev ?? null };
  }));
}

export async function teklifBelgeleri(db: Db, kullanici: Kullanici, teklifId: number): Promise<TeklifBelgeleriCevabi> {
  const teklif = await sorgular.teklifGetir(db, teklifId);
  if (teklif === null) throw bulunamadi(TEKLIF_YOK);
  const rfqId = teklif.rfq_id;
  if (rfqId === null) return { rfqId: null, surumler: null, sonradanEklenen: null };
  const dosyalar = await kisininKayitKlasoruDosyalari(db, kullanici, KAYNAK_TUR, rfqId);
  if (dosyalar === null) return { rfqId, surumler: null, sonradanEklenen: null };
  const guncel = new Map(dosyalar.map((d) => [d.dosyaId, d.surumSirasi]));
  const surumler = await sorgular.teklifSurumKimlikleri(db, teklifId);
  const kayitlar = await sorgular.teklifSurumuBelgeleri(db, surumler.map((v) => v.id));
  const sonId = surumler.at(-1)?.id ?? null;
  const sonKayit = new Set(kayitlar.filter((b) => b.surum_id === sonId).map((b) => b.dosya_id));
  return {
    rfqId,
    surumler: surumler.map((v) => ({
      surumNo: v.surum_no,
      belgeler: kayitlar.flatMap((b) => {
        const g = guncel.get(b.dosya_id);
        if (b.surum_id !== v.id || g === undefined) return [];
        return [{ dosyaId: b.dosya_id, ad: b.ad, tur: turu(b.tur), musteriRev: b.musteri_rev, dosyaSurumu: b.dosya_surumu, guncelSurum: g, degisti: rfqBelgeDurumu(b.dosya_surumu, g, true) === 'degisti' }];
      }),
    })),
    sonradanEklenen: sonId === null ? null : dosyalar.filter((d) => !sonKayit.has(d.dosyaId)).length,
  };
}
