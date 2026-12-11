import { describe, expect, it } from 'vitest';
import type { Perm } from '../cekirdek/tipler.ts';
import { IS_TURLERI } from '../hazirlik/kurallar.ts';
import type { OpType } from '../hazirlik/tipler.ts';
import { durusOnerisi, durusSorulur, tezgahCagrisiAcilir, EYLEMLER, eylemGorunur, gorunenEylemler, iyiDusReddi, sayimAdi, sayimArtiEtiketi, sayimArtiIletisi, sayimEksiAria, sayimEksiEtiketi, sayimEksiIletisi } from './eylemler.ts';
import { durumDugmeleri, durusOnerileri, isSekmeleri, mobilGorunumler } from './kurallar.ts';
import type { Is, KontrolTakvimi } from './tipler.ts';

// 3550 D, dilim 1: eylem kataloğu bugünkü kapılarla aynı görünürlüğü verir (Operator.tsx'in önceki `uretir` ve `duzeltir` kuralları). Değerler uydurmadır.

const TURLER = Object.keys(IS_TURLERI) as OpType[];
const ROLLER: Record<string, readonly Perm[]> = { operator: ['prod.run'], vardiya: ['prod.run', 'prod.fix'], duzeltici: ['prod.fix'], kalite: ['q.meas', 'q.decide'], yok: [] };
const izinli = (liste: readonly Perm[]) => (k: Perm) => liste.includes(k);

// Eski kural: prod.run -> durum, sayım, toplu, hatalı; prod.fix -> eksi ve sayım düzelt; önizlemede hiçbiri.
const ESKI = (liste: readonly Perm[], onizleme: boolean): string[] => {
  const uretir = !onizleme && liste.includes('prod.run'), duzeltir = !onizleme && liste.includes('prod.fix');
  return [...(uretir ? ['durum', 'sayim-arti', 'toplu', 'hatali'] : []), ...(duzeltir ? ['sayim-eksi', 'sayim-duzelt'] : [])];
};

describe('eylem kataloğu', () => {
  it('her tür ve rol için görünen eylemler bugünkü kapılarla aynıdır', () => {
    for (const tur of TURLER) for (const [rol, liste] of Object.entries(ROLLER)) for (const onizleme of [false, true]) {
      expect([...gorunenEylemler(tur, izinli(liste), onizleme)].sort(), `${tur} ${rol} ${String(onizleme)}`).toEqual(ESKI(liste, onizleme).sort());
    }
  });
  it('katalogda her eylem bir kez geçer ve bilinmeyen eylem görünmez', () => {
    expect(new Set(EYLEMLER.map((e) => e.id)).size).toBe(EYLEMLER.length);
    expect(eylemGorunur('yok' as never, 'cnc', () => true)).toBe(false);
  });
  it('durum düğmeleri izne bağlı tek eylemdir; düğme listesi durumdan gelir', () => {
    for (const durum of ['queued', 'setup', 'running', 'paused', 'stopped', 'done']) expect(durumDugmeleri(durum).length).toBeGreaterThan(0);
    expect(eylemGorunur('durum', 'depo', izinli(['prod.run']))).toBe(true);
    expect(eylemGorunur('durum', 'depo', izinli(['q.meas']))).toBe(false);
  });
  it('sayım tuşunun adı türden gelir; talaşlı ve tesviyede bugünkü İyi +1 kalır', () => {
    expect(sayimArtiEtiketi('cnc')).toBe('İyi +1');
    expect(sayimArtiEtiketi('tesviye')).toBe('İyi +1');
    expect(sayimArtiEtiketi('depo')).toBe('Toplanan +1');
    expect(sayimArtiEtiketi('mark')).toBe('Markalanan +1');
    expect(sayimArtiEtiketi('montaj')).toBe('Monte edilen +1');
    expect(sayimArtiIletisi('cnc', '35')).toBe('İyi parça +1 · 35');
    expect(sayimArtiIletisi('depo', '35')).toBe('Toplanan +1 · 35');
  });
});

describe('eksi tuşu ve sayım adı', () => {
  it('sayım adı tür tablosundan gelir; eksi tuşu artı tuşuyla aynı adı taşır', () => {
    for (const tur of TURLER) {
      expect(sayimAdi(tur)).toBe(IS_TURLERI[tur].cnt);
      expect(sayimArtiEtiketi(tur).replace(' +1', '').replace('İyi', 'İyi parça')).toBe(sayimAdi(tur));
      expect(sayimEksiEtiketi(tur).replace(' −1', '').replace('İyi', 'İyi parça')).toBe(sayimAdi(tur));
    }
    expect(sayimEksiEtiketi('cnc')).toBe('İyi −1');
    expect(sayimEksiAria('cnc')).toBe('İyi parça eksi bir');
    expect(sayimEksiIletisi('cnc', '33')).toBe('İyi parça −1 · 33');
    expect(sayimEksiEtiketi('depo')).toBe('Toplanan −1');
    expect(sayimEksiAria('depo')).toBe('Toplanan eksi bir');
  });
});

describe('tezgâh şeridinden N düş (4399)', () => {
  it('kabul adımında ve iyi sayı N\'den azken düşmez, nedeni söylenir; sıfır düşmez', () => {
    expect(iyiDusReddi({ kabulAdimi: false, iyi: 15, adet: 3 })).toBeNull();
    expect(iyiDusReddi({ kabulAdimi: false, iyi: 3, adet: 3 })).toBeNull();
    expect(iyiDusReddi({ kabulAdimi: false, iyi: 2, adet: 3 })).toBe('Terminalde 2 iyi parça var · 3 düşülemez');
    expect(iyiDusReddi({ kabulAdimi: true, iyi: 15, adet: 3 })).toBe('Kabul adımında tezgâh farkı düşülmez');
    expect(iyiDusReddi({ kabulAdimi: false, iyi: 15, adet: 0 })).toBe('Düşülecek adet yok');
  });
});

describe('tezgâh duruşu sorusu (4398)', () => {
  it('D2 amir çağrısı: tablette, otomatik çağrı açıkken, açık çağrı yokken ve bu duruş için ilk kez açılır', () => {
    const g = { onizleme: false, otomatik: true, acikCagri: false, tablet: true, anahtar: 'ORN-M-1|t1', acilmislar: [null, undefined] };
    expect(tezgahCagrisiAcilir(g)).toBe(true);
    expect(tezgahCagrisiAcilir({ ...g, acilmislar: ['ORN-M-1|t0', null] })).toBe(true);
    expect(tezgahCagrisiAcilir({ ...g, acilmislar: ['ORN-M-1|t1', null] })).toBe(false);
    expect(tezgahCagrisiAcilir({ ...g, acilmislar: [null, 'ORN-M-1|t1'] })).toBe(false);
    expect(tezgahCagrisiAcilir({ ...g, onizleme: true })).toBe(false);
    expect(tezgahCagrisiAcilir({ ...g, otomatik: false })).toBe(false);
    expect(tezgahCagrisiAcilir({ ...g, acikCagri: true })).toBe(false);
    expect(tezgahCagrisiAcilir({ ...g, tablet: false })).toBe(false);
  });
  it('alarmda öneri D-02; molayı ve son nedeni ezer, takvimdeki planlı duruş, kalite ve takım önüne geçer; alarmsız terminalin ilk önerisi', () => {
    const mola = { code: 'D-08', why: 'Mola saati' };
    const son = { code: 'D-06', why: 'Son duruş nedeni' };
    expect(durusOnerisi([mola, son], true)).toBe('D-02');
    expect(durusOnerisi([], true)).toBe('D-02');
    expect(durusOnerisi([mola, son], false)).toBe('D-08');
    expect(durusOnerisi([], false)).toBeNull();
    expect(durusOnerisi([mola, { code: 'D-04', why: 'ORN takım ömrü: 1 parça kaldı' }], true)).toBe('D-04');
    expect(durusOnerisi([{ code: 'D-05', why: 'Bekleyen kalite kontrolü var' }], true)).toBe('D-05');
    // Takvim önerisinin metni terminalin kendi öneri listesinden gelir (metin değişirse bu test kırılır).
    const planli = durusOnerileri({
      o: { pkg: null, meas: {}, good: 0, target: 10, toolsAt: {} } as unknown as Is, D: { due: [] } as unknown as KontrolTakvimi, takimlar: [],
      planliDurus: { reason: 'D-07', title: 'ORN bakım' }, molada: true, sonDurusNedeni: null, siradaki: null,
    });
    expect(durusOnerisi(planli, true)).toBe('D-07');
  });
  const g = { uretir: true, smartesIs: false, durum: 'running', nedensizDurdu: false };
  it('çalışan işte ve nedensiz durmuş işte sorulur', () => {
    expect(durusSorulur(g)).toBe(true);
    expect(durusSorulur({ ...g, durum: 'stopped', nedensizDurdu: true })).toBe(true);
  });
  it('SmartES işinde, üretim izni yokken, nedenli duruşta, duraklatmada ve hazırlıkta sorulmaz', () => {
    expect(durusSorulur({ ...g, smartesIs: true })).toBe(false);
    expect(durusSorulur({ ...g, uretir: false })).toBe(false);
    expect(durusSorulur({ ...g, durum: 'stopped' })).toBe(false);
    expect(durusSorulur({ ...g, durum: 'paused', nedensizDurdu: true })).toBe(false);
    expect(durusSorulur({ ...g, durum: 'setup' })).toBe(false);
  });
});

describe('sabit sekme sırası', () => {
  const BOS: KontrolTakvimi = { due: [], next: null, who: {}, why: {} };
  const o = { pkg: { plan: [{ id: 1 }], files: [{}], steps: [] } } as unknown as Is;
  const ids = (l: { id: string }[]) => l.map((x) => x.id);
  it('telefonda İşler üretimin yanında, Analiz her türde vardır; tür paneli yalnız araya girer', () => {
    expect(ids(mobilGorunumler(o, false, false, 'P', 'gauge', BOS, 0, true))).toEqual(['prod', 'queue', 'draw', 'steps', 'ana']);
    expect(ids(mobilGorunumler(o, false, true, 'P', 'gauge', BOS, 0, true))).toEqual(['prod', 'queue', 'st', 'draw', 'steps', 'ana']);
    expect(ids(mobilGorunumler(o, true, true, 'P', 'gauge', BOS, 0, true))).toEqual(['ozet', 'prod', 'queue', 'st', 'draw', 'steps', 'ana']);
  });
  it('genişte sıra tür paneli, Resim, Adımlar, İşler, Analiz; Talimatlar Adımlar öncesine eklenir', () => {
    expect(ids(isSekmeleri(o, true, 'P', 'gauge', BOS, false, 2))).toEqual(['st', 'draw', 'steps', 'isler', 'ana']);
    expect(ids(isSekmeleri(o, false, 'P', 'gauge', BOS, false, 2))).toEqual(['draw', 'steps', 'isler', 'ana']);
  });
});
