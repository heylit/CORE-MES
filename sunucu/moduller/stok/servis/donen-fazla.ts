import type { Db } from '#cekirdek/db.ts';
import { emirlerinKatildigi, emrinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { art, donenHavuzu, donenParcayiAl, enAz } from './donen-parca.ts';
import { FASON_KALITELERI } from './fason-payi.ts';
import { bakiyeDegistir, hareket } from './ortak.ts';
import { artanGirisiBagla } from './tutan.ts';

// 5255: dönen parça bitmişken sayılan son adım yeni ürün yazar. Ailede fazla sayım düzeltilince (sağlam ya da hurda azalınca) dönen parça boşa çıkar:
// yazılmış yeni giriş kalkar, yerine o parça geçer. Aile kilidini çağıran almıştır (donenAilesiniKilitle). Önce işin kendi girişi, sonra hatalı kollarınınki, sonra kardeşlerinki, son yazılan önce.
// En çok bosalan kadar değişir; kardeşin sayımı ve ayrılanı değişmez. Yeni girişin parçası istasyondan çıkmışsa giriş kalır, uyarılır.
const sartlisi = (l: readonly { miktar: string; kaliteDurumu: string }[]): bigint => l.reduce((t, b) => (b.kaliteDurumu === 'sartli' ? t + binde(b.miktar) : t), 0n);
export interface FazlaGiris { malzemeId: number; uretimEmriId: number; kisiId: number }

export async function fazlaGirisleriKaldir(db: Db, f: FazlaGiris, bosalan: bigint): Promise<{ uyari: string | null }> {
  if (bosalan <= 0n) return { uyari: null };
  const benim = [f.uretimEmriId, ...await emrinBirlesmisKollari(db, f.uretimEmriId)];
  const ailesi = await donenHavuzu(db, { malzemeId: f.malzemeId, uretimEmriId: f.uretimEmriId, emirler: benim });
  if (ailesi === null) return { uyari: null };
  const uyeler = ailesi.uyeler.map((u) => u.id);
  const hatalisiMi = (id: number): boolean => { for (let k = ailesi.aile.hatalisi(id); k !== null; k = ailesi.aile.hatalisi(k)) if (benim.includes(k)) return true; return false; };
  const sira = (id: number): number => (benim.includes(id) ? 0 : hatalisiMi(id) ? 1 : 2);
  const girisler = await sorgular.sayimGirisSatirlari(db, f.malzemeId, uyeler);
  if (girisler.length === 0) return { uyari: null };
  await sorgular.lotSatirlariniKilitle(db, f.malzemeId, uyeler);
  const katildigi = await emirlerinKatildigi(db, uyeler);
  let kalan = bosalan, cikmis = 0n, sartli = 0n;
  for (const g of girisler.sort((a, b) => sira(a.uretimEmriId) - sira(b.uretimEmriId))) {
    if (kalan <= 0n) break;
    const emir = katildigi.get(g.uretimEmriId)?.emirId ?? g.uretimEmriId;
    const emirler = [emir, ...await emrinBirlesmisKollari(db, emir)];
    const havuz = await donenHavuzu(db, { malzemeId: f.malzemeId, uretimEmriId: emir, emirler });
    const fazla = enAz(kalan, binde(g.miktar), havuz?.sayilmamis ?? 0n);
    if (fazla <= 0n) continue;
    const duran = async () => sorgular.konumdakiParcaBakiyeleri(db, g.konumId, f.malzemeId, g.statuId, FASON_KALITELERI);
    const onceki = await duran();
    const satir = onceki.find((b) => b.partiId === g.partiId && b.kaliteDurumu === g.kaliteDurumu);
    const net = (await sorgular.emirlerinYerdekiNetleri(db, f.malzemeId, g.konumId, [g.uretimEmriId])).find((n) => n.partiId === g.partiId)?.net ?? '0';
    const degisen = enAz(fazla, art(binde(satir?.miktar ?? '0') - binde(satir?.ayrilan ?? '0')), art(binde(net)));
    cikmis += fazla - degisen;
    if (degisen === 0n) continue;
    await girisiDus(db, f, g, degisen);
    const saglam = havuz!.uyeler.find((u) => u.id === emir)?.saglam ?? 0n;
    await donenParcayiAl(db, f.kisiId, {
      malzemeId: f.malzemeId, konumId: g.konumId, uretimEmriId: emir, statuId: g.statuId, kalite: g.kaliteDurumu, aciklama: g.aciklama, emirler, isEmriId: null, bekletenKarar: null, onceki: art(saglam - degisen),
    }, degisen, 0n);
    sartli += enAz(degisen, art(sartlisi(await duran()) - sartlisi(onceki)));
    kalan -= degisen;
  }
  const kalanFazla = enAz(kalan, cikmis);
  const uyarilar = [
    ...(kalanFazla > 0n ? [`${bindenMetin(kalanFazla)} parça stokta fazla kaldı: başka partinin fazladan yazılan parçası istasyondan çıkmış. Stok sorumlusu düzeltsin.`] : []),
    ...(sartli > 0n ? [`${bindenMetin(sartli)} şartlı parça, serbest sayılan parçanın yerine geçti.`] : []),
  ];
  return { uyari: uyarilar.length === 0 ? null : uyarilar.join(' ') };
}

// Girişin bir bölümü kalkıyorsa kalanı aynı yere yeniden girilir (uretimGirisiniDus'taki gibi).
async function girisiDus(db: Db, f: FazlaGiris, g: sorgular.SayimGirisi, miktar: bigint): Promise<void> {
  const ortak = { malzemeId: f.malzemeId, kisiId: f.kisiId, partiId: g.partiId, uretimEmriId: g.uretimEmriId, aciklama: g.aciklama };
  const artan = binde(g.miktar) - miktar;
  let artanId: number | null = null;
  if (artan > 0n) {
    artanId = await sorgular.hareketYaz(db, hareket({
      ...ortak, tur: 'giris', miktar: bindenMetin(artan), partiSecimi: 'giris', hedefKonumId: g.konumId, hedefStatuId: g.statuId, hedefKaliteDurumu: g.kaliteDurumu, girisKaynagi: 'uretim',
    }));
  }
  const geriAlmaId = await sorgular.hareketYaz(db, hareket({
    ...ortak, tur: 'geri_alma', miktar: g.miktar, partiSecimi: 'kisi', kaynakKonumId: g.konumId, kaynakStatuId: g.statuId, kaynakKaliteDurumu: g.kaliteDurumu, geriAlinanId: g.id,
  }));
  await bakiyeDegistir(db, { malzemeId: f.malzemeId, konumId: g.konumId, partiId: g.partiId, statuId: g.statuId, kaliteDurumu: g.kaliteDurumu, fark: -miktar });
  if (artanId !== null && g.kaliteDurumu !== 'serbest') await artanGirisiBagla(db, { geriAlmaId, artanId, miktar: artan });
}
