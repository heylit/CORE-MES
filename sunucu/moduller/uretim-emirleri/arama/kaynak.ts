import type { Db } from '#cekirdek/db.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import type { KayitAramaSonucu } from '#paylasilan/sayfa-tanimi.ts';
import { ADIMLI_OKUMA_ISLEMLERI, type EmirDurumu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denemeIsaretliKimlikler } from '../../ayarlar/disari.ts';
import { istasyonKisiAtamalari } from '../../istasyonlar/disari.ts';
import { gorunenDurum, kisininIstasyonu } from '../kurallar.ts';
import { emirAra, istasyondaEmirAra, type EmirAramaSatiri } from './sorgular.ts';

const DURUM_ADI: Record<EmirDurumu, string> = { taslak: 'Taslak', planli: 'Planlı', basladi: 'Başladı', bitti: 'Bitti', iptal: 'İptal' };
export const ISTASYON_ARAMASI = 'uretim-emirleri.ara-istasyon';

const sonuc = (e: EmirAramaSatiri, yol: KayitAramaSonucu['yol']): KayitAramaSonucu => ({
  anahtar: String(e.id),
  baslik: e.emirNo,
  aciklama: [[e.parcaNo, e.parcaAd].filter((p) => p !== null && p.trim() !== '').join(' '), DURUM_ADI[gorunenDurum(e.durum, e.baslamis)]].filter((p) => p !== '').join(' · '),
  yol,
});

// Emir listesini (`/adimli-emirler`) okuyabilen bütün emirleri arar. Listeyi göremeyen operatör (ara-istasyon) yalnız bugün atandığı
// istasyonun açık emirlerini bulur; sonuç emir ayrıntısını değil (o sayfa ona kapalı) Üretim Terminali'ni o emir seçili açar.
// Atanmış istasyonu yoksa sonuç boştur. Deneme işaretli emir aramada çıkmaz (3395 madde 2).
export async function emirKayitAra(
  db: Db, kullanici: { id: number; islemler: readonly string[] }, q: string, sinir: number,
): Promise<KayitAramaSonucu[]> {
  const gizli = await denemeIsaretliKimlikler(db, 'uretim_emri');
  if (ADIMLI_OKUMA_ISLEMLERI.some((i) => kullanici.islemler.includes(i))) {
    return (await emirAra(db, q, sinir, gizli)).map((e) => sonuc(e, `/uretim-emirleri/${e.id}`));
  }
  const istasyonId = kisininIstasyonu(await istasyonKisiAtamalari(db, { kisiId: kullanici.id }), kullanici.id);
  if (istasyonId === null) return [];
  return (await istasyondaEmirAra(db, q, istasyonId, sinir, gizli)).map((e) => sonuc(e, `/uretim-terminali?emir=${e.id}`));
}

// Genel aramanın (Ctrl K) emir kaynağı: yetki eski uçla aynı; çekirdek `e:` önekini ve sıralamayı bu kaynakla uygular.
export const emirAramaKaynagi: KayitAramaKaynagi<Db> = {
  tur: 'emir',
  yetki: [...ADIMLI_OKUMA_ISLEMLERI, ISTASYON_ARAMASI],
  ara: (db, istek) => emirKayitAra(db, istek.kullanici, istek.q, istek.sinir),
};
