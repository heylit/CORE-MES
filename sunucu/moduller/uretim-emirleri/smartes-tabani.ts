import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { isEmirleriDegistiBildir } from './emir-olaylari.ts';
import { siradakiIstasyonuYaz } from './is-emri-servis.ts';
import { fasonMu, kontrolAdimiMi } from './kurallar.ts';
import { smartesYazariyla } from './smartes-kaynagi.ts';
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

export interface SmartesTabani {
  isEmriId: number;
  taban: number;
  // Henüz yazılmadıysa true; yazılmış adımın tabanı yalnız ardılının devri için verilir.
  yaz: boolean;
  // Açılıştan önce SmartES'te bitmiş (açılıştan sonra üretim yok).
  bitmis: boolean;
  baslama: string;
  bitis: string;
}

export async function smartesTabaniYaz(db: Db, kisiId: number, emirId: number, tabanlar: readonly SmartesTabani[]): Promise<{ devirsiz: number[] }> {
  const e = await s.ustEmirBul(db, emirId, true);
  if (e === null || e.acilisKaynagi !== 'smartes') throw cakisma('Taban yalnız SmartES emrine yazılır.');
  return smartesYazariyla(db, async () => {
    const adimlar = (await s.isEmirleriGetir(db, [emirId])).sort((a, b) => a.sira - b.sira);
    const taban = new Map(tabanlar.map((t) => [t.isEmriId, t]));
    // 4607 a: SmartES satırı olmayan adımın (CORE'da sayılır) tabanı türetilir: sonraki SmartES adımına geçen parça bu adımı geçmiştir,
    // taban = bu çağrıdaki sonraki SmartES adımlarının en büyük tabanı. Sonrasında SmartES adımı hiç yoksa (son adımlar CORE) taban 0'dır
    // (canlı sayımla ilerler, sayım yazılmaz) ama öncülün devri hesaplanır: açılıştan önce öncülü geçmiş parçalar CORE adımında tüketilir
    // (Risk D2b notu 2); devir öncülün tabanı yazılırken bir kez yapılır. Yalnız geçmiş sayım ve devir içindir; adım bitmiş sayılmaz.
    // Tabanı zaten yazılmış adıma ikinci kez yazılmaz (Risk D2b notu 1).
    const bagsiz = await s.bagsizAdimlar(db, emirId);
    for (const [i, a] of adimlar.entries()) {
      const gecmisVar = bagsiz.get(a.id);
      if (taban.has(a.id) || gecmisVar === undefined) continue;
      const sonra = adimlar.slice(i + 1);
      if (sonra.every((x) => bagsiz.has(x.id))) {
        const onc = adimlar.slice(0, i).filter((x) => x.kontrolDisi !== true).at(-1);
        const oncYaz = onc !== undefined && taban.get(onc.id)?.yaz === true;
        taban.set(a.id, { isEmriId: a.id, taban: 0, yaz: oncYaz, bitmis: false, baslama: '', bitis: '' });
        continue;
      }
      const sonrakiler = sonra.flatMap((x) => { const t = tabanlar.find((y) => y.isEmriId === x.id); return t === undefined ? [] : [t]; });
      if (sonrakiler.length === 0) continue;
      const enBuyuk = sonrakiler.reduce((m, t) => (t.taban > m.taban ? t : m));
      taban.set(a.id, { isEmriId: a.id, taban: enBuyuk.taban, yaz: !gecmisVar && sonrakiler.some((t) => t.yaz), bitmis: false, baslama: enBuyuk.baslama, bitis: enBuyuk.bitis });
    }
    const sonId = adimlar.at(-1)?.id;
    const devirsiz: number[] = [];
    let yazildi = false;
    for (const [i, a] of adimlar.entries()) {
      const t = taban.get(a.id);
      if (t === undefined || !t.yaz || a.istasyonId === null || fasonMu(a) || kontrolAdimiMi(a)) continue;
      yazildi = true;
      if (t.taban > 0) await g.gecmisSayimEkle(db, { emirId, isEmriId: a.id, kisiId, istasyonId: a.istasyonId, tur: 'saglam', adet: t.taban, hurdaNedeniId: null });
      if (t.bitmis && t.taban > 0 && a.id !== sonId && a.durum === 'bekliyor') await g.adimiGecmisleBitir(db, a.id, t.taban, t.baslama, t.bitis);
      // Öncül, stok planıyla aynı: bir önceki adım, kontrol dışı işaretli adım atlanır (SmartES emri dal ve öncül listesi taşımaz: rota
      // smartesEmriAc). Öncülün SmartES satırı (tabanı) yoksa devir hesaplanamaz: sessiz kalmasın, satır "devir-yok" eksiğiyle görünür.
      const oncAdim = adimlar.slice(0, i).filter((x) => x.kontrolDisi !== true).at(-1);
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
