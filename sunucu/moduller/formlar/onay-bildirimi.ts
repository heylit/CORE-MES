import type { Db } from '#cekirdek/db.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';
import { kisilerinIslemleri, rollerVeBayraklari, rollerdekiKisiler } from '../kisiler/disari.ts';
import type { KayitSatiri } from './sorgular.ts';

// 4445: onaya giden form kaydı, şablonun onaylayan rollerinden birini (liste boşsa herkes, yönetici her zaman) VE formlar.onayla işlemini
// taşıyanlara görevdir; onaylayan kapısıyla (onayReddi) aynı kesişim. Hazırlayan almaz. Onay ya da geri göndermeyle herkeste kapanır,
// sonuç hazırlayana gider. Başlıkta yalnız form numarası vardır (belge no, e-postada kayıt no); şablon adı uygulama içi metindedir,
// geri gönderme nedeni hiçbir yere girmez (ADR 0015 md 6).
const YOL = '/formlar/kayitlar';
const BEKLIYOR = 'formlar.kayit-onay-bekliyor';
const ONAYLAYAN_ISLEM = 'formlar.onayla';

async function onaylayanlar(db: Db, onaylayanRoller: readonly number[]): Promise<number[]> {
  const islemler = await kisilerinIslemleri(db);
  const yetkili = (id: number): boolean => islemler.get(id)?.includes(ONAYLAYAN_ISLEM) === true;
  if (onaylayanRoller.length === 0) return [...islemler.keys()].filter(yetkili);
  const yoneticiRoller = (await rollerVeBayraklari(db)).filter((r) => r.yonetici).map((r) => r.id);
  return [...new Set(await rollerdekiKisiler(db, [...onaylayanRoller, ...yoneticiRoller]))].filter(yetkili);
}

export async function onayBekliyorBildir(db: Db, r: KayitSatiri, sablonAdi: string, onaylayanRoller: readonly number[]): Promise<void> {
  const kisiler = (await onaylayanlar(db, onaylayanRoller)).filter((id) => id !== r.hazirlayan_id);
  if (kisiler.length === 0) return;
  await bildirimGonder(db, {
    tur: BEKLIYOR, kayitNo: r.no, baslik: `Onay bekleyen form kaydı: ${r.no}`, metin: sablonAdi, yol: `${YOL}/${String(r.id)}`, kaynakKimlik: String(r.id), kisiler, haric: r.hazirlayan_id,
  });
}

// r komuttan önce kilitlenip okunmuş satırdır; sürümü her gönderim turunda farklıdır.
export async function onaySonucuBildir(db: Db, r: KayitSatiri, sablonAdi: string, sonuc: 'onaylandi' | 'geri-gonderildi', kararVeren: number): Promise<void> {
  await bildirimKapat(db, { tur: BEKLIYOR, kaynakKimlik: String(r.id), karar: { sonuc: sonuc === 'onaylandi' ? 'onaylandi' : 'reddedildi', kisiId: kararVeren } });
  if (r.hazirlayan_id === kararVeren) return;
  await bildirimGonder(db, {
    tur: sonuc === 'onaylandi' ? 'formlar.kayit-onaylandi' : 'formlar.kayit-geri-gonderildi',
    kayitNo: r.no, baslik: `${sonuc === 'onaylandi' ? 'Form kaydın onaylandı' : 'Form kaydın geri gönderildi'}: ${r.no}`, metin: sablonAdi, yol: `${YOL}/${String(r.id)}`,
    kaynakKimlik: `${String(r.id)}:${sonuc}:${String(r.surum)}`, kisiler: [r.hazirlayan_id], haric: kararVeren,
  });
}
