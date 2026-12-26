import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { terminalOeeOkunur } from '#paylasilan/sozlesme/rapor.ts';
import type { RaporCevabi, RaporOlcusu, RaporSorgusu, TerminalOeeCevabi, TerminalOeeSorgusu } from '#paylasilan/sozlesme/rapor.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/zaman.ts';
import { hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { istasyonSayimAnlari } from '../uretim-emirleri/disari.ts';
import { calismaTakvimleri, gunlerinVardiyaTanimlari, vardiyaTanimlari } from '../vardiya/disari.ts';
import {
  aralikBirlestir, aralikKesisimi, olcuHesapla, ortalamayaGirenler, penceredekiDakika, penceredekiSayimlar, topla, vardiyadakiSayimlar, vardiyaPencereleri,
} from './kurallar.ts';
import type { Aralik, HamOlcu } from './kurallar.ts';
import { aralikMs, makineCalismasi, makineleriOku, makinePlani, sayimMs, tezgahDilimleri, tezgahlariOku } from './servis.ts';

const GUN_MS = 86_400_000;
const RED_ADI = 'Kalite reddi';
const NEDENSIZ = 'Nedeni girilmemiş';

// Süzülen vardiyanın aralıktaki pencereleri, her gün o günün saatleriyle. Vardiya bugünkü ya da aralıktaki adıyla bulunur, kimliğiyle izlenir:
// adı değişen ya da bugün kapatılan vardiyanın geçmişi de okunur.
async function vardiyaninPencereleri(db: Db, ad: string, gunBaslari: readonly number[], bas: number, bit: number): Promise<Aralik[]> {
  const gunler = await gunlerinVardiyaTanimlari(db, gunBaslari.map((g) => tesisGunu(g)));
  const adaylar = [...(await vardiyaTanimlari(db)), ...[...gunler.values()].flat()].filter((v) => v.aktif && v.ad === ad);
  if (adaylar.length === 0) throw dogrulama('Vardiya bulunamadı.', 'vardiya');
  const kimlikler = new Set(adaylar.map((v) => v.id));
  return aralikBirlestir(gunBaslari.flatMap((g) => gunler.get(tesisGunu(g))!
    .filter((v) => v.aktif && kimlikler.has(v.id)).flatMap((v) => vardiyaPencereleri(v, [g], bas, bit))));
}

// Raporlar (4717): oran, süre ve adet OEE ile aynı okumadan ve aynı kurallardan; aralık ve gün satırları tek okumada. Maliyet okunmaz.
export async function rapor(db: Db, kullanici: Kullanici, sorgu: RaporSorgusu, simdi = Date.now()): Promise<RaporCevabi> {
  // Gelmemiş saat planlı süreye girmez.
  const sinirlar = sorgu.sinirlar.map((s) => Math.min(s, simdi));
  const bas = sinirlar[0]!;
  const bit = sinirlar.at(-1)!;
  // Önceki gün de okunur: aralığa taşan gece vardiyası ve aralık başında biten vardiya (OE-17) ancak öyle görülür.
  const gunBaslari: number[] = [];
  for (let g = tesisGunBasi(tesisGunu(bas - GUN_MS)); g <= bit; g += GUN_MS) gunBaslari.push(g);
  const vardiya = sorgu.vardiya === undefined ? null : await vardiyaninPencereleri(db, sorgu.vardiya, gunBaslari, bas, bit);

  const okuma = await makineleriOku(db, kullanici, bas, bit);
  const merkezKodu = new Map(okuma.merkezler.map((m) => [m.id, m.kod]));
  const istasyonlar = okuma.istasyonListesi
    .filter((i) => (sorgu.isMerkezi === undefined || merkezKodu.get(i.isMerkeziId) === sorgu.isMerkezi) && (sorgu.istasyon === undefined || i.kod === sorgu.istasyon));
  const istasyonIdleri = new Set(istasyonlar.map((i) => i.id));
  const makineler = okuma.makineler.filter((m) => istasyonIdleri.has(m.istasyonId));
  const takvimler = await calismaTakvimleri(db, makineler.map((m) => ({ tur: 'makine' as const, id: m.id })), { baslangic: tesisGunu(bas - GUN_MS), bitis: tesisGunu(bit + GUN_MS) });
  const tezgahlar = await tezgahlariOku(db, makineler.map((m) => m.id), bas, bit);
  const kaynaklar = makineler.map((m) => {
    const tamPlan = makinePlani(takvimler.get(`makine:${m.id}`));
    const sayimlar = (okuma.sayimlar.get(m.id) ?? []).map(sayimMs);
    return {
      istasyonId: m.istasyonId, tamPlan,
      plan: tamPlan === null || vardiya === null ? tamPlan : aralikKesisimi(tamPlan, vardiya),
      kullanimlar: (okuma.kullanimlar.get(m.id) ?? []).map(aralikMs),
      tezgah: tezgahDilimleri(tezgahlar.get(m.id)),
      sayimlar: vardiya === null ? sayimlar : vardiyadakiSayimlar(tamPlan, vardiya, sayimlar),
    };
  });

  const istasyonSayimlari = await istasyonSayimAnlari(db, [...istasyonIdleri], new Date(bas).toISOString(), new Date(bit + 1).toISOString());
  const adetler = istasyonlar.map((i) => {
    const planlar = kaynaklar.flatMap((k) => (k.istasyonId === i.id && k.tamPlan !== null ? k.tamPlan : []));
    const plan = planlar.length === 0 ? null : aralikBirlestir(planlar);
    const hepsi = (istasyonSayimlari.get(i.id) ?? []).map((s) => ({ ...s, an: Date.parse(s.zaman) }));
    return { istasyonId: i.id, plan, sayimlar: vardiya === null ? hepsi : vardiyadakiSayimlar(plan, vardiya, hepsi) };
  });
  const penceredekiler = (b: number, s: number, istasyonId?: number) =>
    adetler.filter((a) => istasyonId === undefined || a.istasyonId === istasyonId).flatMap((a) => penceredekiSayimlar(a.plan, a.sayimlar, b, s));

  const olcu = (b: number, s: number, istasyonId?: number): RaporOlcusu => {
    const kirp = (l: readonly Aralik[]): Aralik[] => l.map((a) => ({ bas: Math.max(a.bas, b), bit: Math.min(a.bit, s) })).filter((a) => a.bit > a.bas);
    const hamlar = kaynaklar.filter((k) => istasyonId === undefined || k.istasyonId === istasyonId).map((k): HamOlcu => {
      const { ici, disi } = makineCalismasi(k.plan, kirp(k.kullanimlar), k.tezgah, k.sayimlar, b, s);
      return {
        vardiyaTanimli: k.tamPlan !== null,
        planliDk: k.plan === null ? null : penceredekiDakika(k.plan, b, s), takvimDk: (s - b) / 60_000, ...ici, vardiyaDisi: disi,
        kisiPayi: null, makineMaliyeti: null, iscilikMaliyeti: null,
      };
    });
    const o = olcuHesapla(topla(ortalamayaGirenler(hamlar)));
    const sayimlar = penceredekiler(b, s, istasyonId);
    const adet = (sagla: boolean) => sayimlar.reduce((t, x) => t + ((x.tur === 'saglam') === sagla ? x.adet : 0), 0);
    return {
      planliDk: o.planliDk, calismaDk: o.calismaDk, kullanilabilirlik: o.kullanilabilirlik, performans: o.performans, kalite: o.kalite, oee: o.oee,
      saglam: adet(true), hurda: adet(false), kararBekleyen: o.kararBekleyen,
    };
  };

  const nedenler = new Map((await hurdaNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]));
  const hurdalar = penceredekiler(bas, bit).filter((s) => s.tur !== 'saglam');
  const grupla = (ad: (s: (typeof hurdalar)[number]) => string) => {
    const toplam = new Map<string, number>();
    for (const s of hurdalar) toplam.set(ad(s), (toplam.get(ad(s)) ?? 0) + s.adet);
    return [...toplam].map(([a, adet]) => ({ ad: a, adet })).filter((x) => x.adet > 0).sort((x, y) => y.adet - x.adet || x.ad.localeCompare(y.ad, 'tr'));
  };
  return {
    tesis: olcu(bas, bit),
    vardiyasizMakineler: makineler.filter((_, i) => kaynaklar[i]!.tamPlan === null).map((m) => m.kod).sort((a, b) => a.localeCompare(b, 'tr')),
    gunler: sinirlar.slice(1).map((s, i) => olcu(sinirlar[i]!, s)),
    istasyonlar: istasyonlar.map((i) => ({ kod: i.kod, ...olcu(bas, bit, i.id) })),
    hurdaNedenleri: grupla((s) => (s.hurdaNedeniId === null ? RED_ADI : nedenler.get(s.hurdaNedeniId) ?? NEDENSIZ)),
    hurdaParcalari: grupla((s) => s.parcaAd),
  };
}

// Terminal kendi istasyonunun oranını hesaplamaz, rapordan okur. Kapsam dışındaki istasyon raporda hiç yoktur.
export async function terminalOeesi(db: Db, kullanici: Kullanici, sorgu: TerminalOeeSorgusu, simdi = Date.now()): Promise<TerminalOeeCevabi> {
  const bas = Date.parse(sorgu.baslangic);
  if (!terminalOeeOkunur(bas, simdi)) throw dogrulama('Vardiya başlangıcı geçersiz.', 'baslangic');
  const r = await rapor(db, kullanici, { sinirlar: [bas, Date.parse(sorgu.bitis)], istasyon: sorgu.istasyon }, simdi);
  const istasyon = r.istasyonlar[0];
  if (istasyon === undefined) throw bulunamadi('İstasyon bulunamadı.');
  const { kod: _kod, ...olcu } = istasyon;
  return { ...olcu, vardiyasiz: olcu.planliDk === null && r.vardiyasizMakineler.length > 0 };
}
