import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { LogoKartAnlikCevabi } from '#paylasilan/sozlesme/logo-ek.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { malzemeNoKoddan } from '../../malzemeler/disari.ts';
import { logoEsliDepoMiktarlari } from '../../stok/disari.ts';
import type { KopruIstemcisi } from '../kopru.ts';
import { kartStokKarsilastir } from '../kurallar.ts';
import type { TxAcan } from '../servis.ts';
import * as s from '../sorgular.ts';
import { ambarStoklariniAyikla, birimleriAyikla } from './kurallar.ts';

// 4172-7: malzeme kartında Logo'daki birimler ve ambar başına stok, "Logo'dan şimdi oku" denince köprüden okunur. Yalnız GET; okunan hiçbir
// şey CORE'a yazılmaz (aynadaki stok toplu okumayla tazelenir). "Logo bağlantısı" ve "Logo: malzeme birim ve stok okuması" açıkken.
const KART_YOK = 'Bu kart Logo\'da bulunamadı.';
export const ANLIK_AYARI = 'logo.malzeme-anlik-okumasi';

export async function anlikAcik(db: Db): Promise<boolean> {
  return (await sistemAyariOku(db, 'logo.baglanti')) === true && (await sistemAyariOku(db, ANLIK_AYARI)) === true;
}

const bos = (durum: Exclude<LogoKartAnlikCevabi['durum'], 'tamam'>, ileti: string): LogoKartAnlikCevabi => ({ durum, ileti, birimler: [], stok: null });

export async function kartAnlikOku(vt: TxAcan, kopru: KopruIstemcisi | null, stokKodu: string, saat: () => Date = () => new Date()): Promise<LogoKartAnlikCevabi> {
  const kod = stokKodu.trim().toUpperCase();
  const k = await vt.tx(async (db) => {
    const malzemeNo = await malzemeNoKoddan(db, kod);
    if (malzemeNo === null) throw bulunamadi('Malzeme kartı bulunamadı.');
    return { malzemeNo, acik: await anlikAcik(db), logoKodu: (await s.logoKodHaritasi(db, [kod])).get(kod) ?? kod };
  });
  if (!k.acik) return bos('kapali', 'Logo\'dan malzeme birim ve stok okuması Sistem Ayarları\'nda kapalı.');
  if (kopru === null) return bos('ortam-degiskeni-yok', 'Logo bağlantı bilgileri sunucuda tanımlı değil; sistem yöneticisine haber verin.');
  const yol = `/api/Material/${encodeURIComponent(k.logoKodu)}`;
  const birimler = await kopru.ekOku(`${yol}/units`, birimleriAyikla, null);
  if (birimler.tur !== 'basarili') return bos('hata', birimler.ileti);
  if (birimler.veri === null) return bos('kart-yok', KART_YOK);
  const stok = await kopru.ekOku(`${yol}/stock`, ambarStoklariniAyikla, null);
  if (stok.tur !== 'basarili') return bos('hata', stok.ileti);
  if (stok.veri === null) return bos('kart-yok', KART_YOK);
  const okumaAni = saat().toISOString();
  const logo = stok.veri;
  const karsilastirma = await vt.tx(async (db) => kartStokKarsilastir(logo, await logoEsliDepoMiktarlari(db, k.malzemeNo), await s.ambarAdlari(db)));
  return {
    durum: 'tamam', ileti: null,
    birimler: birimler.veri.map((b) => ({ kod: b.kod, ad: b.ad, ana: b.ana, carpan1: b.carpan1, carpan2: b.carpan2 })),
    stok: { sonOkuma: okumaAni, ...karsilastirma },
  };
}
