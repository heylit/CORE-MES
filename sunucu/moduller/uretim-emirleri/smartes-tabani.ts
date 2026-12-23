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
// adımdır, adet hesaplanan farktır; adet > 0 olan 'yazilir' yazılmıştır.
export interface FasonOnuIstegi { uretimEmriId: number; isEmriId: number; istasyonId: number | null; adet: number; acilma: string; kisiId: number }
export type FasonOnuDurumu =
  // Girdisiz rota ya da stok izlemeyen ürün: ara adım parçası stokta tutulmaz, yazılacak yoktur.
  | { tur: 'stoksuz' }
  // Girişi yazılmış, geri alınmamış.
  | { tur: 'yazilmis' }
  | { tur: 'kurulamaz'; neden: string }
  // Fark eksi elle yazılan; 0 olabilir.
  | { tur: 'yazilir'; adet: number };
export type FasonOnuYazicisi = (db: Db, g: FasonOnuIstegi) => Promise<FasonOnuDurumu>;
let fasonOnuYazicisi: FasonOnuYazicisi | null = null;
export function fasonOnuYazicisiKaydet(c: FasonOnuYazicisi | null): void { fasonOnuYazicisi = c; }
const fasonOnuYaz: FasonOnuYazicisi = async (db, g) => (fasonOnuYazicisi === null ? { tur: 'stoksuz' } : fasonOnuYazicisi(db, g));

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
        // Bir kez: devir öncülün tabanı bu çağrıda yazılırken kurulur; önce açılmış emir kendiliğinden yazılmaz (devreye alma).
        const { fark, oncul } = fasonOnu;
        if (fasonOnu.yaziliyor && (fark === null || (fark > 0
          && (await fasonOnuYaz(db, { uretimEmriId: emirId, isEmriId: a.id, istasyonId: oncul.istasyonId, adet: fark, acilma: e.acilma, kisiId })).tur === 'kurulamaz'))) {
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
