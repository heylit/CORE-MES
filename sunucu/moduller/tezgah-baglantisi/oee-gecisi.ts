import type { TezgahCalismaAraliklari, TezgahCalismaCozucusu } from '../oee/disari.ts';
import { durumCizgisi } from './deneme-kurallar.ts';
import type { Aralik, DurumOrnegi, Hal } from './deneme-kurallar.ts';
import { eskimeMs } from './kurallar.ts';
import { aralikSaniye } from './servis.ts';
import * as s from './sorgular.ts';

const iso = (a: Aralik): { baslangic: string; bitis: string } => ({ baslangic: new Date(a.bas).toISOString(), bitis: new Date(a.bit).toISOString() });

// 4400: OEE modülünün çözücüsü (kablolamayla bağlanır). Penceredeki geçiş aralıkları ve geçiş içinde tezgâhın 'çalışıyor' ile 'bağlantı yok'
// dilimleri. Durum çizgisi gölge OEE ve geçiş ölçütüyle aynıdır (planla kesilmez; vardiya kesimini OEE yapar); şu an kesik okuma eşikten
// sonra bağlantı yok sayılır. Eşlemesi kalmamış makinede
// tezgâh okunamaz: geçişin tamamı bağlantı yoktur, çalışma terminalden gelir. Yalnız okur.
export const tezgahCalismaAraliklari: TezgahCalismaCozucusu = async (db, makineIdleri, baslangic, bitis) => {
  const sonuc = new Map<number, TezgahCalismaAraliklari>();
  const bas = Date.parse(baslangic), bit = Date.parse(bitis);
  if (makineIdleri.length === 0 || !(bit > bas)) return sonuc;
  const gecisler = await s.oeeGecisleri(db, makineIdleri, new Date(bas), new Date(bit));
  if (gecisler.length === 0) return sonuc;
  const idler = [...new Set(gecisler.map((g) => g.makineId))];
  const cihazlar = new Map((await s.makineCihazlari(db, idler)).map((c) => [c.makineId, c.cihazAdi]));
  const adlar = [...new Set(cihazlar.values())];
  const ornekler = adlar.length === 0 ? [] : await s.durumOrnekleri(db, adlar, new Date(bas), new Date(bit));
  // Risk k1: okuma şu an kesikse son okumadan eşik sonrası bağlantı yoktur (şeritteki "eski okuma" ölçüsü); kesik geçmiş aralıklar
  // okuma yeniden gelince örneklenir (okumaBosluguYaz).
  const esik = eskimeMs(await aralikSaniye(db));
  const kesik = new Map((adlar.length === 0 ? [] : await s.sonOkumaAnlari(db, adlar))
    .flatMap((o) => (o.durum === 'baglanti-yok' ? [] : [[o.cihazAdi, Date.parse(o.okundu) + esik] as const])));
  const cihazOrnekleri = (ad: string): DurumOrnegi[] => {
    const l = ornekler.filter((o) => o.cihazAdi === ad).map((o) => ({ zaman: Date.parse(o.zaman), durum: o.durum as string }));
    const k = kesik.get(ad);
    return k === undefined || k >= bit ? l : [...l, { zaman: k, durum: 'baglanti-yok' }];
  };
  for (const id of idler) {
    const g = gecisler.filter((x) => x.makineId === id)
      .map((x) => ({ bas: Math.max(bas, Date.parse(x.baslangic)), bit: Math.min(bit, x.bitis === null ? bit : Date.parse(x.bitis)) }))
      .filter((a) => a.bit > a.bas);
    const ad = cihazlar.get(id);
    const cizgi = ad === undefined
      ? [{ bas, bit, hal: 'baglanti-yok' as const }]
      : durumCizgisi(cihazOrnekleri(ad), { bas, bit }, null);
    const dilimler = (hal: Hal) => g.flatMap((a) => cizgi.filter((p) => p.hal === hal).flatMap((p) => {
      const b = Math.max(a.bas, p.bas), e = Math.min(a.bit, p.bit);
      return e > b ? [{ bas: b, bit: e }] : [];
    }));
    sonuc.set(id, { gecisler: g.map(iso), calisma: dilimler('calisiyor').map(iso), kopuk: dilimler('baglanti-yok').map(iso) });
  }
  return sonuc;
};
