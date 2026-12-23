import type { Db } from '#cekirdek/db.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { kayitYoluMu } from '#paylasilan/sayfa-tanimi.ts';
import type { Bildirim, TumunuOkunduCevabi } from '#paylasilan/sozlesme/bildirim.ts';
import { BEKLEYEN_IS_EN_COK, type BekleyenIslerCevabi, type BekleyenSayacCevabi, type BilgiSuzgeci } from '#paylasilan/sozlesme/bildirim-is.ts';
import type { KademeTakipSatiri } from '#paylasilan/sozlesme/bildirim-kademe.ts';
import { takiplerim } from '../kademe.ts';
import { kunyeEkle } from '../servis.ts';
import { isAcilMi, isleriKur, type IsGrubu } from './kurallar.ts';
import * as s from './sorgular.ts';

// 3405'in takibi Yaklaşıyor'dan başlar: son günü olan iş satırı tarihi takipten alır.
const ILK_TAKIP_KADEMESI = 2;

async function islerim(db: Db, kullanici: Kullanici): Promise<IsGrubu<s.AcikIsSatiri, KademeTakipSatiri>[]> {
  return isleriKur(await s.acikIsBildirimleri(db, kullanici.id), await takiplerim(db, kullanici, ILK_TAKIP_KADEMESI));
}

export async function bekleyenIsler(db: Db, kullanici: Kullanici): Promise<BekleyenIslerCevabi> {
  const hepsi = await islerim(db, kullanici);
  const isler = hepsi.slice(0, BEKLEYEN_IS_EN_COK);
  const kunyeli = new Map((await kunyeEkle(db, isler.flatMap((g) => g.olaylar.map(({ tekilAnahtar: _t, onayBekler: _o, ...b }) => b)))).map((b) => [b.id, b]));
  return {
    toplam: hepsi.length,
    isler: isler.map(({ takip: t, olaylar, yol, ...g }) => ({
      ...g, yol: yol !== null && kayitYoluMu(yol) ? yol : null, gecikmeGun: t?.gecikmeGun ?? null, sonGun: t?.sonGun ?? null,
      // Neden yalnız Gecikti ve sonrasında yazılır.
      gecikme: t !== null && t.kademe >= 3 ? { kaynak: t.kaynak, kayit: t.kayit } : null,
      kokNeden: t?.kokNeden ?? null, aksiyon: t?.aksiyon?.metin ?? null, olaylar: olaylar.flatMap((b) => kunyeli.get(b.id) ?? []),
    })),
  };
}

export async function bekleyenSayaci(db: Db, kullanici: Kullanici): Promise<BekleyenSayacCevabi> {
  const isler = await islerim(db, kullanici);
  const bilgi = await s.okunmamisBilgi(db, kullanici.id);
  return { bekleyenIs: isler.length, okunmamisBilgi: bilgi.sayi, acil: bilgi.acilVar || isler.some(isAcilMi) };
}

export function bilgiListesi(
  db: Db, kullanici: Kullanici, sorgu: { sayfa: number; sayfaBoyu?: number | undefined; goster?: BilgiSuzgeci | undefined },
): Promise<SayfaliListe<Bildirim>> {
  return sayfaliListe(sorgu, {
    say: () => s.bilgiSayisi(db, kullanici.id, sorgu.goster),
    satirlar: async (dilim) => kunyeEkle(db, await s.bilgiler(db, kullanici.id, sorgu.goster, dilim)),
  });
}

export async function bilgileriOku(db: Db, kullanici: Kullanici): Promise<TumunuOkunduCevabi> {
  return { isaretlenen: await s.bilgileriOkunduIsaretle(db, kullanici.id) };
}
