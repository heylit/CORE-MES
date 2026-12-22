import type { Db } from '#cekirdek/db.ts';
import { istasyonGetir } from '../../istasyonlar/disari.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { type FasonOnuDurumu, type FasonOnuIstegi, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { adetMiktari, binde, bindenMetin, tasinanAdet } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { type YariParca, fasonYariParcasi } from './dis-akis.ts';
import { bakiyeDegistir, hareket, korumali, uretimPartisi } from './ortak.ts';
import { istasyonKonumuBul } from './teslim.ts';
import { adimBilgisi, dalliTasima, statuler, tasinanStatusu } from './uretim.ts';

// 4679: SmartES emrinin açılıştan önce üretilip fason önünde kalmış parçası. Parça, fason gidişinin alacağı parçanın kendisidir (malzeme,
// önceki adımın çıktısı statüsü, miktar); emrin partisiyle önceki adımın istasyonuna serbest girer. Alım ve onarım aynı hesabı kullanır.
const DEVIR_BIRLESME = 'Birden çok öncüllü adımda devir kurulmaz.';
const DEVIR_ISTASYONSUZ = 'Önceki adımın istasyonu yok; parçanın gireceği yer belli değil.';

async function hesapla(db: Db, g: FasonOnuIstegi): Promise<{ durum: FasonOnuDurumu; parca: YariParca | null }> {
  const yalniz = (durum: FasonOnuDurumu) => ({ durum, parca: null });
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  if (!emir || emir.malzemeNo === null) return yalniz({ tur: 'stoksuz' });
  const urunNo = emir.malzemeNo;
  const urun = await malzemeOzeti(db, urunNo);
  if (!urun || (urun.tur !== 'mamul' && urun.tur !== 'yarimamul')) return yalniz({ tur: 'stoksuz' });
  const bilgi = await adimBilgisi(db, g.isEmriId);
  if (bilgi === null) return yalniz({ tur: 'stoksuz' });
  if ((await dalliTasima(db, urunNo, bilgi, g.uretimEmriId))?.kaynak.tur === 'birlesme') return yalniz({ tur: 'kurulamaz', neden: DEVIR_BIRLESME });
  const parca = await fasonYariParcasi(db, g.uretimEmriId, urunNo, g.isEmriId);
  if (parca === null) return yalniz({ tur: 'stoksuz' });
  if (await sorgular.fasonOnuGirisiVarMi(db, g.isEmriId)) return yalniz({ tur: 'yazilmis' });
  const istasyon = g.istasyonId === null ? null : await istasyonGetir(db, g.istasyonId);
  // Pasif istasyonun stok konumu hiç açılmamışsa giriş yazılamaz.
  if (g.istasyonId === null || istasyon === null || (!istasyon.aktif && (await sorgular.istasyonKonumu(db, g.istasyonId)) === null)) return yalniz({ tur: 'kurulamaz', neden: DEVIR_ISTASYONSUZ });
  // Okumada statü satırı henüz açılmamışsa o statüde elle yazılmış parça da yoktur; statüsüz stok onun yerine sayılmaz.
  const oncekiOp = bilgi.oncekiOpNolari.at(-1);
  const acilmamis = parca.statuId === null && !parca.emirPartisi && oncekiOp !== undefined && tasinanStatusu !== null
    && (await tasinanStatusu(db, { malzemeNo: urunNo, opNo: oncekiOp, uretimEmriId: g.uretimEmriId })) === 'acilmamis';
  const elle = acilmamis ? { emirli: '0', emirsiz: '0' } : await sorgular.elleStatuNeti(db, { malzemeId: parca.malzemeId, statuId: parca.statuId, uretimEmriId: g.uretimEmriId, acilma: g.acilma });
  const elleAdet = binde(elle.emirli) > 0n ? tasinanAdet(binde(elle.emirli), g.adet, parca.birim) : 0;
  const adet = g.adet - elleAdet;
  const gidisler = g.gidisler.filter((x) => x.net > 0);
  const giden = gidisler.reduce((n, x) => n + x.net, 0);
  const tasinan = giden === 0 ? 0 : tasinanAdet(binde(await sorgular.gidislerinTasidigi(db, { uretimEmriId: g.uretimEmriId, malzemeId: parca.malzemeId, gidisler: gidisler.map((x) => x.id) })), giden, parca.birim);
  const malzeme = parca.malzemeId === urunNo ? urun : await malzemeOzeti(db, parca.malzemeId);
  return { parca, durum: {
    tur: 'yazilir', adet, elle: elleAdet, emirsiz: parca.statuId !== null && binde(elle.emirsiz) > 0n ? bindenMetin(binde(elle.emirsiz)) : null, gidisEksigi: giden - tasinan,
    miktar: bindenMetin(adetMiktari(BigInt(adet) * 1000n, parca.birim)), birim: malzeme?.birim ?? null, malzemeKod: malzeme?.kod ?? null, malzemeAd: malzeme?.ad ?? null,
    statuAd: parca.statuId === null ? null : (await statuler(db)).statuler.find((x) => x.id === parca.statuId)?.ad ?? null, konumAd: istasyon.ad,
  } };
}

export const smartesFasonOnuDurumu = async (db: Db, g: FasonOnuIstegi): Promise<FasonOnuDurumu> => (await hesapla(db, g)).durum;

// Girişi yazar; dönen durum yazmadan önceki hesaptır ('yazilir' ve adet > 0 ise yazıldı). Çağıran emri kilitler: ikinci yazan girişi
// görür. Akış adı verilmez: giriş Stok Merkezi'nden geri alınabilir, geri alınan onarım listesine döner. Maliyet ve sarf yoktur; malzeme
// fişine (Logo) bağlanmaz.
export async function smartesFasonOnuYaz(db: Db, g: FasonOnuIstegi & { kisiId: number }): Promise<FasonOnuDurumu> {
  const { durum: d, parca: p } = await hesapla(db, g);
  if (d.tur !== 'yazilir' || d.adet <= 0 || p === null || g.istasyonId === null) return d;
  const konumId = await istasyonKonumuBul(db, g.istasyonId, 'istasyonId');
  const [emir, bilgi] = [await uretimEmriOzeti(db, g.uretimEmriId), await adimBilgisi(db, g.isEmriId)];
  await korumali(async () => {
    const partiId = await uretimPartisi(db, { malzemeId: p.malzemeId, uretimEmriId: g.uretimEmriId, refakatPartisiId: null, kisiId: g.kisiId });
    await sorgular.hareketYaz(db, hareket({
      tur: 'giris', malzemeId: p.malzemeId, miktar: d.miktar, kisiId: g.kisiId, partiId, partiSecimi: 'giris', hedefKonumId: konumId, hedefStatuId: p.statuId, hedefKaliteDurumu: 'serbest',
      girisKaynagi: 'uretim', uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, malzemeFissiz: true,
      aciklama: `${sorgular.SMARTES_DEVRI} · emir ${emir?.emirNo ?? String(g.uretimEmriId)} · OP ${String(bilgi?.opNo ?? '')} önü`,
    }));
    await bakiyeDegistir(db, { malzemeId: p.malzemeId, konumId, partiId, statuId: p.statuId, kaliteDurumu: 'serbest', fark: binde(d.miktar) });
  });
  return d;
}
