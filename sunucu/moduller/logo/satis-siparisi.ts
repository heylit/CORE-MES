import { sistemAyariOku } from '../ayarlar/disari.ts';
import type { KopruIstemcisi, OkumaSonucu } from './kopru.ts';
import {
  acikSatislariAyikla, malzemeAcikSatisYolu, satisSiparisiIceriginiAyikla, satisSiparisiIcerikYolu, satisSiparisiListesiYolu, satisSiparisiSayfasiniAyikla,
  satisTutarlariniGizle,
} from './satis-siparisi-sozlesmesi.ts';
import type { AcikSatisSatiri, SatisSiparisiIcerigi, SatisSiparisiSayfasi } from './satis-siparisi-sozlesmesi.ts';
import type { TxAcan } from './servis.ts';

// 4172-1: Logo satış siparişi okuması, istenince (anlık; ayna ve zamanlanmış okuma yok). "Logo bağlantısı" ve logo.satis-siparisi-okumasi
// açıkken istek çıkar; ikisi de kapalı gelir. Logo'ya yalnız GET gider, CORE'a hiçbir şey yazılmaz. Logo'da açılmış siparişi CORE'a alma
// ekranı bu okumayı kullanacak (EK 1 "ana kart"; bağlanana kadar akış 'baglanmadi').
export const SATIS_SIPARISI_OKUMA_AYARI = 'logo.satis-siparisi-okumasi';

export type SatisOkumaKapali = { tur: 'kapali' | 'ortam-degiskeni-yok'; ileti: string };

async function kapi(vt: TxAcan, kopru: KopruIstemcisi | null): Promise<KopruIstemcisi | SatisOkumaKapali> {
  const acik = await vt.tx(async (db) => (await sistemAyariOku(db, 'logo.baglanti')) === true && (await sistemAyariOku(db, SATIS_SIPARISI_OKUMA_AYARI)) === true);
  if (!acik) return { tur: 'kapali', ileti: 'Logo\'dan satış siparişi okuması Sistem Ayarları\'nda kapalı.' };
  if (kopru === null) return { tur: 'ortam-degiskeni-yok', ileti: 'Logo bağlantı bilgileri sunucuda tanımlı değil; sistem yöneticisine haber verin.' };
  return kopru;
}

export async function satisSiparisleriOku(vt: TxAcan, kopru: KopruIstemcisi | null, since: number, from: string, cariKodu: string | null, fiyatGorur: boolean):
  Promise<OkumaSonucu<SatisSiparisiSayfasi> | SatisOkumaKapali> {
  const k = await kapi(vt, kopru);
  if ('tur' in k) return k;
  const r = await k.ekOku(satisSiparisiListesiYolu(since, from, cariKodu), satisSiparisiSayfasiniAyikla);
  if (r.tur !== 'basarili' || fiyatGorur) return r;
  return { tur: 'basarili', veri: { ...r.veri, kayitlar: r.veri.kayitlar.map((b) => satisTutarlariniGizle(b)) } };
}

// Sipariş Logo'da yoksa veri null.
export async function satisSiparisiIcerigiOku(vt: TxAcan, kopru: KopruIstemcisi | null, no: string, fiyatGorur: boolean):
  Promise<OkumaSonucu<SatisSiparisiIcerigi | null> | SatisOkumaKapali> {
  const k = await kapi(vt, kopru);
  if ('tur' in k) return k;
  const r = await k.ekOku<SatisSiparisiIcerigi | null>(satisSiparisiIcerikYolu(no), satisSiparisiIceriginiAyikla, null);
  if (r.tur !== 'basarili' || r.veri === null || fiyatGorur) return r;
  return { tur: 'basarili', veri: satisTutarlariniGizle(r.veri) };
}

export async function malzemeninAcikSatislariOku(vt: TxAcan, kopru: KopruIstemcisi | null, kod: string): Promise<OkumaSonucu<AcikSatisSatiri[]> | SatisOkumaKapali> {
  const k = await kapi(vt, kopru);
  if ('tur' in k) return k;
  return k.ekOku(malzemeAcikSatisYolu(kod), acikSatislariAyikla);
}
