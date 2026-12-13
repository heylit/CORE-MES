import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { IkinciMenuSayaclari } from '#paylasilan/sayfa-tanimi.ts';
import type { OnaylarCevabi, OnaylarSorgusu, OnaySatiri } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import { bugunGorurMu, ONAY_TURLERI, turunModulu } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4455: kişi oturumdan gelir; adres ve sorgu başka kişiyi seçemez. Bekleyende kişinin bugün kararını veremediği görev gizlenir.
async function bekleyenSayisi(db: Db, kullanici: Kullanici): Promise<number> {
  const sayilar = await s.bekleyenTurSayilari(db, kullanici.id, ONAY_TURLERI);
  return sayilar.filter((r) => bugunGorurMu(r.tur, kullanici.islemler)).reduce((t, r) => t + r.sayi, 0);
}

const satir = (r: s.OnayGorevSatiri): OnaySatiri => ({
  ...r, modul: turunModulu(r.tur), sonuc: null, kararVerenAdi: null, vekaletenAdi: null,
});

export async function onaylar(db: Db, kullanici: Kullanici, sorgu: OnaylarSorgusu): Promise<OnaylarCevabi> {
  const bekleyen = await bekleyenSayisi(db, kullanici);
  const kayitlar = sorgu.durum === 'bekleyen'
    ? (await s.bekleyenGorevler(db, kullanici.id, ONAY_TURLERI)).filter((r) => bugunGorurMu(r.tur, kullanici.islemler))
    : await s.kapananGorevler(db, kullanici.id, ONAY_TURLERI, sorgu.gun ?? null);
  return { kayitlar: kayitlar.map(satir), sayaclar: { bekleyen } };
}

export async function onayMenuSayaclari(db: Db, kullanici: Kullanici): Promise<IkinciMenuSayaclari> {
  return { bekleyen: await bekleyenSayisi(db, kullanici) };
}
