import { createHash } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi, gecersiz, onayGerekli } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { AdetEtkisi, KarsilamaYolu, SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { siparisFaturalanani } from '../finans/disari.ts';
import {
  acikSevkNotu, takvimSevkAltReddi, BASKA_PARA_BIRIMI, faturaAltReddi, genelToplamKurus, sevkAltReddi, TEKLIF_ADET_DEGISTIRMEZ, type DegisenKalem,
} from './siparis-adedi-kurallar.ts';
import { satirIadeleri } from './iade/okuma.ts';
import { teslimSevkleriniOku } from './teslim-sevkleri.ts';

// 4895: onaylı siparişin adedi değişince bağlı emirler ve sevkler. Üretim emirleri ve sevkiyat bu modülü ithal eder; karşılık
// kablolama.ts'te kaydedilir, kayıtsızken değişiklik sessizce geçmez.
export interface AdetEtkisiKalemi {
  satirId: number; sira: number; malzemeNo: number; eski: number; yeni: number; projeId: number | null;
  // "Üret" dışındaki kalemin emri yoksa emir hesabına girmez.
  uretilir: boolean;
  partiler: readonly { partiId: number | null; emirTuru: EmirTuru; eski: number; yeni: number; rotaId: number | null }[];
  takvim: readonly { takvimId: number; sira: number; termin: string; eski: number; yeni: number }[];
}
export interface AdetEtkisiHesabi {
  // karar: onayın bağlandığı bölüm (hangi emir kaç oldu, kaç adet açıkta ya da fazla).
  kalemler: ReadonlyMap<number, { karar: unknown; emirler: AdetEtkisi['kalemler'][number]['emirler']; notlar: string[] }>;
  uygula: (g: { gerekce: string; olayAnahtari: string }) => Promise<Map<number, string[]>>;
}
export interface SiparisAdediIslemleri {
  // Kalemlerin bütün emirleri, sonra siparişin bütün satış satırları; sipariş çağıranda kilitlidir. Alt sınır bu kilitlerden sonra okunur.
  kilitle: (satirIdleri: readonly number[]) => Promise<void>;
  // Hiçbir şey yazmaz; yazma dönen `uygula` ile, kalemler yazıldıktan sonra yapılır.
  hesapla: (g: { siparisNo: string; siparisProjeId: number | null; kalemler: readonly AdetEtkisiKalemi[] }) => Promise<AdetEtkisiHesabi>;
  // Satırın sevke alınmış adedi (depodan çıkmış ve çıkmamış) ve çıkmamış işleri.
  sevkler: (satirIdleri: readonly number[]) => Promise<Map<number, { sayilan: number; acikIsler: { isId: number }[] }>>;
  // Stoktan ve satın alınan kalemin depo ayırması ve talebi; yalnız pencereye yazılır, yazmayı bunlar yönetmez.
  karsilamaNotlari: (kalemler: readonly KarsilamaNotuGirdisi[]) => Promise<Map<number, string>>;
}
export interface KarsilamaNotuGirdisi { satirId: number; karsilama: KarsilamaYolu; birim: string | null; eski: number; yeni: number; cikan: number }
export type AdetEtkisiCozucusu = (db: Db, kullanici: Kullanici, siparisId: number) => SiparisAdediIslemleri;

let cozucu: AdetEtkisiCozucusu | null = null;
export function adetEtkisiCozucusuKaydet(c: AdetEtkisiCozucusu | null): void { cozucu = c; }

// İade kararı da adet değişikliği gibi emirleri, sonra satış satırlarını kilitler; sipariş çağıranda kilitlidir.
export async function siparisSatirlariniKilitle(db: Db, kullanici: Kullanici, siparisId: number, satirIdleri: readonly number[]): Promise<void> {
  if (cozucu === null) throw new Error('Sipariş kilidi için emir ve sevk çözücüsü kayıtlı değil (kablolama.ts).');
  await cozucu(db, kullanici, siparisId).kilitle(satirIdleri);
}

export const ADET_ONAYI_GEREKLI = 'Siparişin adedi değişiyor. Üretim emirlerine etkisini görüp onaylayın.';

// Adet onayı: kilitle, hesapla, sınırları denetle; kişi bu kararı görüp onaylamadıysa hiçbir şey yazmadan etkiyle reddet.
export async function adetDegisimiOnayi(db: Db, kullanici: Kullanici, g: {
  siparis: SiparisAyrintisi; degisenler: readonly DegisenKalem[]; satirlar: readonly { miktar: string; birimFiyat: string | null }[];
  kdvOrani: string; adetOnayi: string | undefined; tekliften: boolean;
}): Promise<AdetEtkisiHesabi['uygula'] | null> {
  const { siparis, degisenler } = g;
  if (degisenler.length === 0) return null;
  if (g.tekliften) throw gecersiz(TEKLIF_ADET_DEGISTIRMEZ);
  if (cozucu === null) throw new Error('Sipariş adedi için emir ve sevk çözücüsü kayıtlı değil (kablolama.ts).');
  const satirIdleri = degisenler.map((d) => d.satirId);
  const islem = cozucu(db, kullanici, siparis.id);
  // Bütün kalemler: aynı sürümde termini değişen kalemin emri sonradan, satış satırlarının ardından kilitlenmesin.
  await islem.kilitle(siparis.satirlar.map((s) => s.id));
  const [cikan, takvimCikan] = [new Map<number, number>(), new Map<number, number>()];
  for (const s of await teslimSevkleriniOku(db, satirIdleri)) {
    cikan.set(s.satirId, (cikan.get(s.satirId) ?? 0) + Number(s.adet));
    if (s.takvimId !== null) takvimCikan.set(s.takvimId, (takvimCikan.get(s.takvimId) ?? 0) + Number(s.adet));
  }
  // İadenin yerine giden adet siparişin kendi adedi değildir; alt sınır onsuz okunur (K17).
  for (const [satirId, i] of await satirIadeleri(db, satirIdleri)) {
    cikan.set(satirId, (cikan.get(satirId) ?? 0) - i.yerineGiden);
    for (const [j, s] of i.sevkler.entries()) if (s.takvimId !== null) takvimCikan.set(s.takvimId, (takvimCikan.get(s.takvimId) ?? 0) - i.yerinePaylari[j]!);
  }
  for (const d of degisenler) {
    const ret = sevkAltReddi(d, cikan.get(d.satirId) ?? 0, siparis.satirlar[d.i]?.siparisBirimi ?? null) ?? takvimSevkAltReddi(d, takvimCikan);
    if (ret !== null) throw new UygulamaHatasi('CAKISMA', ret.mesaj, { alan: ret.alan });
  }
  const fatura = await siparisFaturalanani(db, siparis.id, siparis.paraBirimi);
  const faturaRet = faturaAltReddi(degisenler, genelToplamKurus(g.kdvOrani, g.satirlar), fatura?.tutar ?? '0');
  if (faturaRet !== null) throw new UygulamaHatasi('CAKISMA', faturaRet.mesaj, { alan: faturaRet.alan });
  const hesap = await islem.hesapla({
    siparisNo: siparis.no, siparisProjeId: siparis.proje?.id ?? null,
    kalemler: degisenler.map((d) => ({ satirId: d.satirId, sira: d.sira, malzemeNo: d.malzemeNo, eski: d.eski, yeni: d.yeni, projeId: d.projeId, uretilir: d.karsilama === 'uret', partiler: d.partiler, takvim: d.takvim })),
  });
  const ozet = createHash('sha256').update(JSON.stringify(degisenler.map((d) => [
    d.satirId, d.eski, d.yeni, d.partiler.map((p) => [p.partiId, p.yeni]), d.takvim.map((t) => [t.takvimId, t.yeni]), cikan.get(d.satirId) ?? 0, hesap.kalemler.get(d.satirId)?.karar ?? null,
  ]))).digest('hex');
  if (g.adetOnayi === ozet) return hesap.uygula;
  const sevkler = await islem.sevkler(satirIdleri);
  const karsilama = await islem.karsilamaNotlari(degisenler.map((d) => ({ satirId: d.satirId, karsilama: d.karsilama, birim: d.birim, eski: d.eski, yeni: d.yeni, cikan: cikan.get(d.satirId) ?? 0 })));
  const adetEtkisi: AdetEtkisi = {
    ozet,
    kalemler: degisenler.map((d) => {
      const [k, e, s, sevkEdilen] = [siparis.satirlar[d.i], hesap.kalemler.get(d.satirId), sevkler.get(d.satirId), cikan.get(d.satirId) ?? 0];
      const acik = s === undefined ? null : acikSevkNotu(d.yeni, s.sayilan, sevkEdilen, s.acikIsler);
      return {
        satirId: d.satirId, sira: d.sira, malzemeKodu: k?.malzemeKodu ?? null, malzemeAdi: k?.malzemeAdi ?? null, birim: d.birim, eski: d.eski, yeni: d.yeni, sevkEdilen,
        emirler: e?.emirler ?? [], notlar: [...(e?.notlar ?? []), ...[karsilama.get(d.satirId), acik].filter((n) => n !== undefined && n !== null)],
      };
    }),
    uyarilar: fatura?.baskaParaBirimi === true && degisenler.some((d) => d.yeni < d.eski) ? [BASKA_PARA_BIRIMI] : [],
  };
  throw onayGerekli(ADET_ONAYI_GEREKLI, { adetEtkisi });
}
