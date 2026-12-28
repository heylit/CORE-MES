import type { Db } from '#cekirdek/db.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import type { KayitAramaSonucu } from '#paylasilan/sayfa-tanimi.ts';
import { ADIMLI_OKUMA_ISLEMLERI, type EmirDurumu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denemeIsaretliKimlikler } from '../../ayarlar/disari.ts';
import { istasyonKisiAtamalari } from '../../istasyonlar/disari.ts';
import { gorunenDurum, kisininIstasyonu } from '../kurallar.ts';
import { emirAra, gorunenleriSec, istasyondaEmirAra, type EmirAramaSatiri } from './sorgular.ts';

const DURUM_ADI: Record<EmirDurumu, string> = { taslak: 'Taslak', planli: 'Planlı', basladi: 'Başladı', bitti: 'Bitti', iptal: 'İptal' };
export const ISTASYON_ARAMASI = 'uretim-emirleri.ara-istasyon';

const sonuc = (e: EmirAramaSatiri, yol: KayitAramaSonucu['yol']): KayitAramaSonucu => ({
  anahtar: String(e.id),
  baslik: e.emirNo,
  aciklama: [[e.parcaNo, e.parcaAd].filter((p) => p !== null && p.trim() !== '').join(' '), DURUM_ADI[gorunenDurum(e.durum, e.baslamis)]].filter((p) => p !== '').join(' · '),
  yol,
});

// Kişinin görebildiği emirler: istasyonId null ise hepsi, değilse yalnız o istasyonun açık emirleri. Hiçbirini göremeyende null.
async function aramaKapsami(db: Db, kullanici: { id: number; islemler: readonly string[] }): Promise<{ istasyonId: number | null; gizli: readonly number[] } | null> {
  const gizli = await denemeIsaretliKimlikler(db, 'uretim_emri');
  if (ADIMLI_OKUMA_ISLEMLERI.some((i) => kullanici.islemler.includes(i))) return { istasyonId: null, gizli };
  const istasyonId = kisininIstasyonu(await istasyonKisiAtamalari(db, { kisiId: kullanici.id }), kullanici.id);
  return istasyonId === null ? null : { istasyonId, gizli };
}

// Emir listesini (`/adimli-emirler`) okuyabilen bütün emirleri arar. Listeyi göremeyen operatör (ara-istasyon) yalnız bugün atandığı
// istasyonun açık emirlerini bulur; sonuç emir ayrıntısını değil (o sayfa ona kapalı) Üretim Terminali'ni o emir seçili açar.
// Atanmış istasyonu yoksa sonuç boştur. Deneme işaretli emir aramada çıkmaz (3395 madde 2).
export async function emirKayitAra(
  db: Db, kullanici: { id: number; islemler: readonly string[] }, q: string, sinir: number,
): Promise<KayitAramaSonucu[]> {
  const kapsam = await aramaKapsami(db, kullanici);
  if (kapsam === null) return [];
  if (kapsam.istasyonId === null) return (await emirAra(db, q, sinir, kapsam.gizli)).map((e) => sonuc(e, `/uretim-emirleri/${e.id}`));
  return (await istasyondaEmirAra(db, q, kapsam.istasyonId, sinir, kapsam.gizli)).map((e) => sonuc(e, `/uretim-terminali?emir=${e.id}`));
}

// Verilen emirlerden kişinin aramada bulabilecekleri, numarasıyla (5353: Etiket Merkezi'nin listeleri aramayla aynı emirleri gösterir).
export async function gorunenEmirler(db: Db, kullanici: { id: number; islemler: readonly string[] }, idler: readonly number[]): Promise<Map<number, string>> {
  if (idler.length === 0 || !emirAramaKaynagi.yetki.some((i) => kullanici.islemler.includes(i))) return new Map();
  const kapsam = await aramaKapsami(db, kullanici);
  return new Map(kapsam === null ? [] : (await gorunenleriSec(db, idler, kapsam.istasyonId, kapsam.gizli)).map((e) => [e.id, e.emirNo]));
}

// Genel aramanın (Ctrl K) emir kaynağı: yetki eski uçla aynı; çekirdek `e:` önekini ve sıralamayı bu kaynakla uygular.
export const emirAramaKaynagi: KayitAramaKaynagi<Db> = {
  tur: 'emir',
  yetki: [...ADIMLI_OKUMA_ISLEMLERI, ISTASYON_ARAMASI],
  ara: (db, istek) => emirKayitAra(db, istek.kullanici, istek.q, istek.sinir),
};
