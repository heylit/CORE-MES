import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { isEmirleriDegistiBildir } from './emir-olaylari.ts';
import { siradakiIstasyonuYaz } from './is-emri-servis.ts';
import { fasonMu, kontrolAdimiMi } from './kurallar.ts';
import { smartesYazariyla } from './smartes-kaynagi.ts';
import { devirsizGosterimi, fasonOnuFarki, tabanlariTuret, tabanOnculu, type SmartesTabani } from './smartes-tabani-kurallar.ts';
import * as s from './sorgular.ts';
import * as g from './sorgular/gecmis-giris/sorgular.ts';

// 4531 D3c2: SmartES emrinin senkron açılışından önceki ilerlemesi (taban). Geçmiş giriş (3455-1) ile aynı yoldan yazılır: sayım kaynağı
// 'gecmis' (terminal çalışması yok, süre ve OEE görmez), olay verilmez (stoğa üretim girişi yazılmaz), adet akışı (sonraki adıma giren,
// kalan adet) olağan sürer. Açılıştan önce bitmiş ara adım tamam olur (son adım değil: bitiş emrin çıktısıdır, SmartES kaydıyla kapanır).

// Açılış devri: ara adımın açılıştan önce üretilip ardılına geçmemiş parçası stokta yoktur; ardılın SmartES sayımı onu tüketemezse sayım
// yazılmaz. Stok, ardılın tüketim planındaki taşınan kalemi (malzeme, statü, miktar) tüketmeden giriş olarak yazar. Stok bu modülü
// okuduğu için çözücü kablolamada bağlanır. false: devir kurulamadı (dallı emir), sayım yine yazılır.
export type AcilisDevriCozucusu = (db: Db, g: { uretimEmriId: number; isEmriId: number; istasyonId: number; adet: number; kisiId: number }) => Promise<boolean>;
let devirCozucusu: AcilisDevriCozucusu | null = null;
export function acilisDevriCozucusuKaydet(c: AcilisDevriCozucusu | null): void { devirCozucusu = c; }

// 4679: fason adımın önünde bekleyen parçanın devri; parça fason gidişinin alacağı parçadır ve öncülün istasyonuna girer. isEmriId fason
// adımdır, adet hesaplanan farktır. Alım ve onarım aynı çözücüyü kullanır; oku salt okunurdur, yazan adet > 0 olan 'yazilir'i yazar.
export interface FasonOnuIstegi {
  uretimEmriId: number; isEmriId: number; istasyonId: number | null; adet: number; acilma: string; gidisler: readonly { id: number; net: number }[];
}
export type FasonOnuDurumu =
  // Girdisiz rota ya da stok izlemeyen ürün: ara adım parçası stokta tutulmaz, yazılacak yoktur.
  | { tur: 'stoksuz' }
  // Girişi yazılmış, geri alınmamış.
  | { tur: 'yazilmis' }
  | { tur: 'kurulamaz'; neden: string }
  // adet: yazılacak (fark eksi elle yazılan; 0 olabilir). gidisEksigi: yazılmış fason gidişinin stoktan düşmemiş adedi.
  | {
    tur: 'yazilir'; adet: number; elle: number; emirsiz: string | null; gidisEksigi: number; miktar: string; birim: string | null; malzemeKod: string | null; malzemeAd: string | null;
    statuAd: string | null; konumAd: string;
  };
export type FasonOnuOkuyucusu = (db: Db, g: FasonOnuIstegi) => Promise<FasonOnuDurumu>;
export type FasonOnuYazicisi = (db: Db, g: FasonOnuIstegi & { kisiId: number }) => Promise<FasonOnuDurumu>;
let fasonOnuOkuyucusu: FasonOnuOkuyucusu | null = null;
let fasonOnuYazicisi: FasonOnuYazicisi | null = null;
export function fasonOnuOkuyucusuKaydet(c: FasonOnuOkuyucusu | null): void { fasonOnuOkuyucusu = c; }
export function fasonOnuYazicisiKaydet(c: FasonOnuYazicisi | null): void { fasonOnuYazicisi = c; }
export const fasonOnuDurumu: FasonOnuOkuyucusu = async (db, g) => (fasonOnuOkuyucusu === null ? { tur: 'stoksuz' } : fasonOnuOkuyucusu(db, g));
export const fasonOnuYaz: FasonOnuYazicisi = async (db, g) => (fasonOnuYazicisi === null ? { tur: 'stoksuz' } : fasonOnuYazicisi(db, g));

export async function smartesTabaniYaz(db: Db, kisiId: number, emirId: number, tabanlar: readonly SmartesTabani[]): Promise<{ devirsiz: number[] }> {
  const e = await s.ustEmirBul(db, emirId, true);
  if (e === null || e.acilisKaynagi !== 'smartes') throw cakisma('Taban yalnız SmartES emrine yazılır.');
  return smartesYazariyla(db, async () => {
    const adimlar = (await s.isEmirleriGetir(db, [emirId])).sort((a, b) => a.sira - b.sira);
    const taban = tabanlariTuret(adimlar, tabanlar, await s.bagsizAdimlar(db, emirId));
    const sonId = adimlar.at(-1)?.id;
    const devirsiz: number[] = [];
    let yazildi = false;
    for (const [i, a] of adimlar.entries()) {
      const fasonOnu = fasonOnuFarki(adimlar, i, taban);
      if (fasonOnu !== null) {
        // Bir kez: devir öncülün tabanı bu çağrıda yazılırken kurulur; önce açılmış emir kendiliğinden yazılmaz (açılış devri onarımı).
        const { fark, oncul } = fasonOnu;
        if (fasonOnu.yaziliyor && (fark === null || (fark > 0
          && (await fasonOnuYaz(db, { uretimEmriId: emirId, isEmriId: a.id, istasyonId: oncul.istasyonId, adet: fark, acilma: e.acilma, gidisler: [], kisiId })).tur === 'kurulamaz'))) {
          const gosterim = devirsizGosterimi(adimlar, i, tabanlar);
          if (gosterim !== null) devirsiz.push(gosterim);
        }
        continue;
      }
      const t = taban.get(a.id);
      if (t === undefined || !t.yaz || a.istasyonId === null || fasonMu(a) || kontrolAdimiMi(a)) continue;
      yazildi = true;
      if (t.taban > 0) await g.gecmisSayimEkle(db, { emirId, isEmriId: a.id, kisiId, istasyonId: a.istasyonId, tur: 'saglam', adet: t.taban, hurdaNedeniId: null });
      if (t.bitmis && t.taban > 0 && a.id !== sonId && a.durum === 'bekliyor') await g.adimiGecmisleBitir(db, a.id, t.taban, t.baslama, t.bitis);
      // Öncülün SmartES satırı (tabanı) yoksa devir hesaplanamaz: sessiz kalmasın, satır "devir-yok" eksiğiyle görünür.
      const oncAdim = tabanOnculu(adimlar, i);
      if (oncAdim === undefined) continue;
      const oncul = taban.get(oncAdim.id);
      if (oncul === undefined) { devirsiz.push(a.id); continue; }
      const fark = Math.max(0, oncul.taban - t.taban);
      if (fark > 0 && devirCozucusu !== null && !(await devirCozucusu(db, { uretimEmriId: emirId, isEmriId: a.id, istasyonId: a.istasyonId, adet: fark, kisiId }))) devirsiz.push(a.id);
    }
    if (yazildi) {
      await siradakiIstasyonuYaz(db, emirId);
      await g.emirSurumunuArtir(db, emirId);
      await isEmirleriDegistiBildir(db, { uretimEmriId: emirId, kisiId });
    }
    return { devirsiz };
  });
}

// 4679: açılış devri onarımının adayları: açık (planlı, başlamış) SmartES emrinin bitmemiş fason adımı, önünde açılıştan önce üretilmiş ve
// fason sonrasında sayılmamış parça. Fark yazılmış tabandan hesaplanır (bugünkü sayımdan değil). Farkı eksi olan aday da döner: taban
// tutarsızdır, yazılmaz ama görünür (Risk K3). Hesaplanamayan (tabanı eksik) adım gelmez. kilitle: yazan komutta emir kilitlenir.
export interface FasonOnuAdayi {
  uretimEmriId: number; emirNo: string; smartesNo: string | null; acilma: string; isEmriId: number; opNo: number; ad: string; oncekiOpNo: number; sonrakiOpNo: number | null; istasyonId: number | null;
  fark: number; onculTabani: number; fasonTabani: number; gidisler: { id: number; net: number }[];
}
export async function smartesFasonOnuAdaylari(
  db: Db, emirler: ReadonlyMap<number, readonly { isEmriId: number; taban: number }[]>, kilitle = false,
): Promise<FasonOnuAdayi[]> {
  if (kilitle) for (const id of [...emirler.keys()].sort((a, b) => a - b)) await s.ustEmirBul(db, id, true);
  const acik = await s.acikSmartesEmirleri(db, [...emirler.keys()]);
  if (acik.length === 0) return [];
  const idler = acik.map((e) => e.id);
  const adimlar = (await s.isEmirleriGetir(db, idler)).sort((a, b) => a.sira - b.sira);
  const bagsiz = await s.bagsizAdimIdleri(db, idler);
  const adaylar = acik.flatMap((e) => {
    const liste = adimlar.filter((x) => x.uretimEmriId === e.id);
    const tabanlar = (emirler.get(e.id) ?? []).map((t) => ({ ...t, yaz: false, bitmis: false, baslama: '', bitis: '' }));
    const taban = tabanlariTuret(liste, tabanlar, new Map(liste.filter((x) => bagsiz.has(x.id)).map((x) => [x.id, true])));
    return liste.flatMap((a, i): FasonOnuAdayi[] => {
      const f = fasonOnuFarki(liste, i, taban);
      if (f === null || f.fark === null || f.fark === 0 || f.onculTabani === null || f.fasonTabani === null || a.durum === 'tamam' || a.durum === 'iptal') return [];
      return [{
        uretimEmriId: e.id, emirNo: e.no, smartesNo: e.smartesNo, acilma: e.acilma, isEmriId: a.id, opNo: a.opNo, ad: a.ad, oncekiOpNo: f.oncul.opNo, sonrakiOpNo: liste.slice(i + 1).find((x) => !kontrolAdimiMi(x))?.opNo ?? null,
        istasyonId: f.oncul.istasyonId, fark: f.fark, onculTabani: f.onculTabani, fasonTabani: f.fasonTabani, gidisler: [],
      }];
    });
  });
  const hareketler = await s.fasonHareketleriGetir(db, adaylar.map((a) => a.isEmriId));
  return adaylar.map((a) => ({
    ...a, gidisler: hareketler.filter((h) => h.isEmriId === a.isEmriId && h.yon === 'gidis' && h.tersHareketId === null)
      .map((h) => ({ id: h.id, net: h.adet + hareketler.filter((t) => t.tersHareketId === h.id).reduce((n, t) => n + t.adet, 0) })),
  }));
}
