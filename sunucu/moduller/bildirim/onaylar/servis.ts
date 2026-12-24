import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { IkinciMenuSayaclari } from '#paylasilan/sayfa-tanimi.ts';
import type { KendiGonderdi, OnaylarCevabi, OnaylarSorgusu, OnaySatiri } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { sistemAyariOku } from '../eposta.ts';
import { bugunGorurMu, kendiGonderdiDurumu, kendiOnayAyari, ONAY_TURLERI, sayilirMi, turunModulu } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4663 D3: kendi satırının yazısı modülün bugünkü dört göz ayarından okunur; ayar değişince yazı ve sayı da değişir.
type KendiCozucu = (tur: string, kendi: boolean) => KendiGonderdi | null;
async function kendiCozucusu(db: Db, turler: readonly string[]): Promise<KendiCozucu> {
  const ayarlar = new Map<string, boolean>();
  for (const anahtar of new Set(turler.flatMap((t) => kendiOnayAyari(t) ?? []))) ayarlar.set(anahtar, (await sistemAyariOku(db, anahtar)) === true);
  return (tur, kendi) => {
    if (!kendi) return null;
    const anahtar = kendiOnayAyari(tur);
    return kendiGonderdiDurumu(tur, anahtar === null ? false : ayarlar.get(anahtar) === true);
  };
}

// 4455: kişi oturumdan gelir; adres ve sorgu başka kişiyi seçemez. Bekleyende kişinin bugün kararını veremediği görev gizlenir.
// 4663: kişinin kendi gönderdiği ve kararını veremediği satır listede görünür, sayıya girmez.
async function bekleyenSayisi(db: Db, kullanici: Kullanici): Promise<number> {
  const sayilar = (await s.bekleyenTurSayilari(db, kullanici.id, ONAY_TURLERI)).filter((r) => bugunGorurMu(r.tur, kullanici.islemler));
  const kendi = await kendiCozucusu(db, sayilar.filter((r) => r.kendi).map((r) => r.tur));
  return sayilar.filter((r) => sayilirMi(kendi(r.tur, r.kendi))).reduce((t, r) => t + r.sayi, 0);
}

const satir = (kendi: KendiCozucu, adlar: ReadonlyMap<number, string>) => ({ kendi: k, kararVerenId, vekaletenId, ...r }: s.OnayGorevSatiri): OnaySatiri => ({
  ...r, modul: turunModulu(r.tur), kendiGonderdi: kendi(r.tur, k),
  kararVerenAdi: kararVerenId === null ? null : adlar.get(kararVerenId) ?? null, vekaletenAdi: vekaletenId === null ? null : adlar.get(vekaletenId) ?? null,
});

export async function onaylar(db: Db, kullanici: Kullanici, sorgu: OnaylarSorgusu): Promise<OnaylarCevabi> {
  const bekleyen = await bekleyenSayisi(db, kullanici);
  const kayitlar = sorgu.durum === 'bekleyen'
    ? (await s.bekleyenGorevler(db, kullanici.id, ONAY_TURLERI)).filter((r) => bugunGorurMu(r.tur, kullanici.islemler))
    : await s.kapananGorevler(db, kullanici.id, ONAY_TURLERI, sorgu.gun ?? null);
  const kendi = await kendiCozucusu(db, kayitlar.filter((r) => r.kendi).map((r) => r.tur));
  const adlar = await kisiAdlari(db, kayitlar.flatMap((r) => [r.kararVerenId, r.vekaletenId].filter((id) => id !== null)));
  return { kayitlar: kayitlar.map(satir(kendi, adlar)), sayaclar: { bekleyen } };
}

export async function onayMenuSayaclari(db: Db, kullanici: Kullanici): Promise<IkinciMenuSayaclari> {
  return { bekleyen: await bekleyenSayisi(db, kullanici) };
}
