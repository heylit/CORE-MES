// Elle statü çevirme, üretim girişini düşme, istasyondan teslim edilen.
import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { girisinEki, girisUzakligi, ONCEKI_KARARI_BEKLER, SARTLI_GELDI } from '../gecen-karar-kurallar.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { lotaDevret } from './uretim-lotu.ts';
import * as sorgular from '../sorgular.ts';
import { bakiyeDegistir, hareket, siraliKilitle } from './ortak.ts';
import { rezerveDegistir } from './rezerve.ts';
import { artanGirisiBagla } from './tutan.ts';

// Aynı konumda statü dönüşümü (statuDegistir'in transaction içi hâli; konum ve miktar çağıranda denetlenmiştir).
export async function statuCevir(db: Db, kisiId: number, d: {
  malzemeId: number; konumId: number; partiId: number; kaynakStatuId: number | null; hedefStatuId: number | null; kaynakKalite?: KaliteDurumu; hedefKalite?: KaliteDurumu;
  miktar: bigint; aciklama: string; uretimEmriId: number;
}): Promise<number> {
  const kq = d.kaynakKalite ?? 'serbest', hq = d.hedefKalite ?? 'serbest';
  await siraliKilitle(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.kaynakStatuId, kaliteDurumu: kq }, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.hedefStatuId, kaliteDurumu: hq });
  const id = await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId: d.malzemeId, miktar: bindenMetin(d.miktar), kisiId, partiId: d.partiId, partiSecimi: 'kisi', kaynakKonumId: d.konumId, hedefKonumId: d.konumId,
    kaynakStatuId: d.kaynakStatuId, hedefStatuId: d.hedefStatuId, kaynakKaliteDurumu: kq, hedefKaliteDurumu: hq, uretimEmriId: d.uretimEmriId, aciklama: d.aciklama,
  }));
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.kaynakStatuId, kaliteDurumu: kq, fark: -d.miktar });
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.hedefStatuId, kaliteDurumu: hq, fark: d.miktar, ilkGiris: new Date().toISOString() });
  // Ayrılan statüye göre tutulur; yalnız kalitesi değişen parça işe yeni bir ayırma yazmaz.
  if (d.kaynakStatuId === d.hedefStatuId) return id;
  await rezerveDegistir(db, { malzemeId: d.malzemeId, statuId: d.kaynakStatuId, uretimEmriId: d.uretimEmriId, fark: -d.miktar });
  await rezerveDegistir(db, { malzemeId: d.malzemeId, statuId: d.hedefStatuId, uretimEmriId: d.uretimEmriId, fark: d.miktar });
  return id;
}

// Sayım azalışı üretim girişinden düşülür: en son girişler bütün olarak geri alınır, fazlası yeniden girilir. Böylece emrin girilen
// üretimi (tamamlamadaki "girilen") ve hareket defteri tutarlı kalır; çıkış nedeni uydurulmaz.
// Giriş hareketi parti ve statüyle seçilir; düşüş bakiyenin bugünkü kalite durumundan yazılır (kalite kararı girişten sonra değişmiş olabilir).
export async function uretimGirisiniDus(db: Db, kisiId: number, d: { malzemeId: number; konumId: number; uretimEmriId: number; partiId: number; statuId: number | null; kaliteDurumu?: KaliteDurumu; miktar: bigint; aciklama: string; sartliGelen?: 'önce' | 'sonda' }): Promise<void> {
  const q = d.kaliteDurumu ?? 'serbest';
  const secilen: sorgular.UretimGirisi[] = [];
  let toplam = 0n;
  // 5401: giriş hâllere bölünmüş olabilir. Aynı lotun sayım girişlerinde önce düşen parçanın hâlinde yazılmış olan geri alınır; kararını almış parça
  // bekler girişlerin ilkindedir, sonrakiler hâlâ bekliyor olabilir.
  const kararli = (x: sorgular.UretimGirisi): boolean => q !== 'karar_bekliyor' && x.kaliteDurumu === 'karar_bekliyor';
  const sartliGeldi = (x: sorgular.UretimGirisi): boolean => x.aciklama?.includes(SARTLI_GELDI) === true;
  // Karar bekleyende şartlı gelenin yeri. 'önce' düşecek olan, önceki adımın kararını beklemeyendir.
  const sirasi = (x: sorgular.UretimGirisi): number => {
    if (q !== 'karar_bekliyor' || d.sartliGelen === undefined) return 0;
    if (d.sartliGelen === 'sonda') return sartliGeldi(x) ? 0.5 : 0;
    return !sartliGeldi(x) ? 0.5 : x.aciklama?.includes(ONCEKI_KARARI_BEKLER) === true ? 0.25 : 0;
  };
  const uzaklik = (x: sorgular.UretimGirisi): number => girisUzakligi(q, x.kaliteDurumu, sartliGeldi(x)) + sirasi(x);
  const girisler = (await sorgular.geriAlinmamisUretimGirisleri(db, d.konumId, d.partiId, d.statuId))
    .sort((a, b) => Number(a.ust) - Number(b.ust) || Number(b.sayim) - Number(a.sayim) || uzaklik(a) - uzaklik(b) || (kararli(a) ? a.id - b.id : 0));
  for (const h of girisler) {
    if (toplam >= d.miktar) break;
    secilen.push(h);
    toplam += binde(h.miktar);
  }
  if (toplam < d.miktar) throw dogrulama('Bu istasyonda düşülecek üretim girişi yok; sayıyı stok sorumlusu düzeltsin.', 'saglamAdet');
  // Son girişin fazlası yeniden girilir: lotun kendi girişinde bugünkü partisine, bölünmüş lotun üst lot girişinde üst lotun partisine (kalanı oradadır).
  const fazla = toplam - d.miktar;
  const son = secilen.at(-1);
  const fazlaPartisi = son?.ust === true ? son.partiId : d.partiId, ek = son?.kaliteDurumu === q ? girisinEki(son.aciklama) : '';
  if (son?.ust === true) await siraliKilitle(db, ...[d.partiId, ...new Set(secilen.map((h) => h.partiId))].map((partiId) => ({ malzemeId: d.malzemeId, konumId: d.konumId, partiId, statuId: d.statuId, kaliteDurumu: q })));
  let artanId: number | null = null;
  if (fazla > 0n) {
    artanId = await sorgular.hareketYaz(db, hareket({
      tur: 'giris', malzemeId: d.malzemeId, miktar: bindenMetin(fazla), kisiId, partiId: fazlaPartisi, partiSecimi: 'giris', hedefKonumId: d.konumId,
      hedefStatuId: d.statuId, hedefKaliteDurumu: q, girisKaynagi: 'uretim', uretimEmriId: d.uretimEmriId, aciklama: `${d.aciklama.slice(0, 200 - ek.length)}${ek}`,
    }));
    await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: fazlaPartisi, statuId: d.statuId, kaliteDurumu: q, fark: fazla });
  }
  for (const h of secilen) {
    // 4694 b: giriş lotun eski numarasındaysa parça önce oraya döner; geri alma girişin partisine yazılır, eski numarada stok kalmaz.
    const tasinan = h === son && h.ust ? binde(h.miktar) - fazla : binde(h.miktar);
    if (h.partiId !== d.partiId) await lotaDevret(db, kisiId, { ...d, statuId: d.statuId, kalite: q, kaynakParti: d.partiId, hedefParti: h.partiId, miktar: bindenMetin(tasinan), aciklama: d.aciklama });
    const geriAlmaId = await sorgular.hareketYaz(db, hareket({
      tur: 'geri_alma', malzemeId: d.malzemeId, miktar: h.miktar, kisiId, partiId: h.partiId, partiSecimi: 'kisi', kaynakKonumId: d.konumId,
      kaynakStatuId: d.statuId, kaynakKaliteDurumu: q, uretimEmriId: d.uretimEmriId, geriAlinanId: h.id, aciklama: d.aciklama,
    }));
    await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: h.partiId, statuId: d.statuId, kaliteDurumu: q, fark: -binde(h.miktar) });
    if (h === son && artanId !== null && q !== 'serbest') await artanGirisiBagla(db, { geriAlmaId, artanId, miktar: fazla });
  }
}

// Emrin bu istasyondan teslim edilen miktarı (yoldaki ve alınan); istasyonun konumu yoksa sıfır değil null: hiç teslim olmamıştır.
export async function istasyondanTeslimEdilen(db: Db, g: { uretimEmriId: number; istasyonId: number }): Promise<string | null> {
  const konumId = await sorgular.istasyonKonumu(db, g.istasyonId);
  return konumId === null ? null : bindenMetin(binde(await sorgular.konumdanTeslimEdilen(db, konumId, g.uretimEmriId)));
}
