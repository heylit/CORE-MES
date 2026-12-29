import { describe, expect, it } from 'vitest';
import type { TerminalOeeCevabi } from '#paylasilan/sozlesme/rapor.ts';
import { HAZIRLIK_DURDU } from '../../../../../../arkon/web/src/data/biten-is.ts';
import type { AnlikVardiya } from '../cekirdek/vardiya.ts';
import {
  bagsizNumuneBildirimi, numuneGonderildiBildirimi, numuneYoluGorevi, okutulanNumuneler,
  bekletmeGorevi, bekletmeNotu, bitirmeEksigi, bitisOzeti, siradakiGorev, tmiIlkParcaGerekli,
  cagriTonu, cubukDugmeleri, durumDugmeleri, sabitDugmeler, numuneAraligi, durusOnerileri, molaNedeni, hurdaUyarisi, kalanSure, kaliteIstasyonuNumuneleri, kontrolTakvimi, lotKarariEksigi, lotKarariOku, lotSayisi, tonDurumu, sunucuOraniniYaz, hedefsizlikNedeni, vardiyaHesabi, vardiyaOzeti, type VardiyaOzetGirdisi,
  uzakKendiligindenAcilir, sekmeKarari,
  acilisIsSirasi, acilistaKisininIsi, isBasladiMi, basladiIletisi, sahaDevriIletisi,
  numuneBildirimi, bildirimGorevi, pencereBildirimleri, hazirlikMetni, hazirlikYarimdanAz,
  gorunumSekmesi, isAdimlari, telefonSekmeleri, acilirSekmeAdi, vardiyaKalaniMetni,
} from './kurallar.ts';
import type { Is, KontrolTakvimi } from './tipler.ts';
import { bildirimAdedi, gecerliIletiler, rozetYazisi, tekilIletiler, vardiyaHedefi, vardiyaHedefiMetni, vardiyaHedefiSatiri, vardiyaBasiKayittan, sunucuIsEmriId, olcumuGeriAl, devirBasligi, devirNotuAnahtari, gosterilecekDevir, yuzenBildirimVarMi, yuzenKimligi, yuzenler, yuzenSureliMi } from './kurallar.ts';

// Operatör ekranının yeni yazılan saf hesapları. Değerler uydurmadır.

const BOS: KontrolTakvimi = { due: [], next: null, who: {}, why: {} };
const is = (ek: Partial<Is> = {}): Is => ({ no: 'IE-1', part: 'Deneme', op: 'Op 10', due: '—', urgent: false, target: 100, cycle: 30, state: 'running', good: 0, scrap: 0, meas: {}, pins: [], ...ek } as Is);
const VARDIYA: AnlikVardiya = { s: 0, e: 8 * 3600e3, name: 'A', breaks: [], label: 'Vardiya A', tanimsiz: false };
const ortam = { planliMi: () => false, durusPencereleri: () => [] };
const girdi: VardiyaOzetGirdisi = { kisi: 'Deneme Operator', istasyon: 'IST-1', cevrim: 30, olcumUygun: 2, olcumRed: 1, cagriSureleri: [], cagriAcik: false, nedenAdi: (k) => k };

describe('A1 operatör kuralları', () => {
  it('durum düğmeleri (2000 b, 4649 a): Durdur dokunuşla neden sorar, Bitir basılı tutulur, nedensiz Duraklat hiçbir durumda yok, her durumda bir ana düğme vardır', () => {
    for (const d of ['queued', 'setup', 'running', 'paused', 'stopped', 'done']) {
      const l = durumDugmeleri(d);
      expect(l.filter((x) => x.ana).length).toBe(1);
      for (const x of l) expect(!!x.tut).toBe(x.eylem === 'finish');
      expect(l.some((x) => x.eylem === 'pause')).toBe(false);
    }
    expect(durumDugmeleri('running').map((x) => x.eylem)).toEqual(['stop', 'finish']);
    // 4649 1a: duraklatılmış eski iş bir kez Devam Et ile sürer; yeniden duraklatılamaz.
    expect(durumDugmeleri('paused').map((x) => x.eylem)).toEqual(['resume', 'finish']);
    expect(durumDugmeleri('running').find((x) => x.ana)?.eylem).toBe('stop');
  });

  it('ton ve çağrı renkleri tasarımdaki durum adlarına düşer', () => {
    expect(['run', 'hold', 'stop', 'done', 'hazard', 'idle'].map((t) => tonDurumu(t as 'run'))).toEqual(['calisiyor', 'durakli', 'durdu', 'bitti', 'ayar', 'sirada']);
    expect(['bakim', 'kalite', 'malzeme', 'amir', 'ayarci', 'yok'].map(cagriTonu)).toEqual(['stop', 'done', 'hold', 'hazard', 'idle', 'idle']);
  });

  it('duruş önerileri: takvimdeki planlı duruş başa gelir', () => {
    const l = durusOnerileri({
      o: is({ good: 95, toolsAt: { t: 0 } }), D: BOS, takimlar: [{ id: 't', name: 'T1', life: 100 }], planliDurus: { reason: 'P-01', title: 'Bakım' }, molada: true,
      sonDurusNedeni: 'D-02', siradaki: is({ no: 'IE-2', hazirlik: { x: 0, y: 4 } }),
    });
    expect(l.map((x) => x.code)).toEqual(['P-01', 'D-04', 'D-09', 'D-02', 'D-01']);
    expect(durusOnerileri({ o: is(), D: BOS, takimlar: [], planliDurus: null, molada: false, sonDurusNedeni: null, siradaki: null })).toEqual([]);
  });

  it('5355: molada Yemek Molası önerilir, Bakım önerilmez; listede anahtar varsa numaraya bakılmaz', () => {
    const oner = (nedenler: { code: string; k?: string | null }[]) => durusOnerileri({
      o: is(), D: BOS, takimlar: [], planliDurus: null, molada: true, molaKodu: molaNedeni(nedenler), sonDurusNedeni: null, siradaki: null,
    }).map((x) => x.code);
    expect(oner([{ code: 'D-08' }, { code: 'D-09' }])).toEqual(['D-09']);
    expect(oner([{ code: 'D-09', k: 'bakim' }, { code: 'D-31', k: 'mola' }])).toEqual(['D-31']);
    expect(oner([{ code: 'D-09', k: 'bakim' }])).toEqual([]);
  });

  it('hurda uyarısı oran sınırında, yoksa son 20 parçada üç hurdada', () => {
    expect(hurdaUyarisi(is({ good: 18, scrap: 1 }), { scrapPct: 10, scrapMin: 20 }, [])).toEqual({ tur: 'oran', oran: 10 });
    expect(hurdaUyarisi(is({ good: 18, scrap: 0 }), { scrapPct: 10, scrapMin: 20 }, [])).toBeNull();
    expect(hurdaUyarisi(is({ good: 50, scrap: 2 }), { scrapPct: 0, scrapMin: 0 }, [40, 45])).toBeNull();
    expect(hurdaUyarisi(is({ good: 50, scrap: 2 }), { scrapPct: 0, scrapMin: 0 }, [31, 40, 45])).toEqual({ tur: 'artis', adet: 3 });
  });

  it('vardiya özeti kayıt yokken sıfır uydurmaz; tanımsız vardiyada OEE yazmaz', () => {
    const bos = vardiyaHesabi({ ev: [], cn: [], sh: VARDIYA }, 3600e3, ortam);
    const oz = vardiyaOzeti(bos, girdi);
    expect(oz.headline).toBe('Bu vardiyada henüz üretim kaydı yok.');
    expect(oz.best).toBe('—');
    expect(bos.expected).toBeNull();
    expect(vardiyaOzeti(vardiyaHesabi({ ev: [], cn: [], sh: { ...VARDIYA, tanimsiz: true } }, 3600e3, ortam), girdi).headline).toBe('Vardiya tanımsız; OEE hesaplanmadı.');
    expect(vardiyaOzeti(bos, { ...girdi, cagriSureleri: [60e3, 120e3], cagriAcik: true })).toMatchObject({ calls: 3, callAvg: '90 sn', mOk: 2, mNok: 1 });
  });

  it('vardiya özeti hatalı adedini yalnız verildiğinde taşır (1190)', () => {
    const bos = vardiyaHesabi({ ev: [], cn: [], sh: VARDIYA }, 3600e3, ortam);
    expect('hatali' in vardiyaOzeti(bos, girdi)).toBe(false);
    expect(vardiyaOzeti(bos, { ...girdi, hatali: 3 }).hatali).toBe(3);
    expect(vardiyaOzeti(bos, { ...girdi, hatali: 0 }).hatali).toBe(0);
  });

  it('5251: oran, planlı süre ve beklenen adet sunucudan; okunmadıysa oran yazılmaz', () => {
    const yerel = vardiyaHesabi({ ev: [{ at: 0, state: 'running' }], cn: [{ kind: 'good', delta: 5, planMs: 60e3 }], sh: { ...VARDIYA, s: 0 } }, 3600e3, ortam);
    const o = { planliDk: 50, calismaDk: 40, kullanilabilirlik: 0.8, performans: 0.9, kalite: 0.5, oee: 0.36, saglam: 9, hurda: 9, kararBekleyen: 0, vardiyasiz: false };
    expect(sunucuOraniniYaz(yerel, o)).toMatchObject({ A: 0.8, P: 0.9, Q: 0.5, oee: 0.36, good: 9, expected: 50, sureDk: { calisma: 40, planli: 50 }, segs: yerel.segs });
    expect(sunucuOraniniYaz(yerel, { ...o, planliDk: null }).expected).toBeNull();
    expect(sunucuOraniniYaz(yerel, null)).toMatchObject({ A: null, P: null, Q: null, oee: null, sureDk: null, good: 5, expected: null });
  });

  describe('vardiyanın beklenen adedi', () => {
    const DK = 60e3;
    type Sayim = { kind: string; delta: number; planMs?: number | null; pkgId?: string; orderNo?: string };
    const say = (pkgId: string, delta: number, sn: number | null, ek: object = {}): Sayim => ({ kind: 'good', pkgId, orderNo: `UE-${pkgId}`, delta, ...(sn === null ? {} : { planMs: sn * 1000 }), ...ek });
    // Sunucunun cevabı: 50 dakika planlı süre; sağlam adet verilir.
    const cevap = (saglam: number, planliDk: number | null = 50): TerminalOeeCevabi => ({ planliDk, calismaDk: 40, kullanilabilirlik: 0.8, performans: 0.9, kalite: 1, oee: 0.72, saglam, hurda: 0, kararBekleyen: 0, vardiyasiz: false });
    const hesap = (cn: Sayim[], c: TerminalOeeCevabi | null | undefined) =>
      sunucuOraniniYaz(vardiyaHesabi({ ev: [{ at: 0, state: 'running' }], cn, sh: { ...VARDIYA, s: 0 } }, 60 * DK, ortam), c);
    const yuzdesi = (h: ReturnType<typeof hesap>) => (h.expected === null ? null : Math.round(h.good / h.expected * 1000) / 10);

    it('tek işte planlı süre bölü çevrim; iki işte net iyi adetle ağırlıklı, sayım sırası değiştirmez', () => {
      expect(hesap([say('a', 10, 60)], cevap(10)).expected).toBe(50);
      const cn = [say('a', 10, 60), say('b', 3, 600)];
      // Sunucu OEE'si: (10 x 60 + 3 x 600) / (50 x 60) = %80.
      expect([hesap(cn, cevap(13)), hesap([...cn].reverse(), cevap(13))].map(yuzdesi)).toEqual([80, 80]);
    });
    it('hatalıya ayrılan sayım (çevrimsiz eksi satır) hedefi silmez, neti düşürür', () => {
      const h = hesap([say('a', 10, 60), say('b', 3, 600), say('a', -1, null)], cevap(12));
      expect(h.expected).toBeCloseTo(3000 / ((9 * 60 + 3 * 600) / 12), 6);
      expect(hedefsizlikNedeni(h)).toBeNull();
    });
    it('hurda satırı ne nete ne çevrime girer', () => {
      const h = hesap([say('a', 10, 60), say('b', 3, 600), { ...say('a', 4, null), kind: 'scrap' }, { ...say('c', 2, null), kind: 'scrap' }], cevap(13));
      expect(h.expected).toBeCloseTo(3000 / ((10 * 60 + 3 * 600) / 13), 6);
    });
    it('çevrimsiz işin neti sıfırsa hedef bilinir, artıysa bilinmez; aynı emrin iki adımı ayrı iştir', () => {
      expect(hesap([say('a', 10, 60), say('b', 2, null), say('b', -2, null)], cevap(10)).expected).toBe(50);
      const eksik = hesap([say('a', 10, 60), say('b', 2, null)], cevap(12));
      expect([eksik.expected, hedefsizlikNedeni(eksik)]).toEqual([null, 'İşin planlı çevrimi bilinmiyor']);
      const ayniEmir = { orderNo: 'UE-ORN-1' };
      expect(hesap([say('op10', 10, 60, ayniEmir), say('op20', 2, null, ayniEmir)], cevap(12)).expected).toBeNull();
    });
    it('vardiya içinde çevrimi değişen işte artı satırların ortalaması alınır', () => {
      expect(hesap([say('a', 10, 60), say('a', 10, 90), say('a', -5, null)], cevap(15)).cevrimMs).toBe(75e3);
    });
    it('beklenen adet yuvarlanmaz: uzun çevrimde ve ilk dakikada yüzde OEE ile aynıdır, %100 olmaz', () => {
      const uzun = hesap([say('a', 1, 400 * 60)], cevap(1, 450));
      expect([uzun.expected, yuzdesi(uzun)]).toEqual([1.125, 88.9]);
      expect(hesap([say('a', 1, 600)], cevap(1, 5)).expected).toBe(0.5);
      const oz = vardiyaOzeti(hesap([say('a', 1, 600)], cevap(1, 0)), girdi);
      expect([oz.goal, oz.hedefsiz]).toEqual([null, 'Planlı süre yok']);
    });
    it('neden ekrandaki iyi adede uyar; cevap okunmadıysa hedef de yazılmaz', () => {
      const neden = (h: ReturnType<typeof hesap>) => { const o = vardiyaOzeti(h, girdi); return [o.goal, o.hedefsiz, o.headline]; };
      expect(neden(hesap([], { ...cevap(0), oee: null, calismaDk: 40 }))).toEqual([null, 'Bu vardiyada iyi parça yok', 'Bu vardiyada henüz üretim kaydı yok.']);
      // Elle girilen üretim terminal defterinde yoktur: ne "iyi parça yok" ne de "çevrim yok" denir; rotada eksik yoktur.
      const disarida = 'Sayımlar terminalden girilmemiş; hedef hesaplanamıyor';
      expect([hesap([], cevap(50)), hesap([say('a', 3, 60), say('a', -3, null)], cevap(50))].map((h) => neden(h).slice(0, 2))).toEqual([[null, disarida], [null, disarida]]);
      expect(neden(hesap([say('a', 10, null)], cevap(50))).slice(0, 2)).toEqual([null, 'İşin planlı çevrimi bilinmiyor']);
      expect(neden(hesap([say('a', 10, 60)], cevap(10, null))).slice(0, 2)).toEqual([null, 'Planlı süre yok']);
      expect(neden(hesap([say('a', 10, 60)], null))).toEqual([null, 'Planlı süre okunmadı', 'OEE okunmadı.']);
      // Terminal defteri boş diye "kayıt yok" denmez: sunucu okunmadan bilinmez.
      expect(neden(hesap([], null))[2]).toBe('OEE okunmadı.');
      expect(neden(hesap([say('a', 10, 60)], undefined))).toEqual([null, 'Planlı süre okunuyor', 'OEE okunuyor.']);
    });
    it('vardiyası girilmemiş makinede başlık nedeni yazar, kayıt olsa da olmasa da', () => {
      const vardiyasiz = { ...cevap(0, null), oee: null, vardiyasiz: true };
      const bos = sunucuOraniniYaz(vardiyaHesabi({ ev: [], cn: [], sh: VARDIYA }, 3600e3, ortam), vardiyasiz);
      expect([bos, hesap([say('a', 10, 60)], { ...vardiyasiz, saglam: 10 })].map((h) => vardiyaOzeti(h, girdi).headline)).toEqual(Array(2).fill('Bu makinenin iş merkezine vardiya girilmemiş; OEE hesaplanmaz.'));
    });
  });

  it('kalan süre negatif adette sıfırdır', () => {
    expect(kalanSure(-3, 30)).toBe('00:00:00');
    expect(kalanSure(10, 30)).toBe('00:05:00');
  });
});

describe('600 a: kalite istasyonu', () => {
  const numune = (id: string, ek: Record<string, unknown>) => ({ id, pkgId: 'p', no: 'IE-1', part: 'P', rev: 'A', machine: 'TOR', by: 'x', at: 1, reason: '', items: [1], crit: false, cnt: 1, status: 'waiting', results: {}, ...ek }) as never;
  it('yalnız bu istasyona gelen açık numuneler, eskiden yeniye', () => {
    const l = [numune('b', { kaliteIstasyonu: 'KAL', at: 5 }), numune('a', { kaliteIstasyonu: 'KAL', at: 2, status: 'measuring' }), numune('c', { kaliteIstasyonu: 'KAL2' }),
      numune('d', { kaliteIstasyonu: 'KAL', status: 'approved' }), numune('e', {})];
    expect(kaliteIstasyonuNumuneleri(l, 'KAL').map((r) => r.id)).toEqual(['a', 'b']);
  });
  it('lot kararının eksiği: boş sınıf sayılmamıştır, Red kusur ve gerekçe ister', () => {
    const b = (k: number | null | 'hata', m: number | null | 'hata' = null) => ({ Kritik: k, Majör: m, Minör: null });
    expect([lotSayisi(''), lotSayisi(' 3 '), lotSayisi('-1'), lotSayisi('1.5')]).toEqual([null, 3, 'hata', 'hata']);
    expect(lotKarariEksigi('kabul', b(null), '')).toMatch(/kusurlu sayılarını/);
    expect(lotKarariEksigi('kabul', b(0, 0), '')).toBeNull();
    expect(lotKarariEksigi('kabul', b('hata'), '')).toMatch(/tam sayı/);
    expect(lotKarariEksigi('ret', b(0, 0), 'çapak')).toMatch(/en az bir kusurlu/);
    expect(lotKarariEksigi('ret', b(0, 2), ' ')).toMatch(/gerekçe/);
    expect(lotKarariEksigi('ret', b(0, 2), 'çapak')).toBeNull();
  });
  it('sonuç belgesindeki lot kararı', () => {
    const lk = { karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: null }, at: 1 };
    expect(lotKarariOku({ lotKarari: lk })).toEqual(lk);
    expect(lotKarariOku({ lotKarari: { ...lk, karar: 'x' } })).toBeNull();
    expect(lotKarariOku({})).toBeNull();
    expect(lotKarariOku(null)).toBeNull();
  });
});

describe('telefon eylem çubuğu (618, 3583)', () => {
  it('üç yuva her durumda çubuktadır: ana eylem, Durdur ya da Hazırlık (yoksa kapalı Hazırlık), ve Bitir (4160, 4649 a)', () => {
    const etiketler = (d: string) => cubukDugmeleri(d).map((x) => x.etiket);
    expect(etiketler('queued')).toEqual(['İşi Başlat', 'Hazırlık', 'İşi bitir']);
    expect(etiketler('setup')).toEqual(['Üretime Geç', 'Durdur', 'İşi bitir']);
    expect(etiketler(HAZIRLIK_DURDU)).toEqual(['Hazırlığa devam', 'Üretime Geç', 'İşi bitir']);
    expect(etiketler('running')).toEqual(['Durdur', 'Hazırlık', 'İşi bitir']);
    expect(etiketler('paused')).toEqual(['Devam Et', 'Hazırlık', 'İşi bitir']);
    expect(etiketler('stopped')).toEqual(['Yeniden Başlat', 'Hazırlık', 'İşi bitir']);
    expect(etiketler('done')).toEqual(['Sıradaki İş', 'Hazırlık', 'İşi bitir']);
    // 4160: çubukta yalnız Bitir basılı tutulur; öteki yuvalar dokunuşla çalışır.
    for (const d of ['queued', 'setup', 'running', 'paused', 'stopped', 'done']) expect(cubukDugmeleri(d).map((x) => !!x.tut)).toEqual([false, false, true]);
  });
  it('3583: sabit yuvalar hep üç tanedir, sırası ana, ara, bitir; durumun düğmesi olmayan yuva kapalıdır', () => {
    for (const d of ['queued', 'setup', 'running', 'paused', 'stopped', 'done']) expect(sabitDugmeler(d).map((x) => x.yuva)).toEqual(['ana', 'ara', 'bitir']);
    expect(sabitDugmeler('running').map((x) => !!x.kapali)).toEqual([false, true, false]);
    expect(sabitDugmeler('queued').map((x) => !!x.kapali)).toEqual([false, false, true]);
    expect(sabitDugmeler('done').map((x) => !!x.kapali)).toEqual([false, true, true]);
  });
});

describe('ara numune sıklığı işin adedini aşınca (700 a)', () => {
  const pkg = { plan: [{ id: 1, crit: false }], samp: [{ id: 'f', when: 'first', who: ['q'], items: 'all', gate: true }, { id: 'h', when: 'every', n: 50, who: ['op', 'q'], items: 'all' }] } as unknown as Is['pkg'];
  const ilkOlcum = { 1: { ok: true, cnt: 0, at: 0, who: 'q' } } as unknown as Is['meas'];
  const istenen = (o: Partial<Is>) => kontrolTakvimi(is({ pkg, meas: ilkOlcum, ...o }), 2, 0);
  it('25 parçalık işte her 50 kuralı 13. parçada bir kez numune ister, sonra bir daha istemez', () => {
    expect(istenen({ target: 25, good: 12 }).due).toEqual([]);
    expect(istenen({ target: 25, good: 12 }).next).toMatchObject({ v: 1, u: 'parça', who: 'op' });
    expect(istenen({ target: 25, good: 13 }).due.map((b) => b.id)).toEqual([1]);
    expect(istenen({ target: 25, good: 13 }).why[1]).toBe('Her 50 parça · 1. numune');
    const olculdu = { 1: { ok: true, cnt: 13, at: 1, who: 'op' } } as unknown as Is['meas'];
    expect(istenen({ target: 25, good: 25, meas: olculdu })).toMatchObject({ due: [], next: null });
  });
  it('sıklık adetten küçükse eskisi gibi; işe dönüşte kalan adedin ortası', () => {
    expect(istenen({ target: 120, good: 49 }).due).toEqual([]);
    expect(istenen({ target: 120, good: 50 }).due.map((b) => b.id)).toEqual([1]);
    expect(istenen({ target: 25, good: 22, baseGood: 20 }).due.map((b) => b.id)).toEqual([]);
    expect(istenen({ target: 25, good: 23, baseGood: 20 }).due.map((b) => b.id)).toEqual([1]);
  });
  it('şerit sıradaki numuneyi işin ortasında gösterir, alındıktan sonra çizgi yok', () => {
    const r = { id: 'h', when: 'every', n: 50 } as unknown as Parameters<typeof numuneAraligi>[0];
    expect(numuneAraligi(r, { good: 5, baseGood: 0, startedAt: 0, target: 25 }, 0)).toEqual({ n: 13, birim: 'parça', gecen: 5, hedef: 13 });
    expect(numuneAraligi(r, { good: 13, baseGood: 0, startedAt: 0, target: 25 }, 0)).toBeNull();
    expect(numuneAraligi(r, { good: 5, baseGood: 0, startedAt: 0, target: 120 }, 0)).toEqual({ n: 50, birim: 'parça', gecen: 5, hedef: 50 });
  });
});

describe('numune çizgisi aralığı (664)', () => {
  const kural = (ek: object) => ({ id: 'k', when: 'every', n: 50, ...ek }) as unknown as Parameters<typeof numuneAraligi>[0];
  it('sayıyla tekrarda aralıkta sayılan ve sıradaki numunenin parça sırası; taban işe dönüşte sayılmış parçalardır', () => {
    expect(numuneAraligi(kural({}), { good: 38, baseGood: 0, startedAt: 0 }, 0)).toEqual({ n: 50, birim: 'parça', gecen: 38, hedef: 50 });
    expect(numuneAraligi(kural({}), { good: 62, baseGood: 0, startedAt: 0 }, 0)).toEqual({ n: 50, birim: 'parça', gecen: 12, hedef: 100 });
    expect(numuneAraligi(kural({}), { good: 15, baseGood: 10, startedAt: 0 }, 0)).toEqual({ n: 50, birim: 'parça', gecen: 5, hedef: 60 });
  });
  it('süreyle tekrarda geçen dakika; başlamamış işte ve ilk, son, vardiya kuralında çizgi yok', () => {
    expect(numuneAraligi(kural({ when: 'time', n: 60 }), { good: 0, baseGood: 0, startedAt: 1000 }, 1000 + 75 * 60000)).toEqual({ n: 60, birim: 'dk', gecen: 15, hedef: null });
    expect(numuneAraligi(kural({ when: 'time', n: 60 }), { good: 0, baseGood: 0, startedAt: 0 }, 5000)).toBeNull();
    for (const when of ['first', 'last', 'shift']) expect(numuneAraligi(kural({ when }), { good: 10, baseGood: 0, startedAt: 1 }, 2)).toBeNull();
  });
});

describe('bitiş özeti', () => {
  const sayi = (n: number) => String(n);
  it('CORE işinde hatalı satırı sunucunun toplamını gösterir ve kalite oranına girer', () => {
    expect(bitisOzeti({ good: 3, scrap: 0 }, 1, sayi)).toEqual([
      { etiket: 'İyi parça', deger: '3' }, { etiket: 'Hatalı', deger: '1', ton: 'durdu' }, { etiket: 'Kalite', deger: '%75.0' },
    ]);
  });
  it('hatalı toplamı bilinmiyorsa sayı ve oran boştur', () => {
    expect(bitisOzeti({ good: 3, scrap: 0 }, null, sayi).slice(1)).toEqual([{ etiket: 'Hatalı', deger: '—', ton: 'durdu' }, { etiket: 'Kalite', deger: '—' }]);
  });
  it('CORE dışı işte hurda satırı kalır', () => {
    expect(bitisOzeti({ good: 9, scrap: 1 }, undefined, sayi).slice(1)).toEqual([{ etiket: 'Hurda', deger: '1', ton: 'durdu' }, { etiket: 'Kalite', deger: '%90.0' }]);
  });
});

describe('CORE ilk parça kapısı ve eksik adette bitirme', () => {
  const sayi = (n: number) => String(n);
  const cnc = { opType: 'cnc', plan: [], tmi: { ilkParcaGerekli: true } } as unknown as Is['pkg'];
  it('paketin tmi.ilkParcaGerekli alanı okunur; yoksa ya da başka değerse kapı yok', () => {
    expect(tmiIlkParcaGerekli(cnc)).toBe(true);
    expect(tmiIlkParcaGerekli({ tmi: { ilkParcaGerekli: 'evet' } })).toBe(false);
    expect(tmiIlkParcaGerekli({ tmi: null })).toBe(false);
    expect(tmiIlkParcaGerekli(null)).toBe(false);
  });
  it('kontrol planı boşken CORE kapısında çalışan iş karar bekleyeni söyler', () => {
    const o = is({ pkg: cnc, good: 3 });
    const g = siradakiGorev(o, kontrolTakvimi(o, 0, 0), null, { acik: false, sayilan: 3, kararBekleyen: 3, tmi: true }, 0);
    expect(g).toMatchObject({ tone: 'hazard', key: 'kbt' });
    expect(g?.t).toMatch(/karar/);
    expect(g?.d).toMatch(/3/);
    expect(siradakiGorev(o, kontrolTakvimi(o, 0, 0), null, { acik: false, sayilan: 3, kararBekleyen: 0 }, 0)?.key).not.toBe('kbt');
  });
  // 4650: hazırlıkta "İlk parça onaylandı" yalnız kayıtlı Kalite Merkezi onayıyla; ölçü listesinin boş olması onay değildir.
  describe('4650: hazırlıkta ilk parça metni gerçek duruma göre', () => {
    const hazirlik = (pkg: Is['pkg'], ilk?: { acik: boolean; sayilan: number; tmi?: boolean }) => {
      const o = is({ pkg, state: 'setup', good: 0 });
      return siradakiGorev(o, kontrolTakvimi(o, 0, 0), null, ilk, 0);
    };
    it('kontrol planı ve ilk parça kapısı yokken "onaylandı" yazmaz, hazırlık bitince üretime geçer', () => {
      const g = hazirlik({ opType: 'cnc', plan: [] } as unknown as Is['pkg']);
      expect(g).toMatchObject({ t: 'Hazırlık yapılıyor', d: 'Hazırlık bitince üretime geç', act: 'start', btn: 'Üretime geç' });
    });
    it('plansız ama CORE kalite kararı isteyen adımda kararın bekleneceğini söyler', () => {
      expect(hazirlik(cnc, { acik: true, sayilan: 0, tmi: true })).toMatchObject({ t: 'Hazırlık yapılıyor', d: 'Hazırlık bitince başlat · ilk parçayı say, kalite kararını bekle', act: 'start', btn: 'Başlat' });
      expect(hazirlik(cnc, { acik: false, sayilan: 0, tmi: true })?.t).not.toMatch(/onaylandı/);
      expect(hazirlik(cnc, { acik: false, sayilan: 0, tmi: true })).toMatchObject({ d: 'Hazırlık bitince başlat · ilk parçayı say, kalite kararını bekle', btn: 'Başlat' });
    });
    it('Kalite Merkezi onayladıktan sonra "İlk parça onaylandı" yazar', () => {
      const onayli = { ...cnc, tmi: { ilkParcaGerekli: true, ilkParca: { karar: 'onay', zaman: '2026-12-21T07:00:00Z' } } } as unknown as Is['pkg'];
      expect(hazirlik(onayli, { acik: false, sayilan: 1, tmi: true })).toMatchObject({ t: 'İlk parça onaylandı', d: 'Kalite onayı geldi · üretime geçebilirsin', btn: 'Üretime geç' });
    });
    it('onaydan sonra yeniden ilk parça istendiyse eski onay "onaylandı" diye gösterilmez', () => {
      const yeniden = { ...cnc, fpRe: { on: true, at: Date.parse('2026-12-21T08:00:00Z') }, tmi: { ilkParcaGerekli: true, ilkParca: { karar: 'onay', zaman: '2026-12-21T07:00:00Z' } } } as unknown as Is['pkg'];
      expect(hazirlik(yeniden, { acik: true, sayilan: 0, yeniden: true, tmi: true } as never)).toMatchObject({ t: 'Hazırlık yapılıyor', btn: 'Başlat' });
    });
  });
  it('bitiş özetinde karar bekleyen iyi parçanın yanında yazılır', () => {
    expect(bitisOzeti({ good: 3, scrap: 0 }, 0, sayi, 3)[0]).toEqual({ etiket: 'İyi parça', deger: '3 (3 karar bekliyor)' });
    expect(bitisOzeti({ good: 3, scrap: 0 }, 0, sayi)[0]).toEqual({ etiket: 'İyi parça', deger: '3' });
  });
  it('talaşlı ve kalite işinde hedefe varmadan bitirmenin eksiği hatalıyı düşerek hesaplanır; başka iş türünde sorulmaz (3988)', () => {
    expect(bitirmeEksigi(is({ pkg: cnc, target: 30, good: 3 }), 1)).toBe(26);
    expect(bitirmeEksigi(is({ pkg: cnc, target: 30, good: 30 }), 0)).toBe(0);
    expect(bitirmeEksigi(is({ pkg: cnc, target: 30, good: 3 }), null)).toBe(27);
    expect(bitirmeEksigi(is({ pkg: { opType: 'kalite' } as unknown as Is['pkg'], target: 10, good: 9 }), 0)).toBe(1);
    expect(bitirmeEksigi(is({ pkg: { opType: 'kalite' } as unknown as Is['pkg'], target: 10, good: 9 }), 1)).toBe(0);
    expect(bitirmeEksigi(is({ pkg: { opType: 'depo' } as unknown as Is['pkg'], target: 30, good: 3 }), 0)).toBe(0);
    expect(bitirmeEksigi(is({ pkg: null as unknown as Is['pkg'], target: 30, good: 3 }), 0)).toBe(0);
  });
});

describe('3050 a: beklemedeki emir terminalde', () => {
  it('başlatan, hazırlığa geçiren ve devam ettiren düğmeler kapalı; çalışan işte Durdur ve Bitir açık', () => {
    const kapali = (d: string) => durumDugmeleri(d, true).filter((x) => x.kapali).map((x) => x.eylem);
    expect(kapali('queued')).toEqual(['setup', 'start']);
    expect(kapali('paused')).toEqual(['resume']);
    expect(kapali('stopped')).toEqual(['restart']);
    expect(kapali('running')).toEqual([]);
    expect(cubukDugmeleri('queued', true).find((x) => x.eylem === 'start')?.kapali).toBe(true);
    expect(durumDugmeleri('queued').some((x) => x.kapali)).toBe(false);
  });
  it('başlatan görev yerine "Emir beklemede"; başka görev ve beklemeyen emir değişmez', () => {
    const baslat = siradakiGorev(is({ state: 'queued' }), BOS, null, undefined, 0);
    expect(baslat?.act).toBe('start');
    const g = bekletmeGorevi(baslat, 'Malzeme bekleniyor');
    expect(g).toMatchObject({ t: 'Emir beklemede', act: null, quiet: true });
    expect(g?.d).toContain('Malzeme bekleniyor');
    expect(g?.d).toContain('bekletmeyi emri düzenleyen kaldırır');
    // 4943: değişiklik emri kararını kimse terminalden kaldıramaz; verilmiş kararda emir üretilmez.
    expect(bekletmeGorevi(baslat, 'Değişiklik emri kararı bekleniyor (ECO-0001)')?.d)
      .toBe('Değişiklik emri kararı bekleniyor (ECO-0001) · adım başlatılamaz; kararı yetkili Değişiklik Yönetimi’nde verir');
    expect(bekletmeGorevi(baslat, 'Değişiklik emri kararı: hurdaya ayrılacak (ECO-0001)')?.d).toContain('bu emir üretilmeyecek, planlamaya haber verin');
    expect(bekletmeGorevi(baslat, null)).toBe(baslat);
    const devam = siradakiGorev(is({ state: 'paused' }), BOS, null, undefined, 0);
    expect(bekletmeGorevi(devam, 'Diğer')?.act).toBeNull();
    const calisan = siradakiGorev(is({ state: 'running' }), BOS, null, undefined, 0);
    expect(bekletmeGorevi(calisan, 'Diğer')).toBe(calisan);
  });
  it('kapalı başlatma düğmesinin nedeni tam metinle; kilit yoksa, çalışan işte ya da neden yoksa not yok (4471 D2)', () => {
    const n = bekletmeNotu('queued', 'Malzeme bekleniyor (ORN-LOT gelmedi)', true);
    expect(n).toContain('Malzeme bekleniyor (ORN-LOT gelmedi)');
    expect(n).toMatch(/^Başlatılamaz/);
    expect(bekletmeNotu('paused', 'Kalite kararı bekleniyor', true)).toContain('Kalite kararı bekleniyor');
    expect(n).toMatch(/\. Bekletmeyi emri düzenleyen kaldırır\.$/);
    expect(bekletmeNotu('queued', 'Değişiklik emri kararı bekleniyor (ECO-0001)', true))
      .toBe('Başlatılamaz, emir beklemede: Değişiklik emri kararı bekleniyor (ECO-0001). Kararı yetkili Değişiklik Yönetimi’nde verir.');
    expect(bekletmeNotu('queued', 'Malzeme bekleniyor', false)).toBeNull();
    expect(bekletmeNotu('running', 'Malzeme bekleniyor', true)).toBeNull();
    expect(bekletmeNotu('queued', null, true)).toBeNull();
  });
});

describe('uzakKendiligindenAcilir (3575)', () => {
  it('yalnız operatörde, önizleme dışında ve üretim istasyonunda açılır', () => {
    for (const t of ['cnc', 'tesviye', 'montaj', 'mark', 'boya'] as const) expect(uzakKendiligindenAcilir({ onizleme: false, rol: 'operator', istasyonTuru: t })).toBe(true);
    for (const t of ['kalite', 'depo'] as const) expect(uzakKendiligindenAcilir({ onizleme: false, rol: 'operator', istasyonTuru: t })).toBe(false);
    expect(uzakKendiligindenAcilir({ onizleme: true, rol: 'operator', istasyonTuru: 'cnc' })).toBe(false);
    expect(uzakKendiligindenAcilir({ onizleme: false, rol: 'admin', istasyonTuru: 'cnc' })).toBe(false);
    expect(uzakKendiligindenAcilir({ onizleme: false, rol: null, istasyonTuru: 'cnc' })).toBe(false);
  });
});

describe('sekmeKarari (3719)', () => {
  it('ilk yerleşimde varsayılan, gerçek iş değişiminde sıfırlama, yer tutucudan ilk işe geçişte koruma', () => {
    expect(sekmeKarari(null)).toBe('baslangic');
    expect(sekmeKarari({ bos: false })).toBe('sifirla');
    expect(sekmeKarari({ bos: true })).toBe('koru');
  });
});

describe('3717 bağsız planda numune bildirimi', () => {
  it('isteğin gittiğini, etiketleme bilgisini ve Kalite Merkezi\'ne açılmadığını birlikte söyler; ilk parça varsa kilidi de', () => {
    const m = bagsizNumuneBildirimi(2, 'kart ORN-UE-1-P1', false);
    expect(m).toContain('Numune isteği gönderildi');
    expect(m).toContain('kart ORN-UE-1-P1');
    expect(m).not.toContain('etiketle');
    expect(m).toContain('Kalite Merkezi\'ne açılmaz');
    expect(m).toContain('hazırlık sorumlusuna haber verin');
    expect(m).not.toContain('ilk parça numunesi karara bağlanamaz');
    expect(bagsizNumuneBildirimi(1, 'kart ORN-UE-1-P1', true)).toContain('ilk parça numunesi karara bağlanamaz');
  });
});

describe('3718 a: numune yolu ve okutma', () => {
  const bekleyen = { tone: 'done' as const, icon: 'target' as const, t: 'Numune kalitede · 3 ölçü', d: 'Bekleme 02:00 · üretim devam edebilir', act: null, quiet: true, key: 'pend' };
  it('kalite istasyonuna giden numune "Şimdi" kartında Yolda, teslimden sonra Kalitede; istasyonsuz numunede kart değişmez', () => {
    const yolda = numuneYoluGorevi(bekleyen, { istasyon: 'ORN-KAL-1', teslim: null })!;
    expect(yolda.t).toBe('Numune yolda · ORN-KAL-1');
    expect(yolda.tone).toBe('hold');
    expect(yolda.icon).toBe('truck');
    expect(yolda.d).toBe(bekleyen.d);
    expect(yolda.adimlar).toEqual([{ ad: 'Yolda', durum: 'simdi' }, { ad: 'Kalitede', durum: 'bekliyor' }, { ad: 'Karar', durum: 'bekliyor' }]);
    const kalitede = numuneYoluGorevi(bekleyen, { istasyon: 'ORN-KAL-1', teslim: { at: new Date(2026, 10, 25, 14, 12).getTime(), kisi: 'ORN Kaliteci' } })!;
    expect(kalitede.t).toBe('Numune kalitede · teslim 14:12');
    expect(kalitede.d).toBe(`${bekleyen.d} · ORN Kaliteci`);
    expect(kalitede.adimlar?.map((x) => x.durum)).toEqual(['bitti', 'simdi', 'bekliyor']);
    expect(numuneYoluGorevi(bekleyen, { istasyon: null, teslim: null })).toBe(bekleyen);
    expect(numuneYoluGorevi({ ...bekleyen, key: 'ilk' }, { istasyon: 'ORN-KAL-1', teslim: null })!.key).toBe('ilk');
    expect(numuneYoluGorevi(bekleyen, null)).toBe(bekleyen);
  });
  it('gönderim bildirimi elle etiket istemez; okutulan teslim yalnız kendi numunesini seçer', () => {
    expect(numuneGonderildiBildirimi(3, 'kart ORN-UE-1-P1')).toBe('Numune kaliteye yola çıktı · 3 ölçü · kart ORN-UE-1-P1');
    const l = [{ id: 'a', numuneTeslim: { id: 5 } }, { id: 'b', numuneTeslim: { id: 6 } }, { id: 'c' }];
    expect(okutulanNumuneler(l, [6, 9]).map((x) => x.id)).toEqual(['b']);
    expect(okutulanNumuneler(l, [])).toEqual([]);
  });
  it('3784 sahaDevriIletisi: Hazırlık başka yere verdiyse eski yer söyler; hedefte, makinesi bilinmeyen ve atamasız işte ileti yok', () => {
    const saha = (tur: 'makine' | 'kisi', id: number, hedef: string) => ({ tmi: { isEmriId: 1, plan: { canli: true, sira: 1, eslesiyor: true,
      saha: { tur, id, hedef, neden: 'ariza', aciklama: null, kisi: 'Deneme', zaman: '2026-11-27T07:00:00Z', plan: 'ORN-M1' } } } });
    expect(sahaDevriIletisi(saha('makine', 6, 'ORN-M2'), { makine: 'ORN-M1', kisiId: '7' })).toBe('Hazırlık bu işi başka yere verdi (ORN-M2) · eski yerde yapılanın son sayımını girin');
    expect(sahaDevriIletisi(saha('makine', 6, 'ORN-M2'), { makine: 'ORN-M2', kisiId: '7' })).toBeNull();
    expect(sahaDevriIletisi(saha('makine', 6, 'ORN-M2'), { makine: null, kisiId: '7' })).toBeNull();
    expect(sahaDevriIletisi(saha('kisi', 7, 'ORN Kişi'), { makine: null, kisiId: '7' })).toBeNull();
    expect(sahaDevriIletisi(saha('kisi', 8, 'ORN Kişi'), { makine: null, kisiId: '7' })).toContain('(ORN Kişi)');
    expect(sahaDevriIletisi({ tmi: { isEmriId: 1, plan: { canli: true, sira: 1, eslesiyor: true } } }, { makine: 'ORN-M1', kisiId: '7' })).toBeNull();
    expect(sahaDevriIletisi(null, { makine: null, kisiId: null })).toBeNull();
  });

  it('4675 acilisIsSirasi: cihazın tezgâhtaki son işi, sonra istasyonun işi, sonra duraklatılan son iş, yoksa kuyruğun ilki', () => {
    const is = (no: string, state: string) => ({ no, state });
    const sec = (l: ReturnType<typeof is>[], son: string | null = null, cokMakineli = false) => l[acilisIsSirasi(l, (x) => x.no, son, cokMakineli)]?.no;
    const kuyruk = [is('A', 'queued'), is('B', 'running'), is('C', 'stopped'), is('D', 'paused')];
    expect(sec(kuyruk)).toBe('B');
    // Aynı istasyonda iki cihaz: her biri kendi işine döner.
    expect(sec(kuyruk, 'C')).toBe('C');
    expect(sec([is('A', 'queued'), is('B', 'running'), is('E', 'running')], 'E')).toBe('E');
    // Bakılıp bırakılan sıradaki iş ve duraklatılan iş çalışanı geçmez.
    expect(sec(kuyruk, 'A')).toBe('B');
    expect(sec(kuyruk, 'D')).toBe('B');
    expect(sec([is('A', 'queued'), is('D', 'paused')], 'D')).toBe('D');
    expect(sec([is('A', 'queued'), is('D', 'paused')])).toBe('A');
    expect(sec([is('A', 'queued'), is('C', 'setup')])).toBe('C');
    // Çok makineli istasyonda yandaki tezgâhın çalışan işi kendiliğinden açılmaz; cihazın kendi işi açılır.
    expect(sec(kuyruk, null, true)).toBe('A');
    expect(sec([is('B', 'running'), is('C', 'stopped'), is('A', 'queued')], null, true)).toBe('A');
    expect(sec(kuyruk, 'C', true)).toBe('C');
    expect(sec(kuyruk, 'D', true)).toBe('D');
    expect(sec([is('B', 'running')], null, true)).toBe('B');
    // Listeden düşmüş son iş ve biten iş.
    expect(sec([is('Z', 'done'), is('B', 'running')], 'YOK')).toBe('B');
    expect(sec([is('A', 'queued'), is('Z', 'done')], 'Z')).toBe('A');
    expect(acilisIsSirasi([], () => '', null)).toBe(0);
  });

  it('5172 acilistaKisininIsi: tezgâhta iş varken kişinin buradaki en yeni işi; yoksa liste; tezgâhta iş yoksa soru yok', () => {
    const is = (isEmriId: number, state: Is['state']) => ({ state, pkg: { tmi: { emirId: 1, isEmriId } } as unknown as Is['pkg'] });
    const sat = (isEmriId: number, giris: string, istasyon = 'ORN-1') => ({ emirId: 1, isEmriId, istasyon, giris });
    const liste = [is(10, 'queued'), is(20, 'running'), is(30, 'running')];
    expect(acilistaKisininIsi(liste, [sat(20, '2026-12-25T06:00:00Z'), sat(30, '2026-12-25T08:00:00Z')], 'ORN-1')).toBe(2);
    expect(acilistaKisininIsi(liste, [sat(20, '2026-12-25T06:00:00Z', 'ORN-2')], 'ORN-1')).toBe('liste');
    expect(acilistaKisininIsi(liste, [], 'ORN-1')).toBe('liste');
    expect(acilistaKisininIsi([is(10, 'queued')], [], 'ORN-1')).toBeNull();
  });

  it('3744 isBasladiMi: sıradaki ve biten iş başlamamış sayılır, ötekiler başlamış', () => {
    expect(isBasladiMi('queued')).toBe(false);
    expect(isBasladiMi('done')).toBe(false);
    for (const d of ['running', 'paused', 'setup', 'stopped']) expect(isBasladiMi(d)).toBe(true);
  });
  it('3744 R1: başlamış işte aynı kart ekrana getirir, başka kart (kimlikle anlaşılır) değişimi eskisi ve yenisiyle söyler', () => {
    const p1 = { id: 1, etiket: 'ORN-UE-1-P1' }, p2 = { id: 2, etiket: 'ORN-UE-1-P2' };
    expect(basladiIletisi('ORN-UE-1', p1, p1)).toBe('İş zaten başladı: ORN-UE-1 · ekrana getirildi · sayım kartı P1');
    expect(basladiIletisi('ORN-UE-1', p1, p2)).toBe('Sayım kartı P1 → P2 · ORN-UE-1 zaten başlamıştı');
    expect(basladiIletisi('ORN-UE-1', { id: 1, etiket: null }, p2)).toBe('Sayım kartı #1 → P2 · ORN-UE-1 zaten başlamıştı');
    expect(basladiIletisi('ORN-UE-1', null, p2)).toBe('Sayım kartı: P2 · ORN-UE-1 zaten başlamıştı');
    expect(basladiIletisi('ORN-UE-1', null, null)).toBe('İş zaten başladı: ORN-UE-1 · ekrana getirildi');
    expect(basladiIletisi('ORN-UE-1', p1, { id: 9, etiket: 'ORN-K-9' })).toBe('Sayım kartı P1 → ORN-K-9 · ORN-UE-1 zaten başlamıştı');
  });
});

describe('Numune kalitede bildirimi', () => {
  it('numune kalitedeyken ölçü sayısıyla yazar; numune yokken bildirim yok', () => {
    expect(numuneBildirimi({ pendingReq: { id: 1 }, pendingItems: [1, 2, 3, 4] })).toBe('Numune kalitede · 4 ölçü');
    expect(numuneBildirimi({ pendingReq: { id: 1 }, pendingItems: null })).toBe('Numune kalitede · 0 ölçü');
    expect(numuneBildirimi({ pendingReq: null, pendingItems: [1] })).toBeNull();
  });
});

describe('4051: bilgi görevi bildirimlerde', () => {
  it('eylemsiz ve anahtarlı sessiz görev bildirimdir; eylemli görev ve boş istasyon Şimdi yuvasında kalır', () => {
    expect(bildirimGorevi({ quiet: true, act: null, key: 'pend' })).toBe(true);
    expect(bildirimGorevi({ quiet: true, act: null, key: 'kbt' })).toBe(true);
    expect(bildirimGorevi({ quiet: true, key: 'ilk' })).toBe(true);
    expect(bildirimGorevi({ quiet: true })).toBe(false);
    expect(bildirimGorevi({ quiet: true, act: 'prepnext', key: 'prep' })).toBe(false);
    expect(bildirimGorevi({ act: null, key: 'beklet' })).toBe(false);
    expect(bildirimGorevi(null)).toBe(false);
  });
});

describe('İş ayrıntısı Bildirimler satırları (4240 D5)', () => {
  const u = (anahtar: string) => ({ anahtar });
  const BEKLET = { anahtar: 'beklet' };
  it('emir bekletmesi listede yoksa başa "Bekleme" satırı olarak eklenir; varsa ikinci kez eklenmez', () => {
    expect(pencereBildirimleri([u('hz'), u('not')], BEKLET).map((x) => x.anahtar)).toEqual(['beklet', 'hz', 'not']);
    const liste = [u('hz'), u('beklet')];
    expect(pencereBildirimleri(liste, BEKLET)).toEqual([u('hz'), u('beklet')]);
    expect(pencereBildirimleri([u('hz')], null).map((x) => x.anahtar)).toEqual(['hz']);
  });
  it('planlı duruş ve vardiya notu tabloda tekrarlanmaz (kendi bantlarında yazar); ötekiler sırasıyla kalır', () => {
    expect(pencereBildirimleri([u('plan'), u('hz'), u('devir'), u('saha'), u('gorev:pend')], null).map((x) => x.anahtar)).toEqual(['hz', 'saha', 'gorev:pend']);
  });
});

describe('operatör hazırlığı sayacı (4272-1, Test B2)', () => {
  it('liste boşsa (y=0) sayaç metni ve görev eki yok, D-01 önerilmez; okunmadıysa da yok', () => {
    expect(hazirlikMetni({ hazirlik: { x: 0, y: 0 } })).toBeNull();
    expect(hazirlikMetni({ hazirlik: undefined })).toBeNull();
    expect(hazirlikMetni({ hazirlik: { x: 1, y: 3 } })).toBe('1/3');
    expect(hazirlikYarimdanAz({ hazirlik: { x: 0, y: 0 } })).toBe(false);
    const o = is({ state: 'done' });
    expect(siradakiGorev(o, kontrolTakvimi(o, 0, 0), is({ no: 'IE-2', part: 'ORN', hazirlik: { x: 0, y: 0 } }), undefined, 0)?.d).toBe('IE-2 · ORN');
    expect(siradakiGorev(o, kontrolTakvimi(o, 0, 0), is({ no: 'IE-2', part: 'ORN', hazirlik: { x: 1, y: 4 } }), undefined, 0)?.d).toBe('IE-2 · ORN · hazırlık 1/4');
  });
});

// 4870: telefon ve dik tablette dört sekme; sekme eksilmez, rozetin sayısı adında okunur.
describe('telefon sekmeleri', () => {
  it('dört sekme hep aynı sırada; sayı rozette ve adında, sıfırda ikisi de yok', () => {
    const l = telefonSekmeleri({ olcu: 2, isler: 0, bildirim: 1 });
    expect(l.map((x) => [x.id, x.l, x.n, x.ad])).toEqual([
      ['prod', 'İşim', null, 'İşim'], ['draw', 'Resim', 2, 'Resim ve ölçü, 2 ölçü bekliyor'], ['queue', 'Sıradaki', null, 'Sıradaki'], ['bild', 'Bildirim', 1, 'Bildirim, 1 bildirim'],
    ]);
  });
  it('talimat, rota, tür paneli, Özetim ve Analiz İşim sekmesindedir', () => {
    expect(['prod', 'tl', 'steps', 'st', 'ozet', 'ana'].map(gorunumSekmesi)).toEqual(Array(6).fill('prod'));
    expect(['draw', 'queue', 'bild'].map(gorunumSekmesi)).toEqual(['draw', 'queue', 'bild']);
  });
});

describe('iş adımları (4870)', () => {
  const g: Parameters<typeof isAdimlari>[0] = {
    durum: 'queued', emirli: true, malzeme: 'tamam', gelen: 0, hazirlikEksigi: 2, ilk: 'bekliyor', olcu: 0, planli: true, cikan: 0, gonderildi: false, eylem: 'madde',
  };
  const hal = (ek: Partial<typeof g>) => isAdimlari({ ...g, ...ek }).map((x) => `${x.id}:${x.hal}${x.n ? `:${String(x.n)}` : ''}`);
  it('sıradaki iş Şimdi satırınınkidir; biten işaretli, eksik sayılı', () => {
    expect(hal({})).toEqual(['malzeme:bitti', 'hazirlik:simdi:2', 'ilk:sonra', 'uretim:sonra', 'olcum:sonra', 'gonder:sonra']);
    expect(hal({ durum: 'running', hazirlikEksigi: 0, ilk: 'tamam', olcu: 3, eylem: 'measure' })).toEqual(['malzeme:bitti', 'hazirlik:bitti', 'ilk:bitti', 'uretim:sonra', 'olcum:simdi:3', 'gonder:sonra']);
  });
  it('ilk parça onaylanmadan ölçüm görevi İlk parça adımıdır', () => {
    expect(hal({ durum: 'running', hazirlikEksigi: 0, eylem: 'sample' })).toContain('ilk:simdi');
  });
  it('görev yokken iş sürüyorsa Üretim, bitmişse ilk bitmeyen adım açıktır', () => {
    expect(hal({ durum: 'running', hazirlikEksigi: 0, eylem: null })).toContain('uretim:simdi');
    expect(hal({ durum: 'done', hazirlikEksigi: 0, ilk: 'tamam', cikan: 4, eylem: 'next' })).toEqual(['malzeme:bitti', 'hazirlik:bitti', 'ilk:bitti', 'uretim:bitti', 'olcum:bitti', 'gonder:simdi:4']);
  });
  it('okunamayan malzeme ve hazırlık bitmiş görünmez; emirsiz, plansız işte olmayan adım çizilmez', () => {
    expect(hal({ durum: 'running', malzeme: null, hazirlikEksigi: null, eylem: 'finish' })).toEqual(['malzeme:sonra', 'hazirlik:sonra', 'ilk:sonra', 'uretim:simdi', 'olcum:sonra', 'gonder:sonra']);
    expect(hal({ emirli: false, planli: false, ilk: 'yok', hazirlikEksigi: 0, eylem: 'start' })).toEqual(['hazirlik:sonra', 'uretim:simdi']);
  });
});

// 4696: yerleşimi itmeyen yüzen bildirimler.
describe('yüzen bildirimler (4696)', () => {
  const HIC: ReadonlySet<string> = new Set();
  const g = { is: 'IE-1', kapatilan: HIC, geriAlTusta: true };
  const adlar = (l: readonly { anahtar: string }[]) => l.map((u) => u.anahtar);
  const geriAl = (anahtar: string) => ({ anahtar, ton: 'calisiyor', eylem: { etiket: 'Geri al' }, kapat: () => undefined });
  it('pencere önizleme, depo işi ve uzak modda çizilmez', () => {
    const b = { onizleme: false, depo: false, uzak: false };
    expect(yuzenBildirimVarMi(b)).toBe(true);
    for (const x of ['onizleme', 'depo', 'uzak'] as const) expect(yuzenBildirimVarMi({ ...b, [x]: true }), x).toBe(false);
  });
  it('engel ve uyarı açılır; bilgi yalnız sayıda ve listede kalır, açılması istenen bilgi açılır', () => {
    const l = [{ anahtar: 'engel', ton: 'durdu' }, { anahtar: 'uyari', ton: 'ayar' }, { anahtar: 'numune', ton: 'sirada' }, { anahtar: 'smartes', ton: 'sirada', acilir: true }];
    expect(adlar(yuzenler(l, g))).toEqual(['engel', 'uyari', 'smartes']);
  });
  it('son işlemin sonucu eski hatanın arkasında kalmaz; bilgi reddi, uyarı engeli örtmez; kümelerin kendi sırası korunur (4749)', () => {
    const kapat = () => undefined;
    const l = [{ anahtar: 'u1', ton: 'ayar' }, { anahtar: 'e1', ton: 'durdu' }, { anahtar: 'bilgi', ton: 'sirada', kapat }, { anahtar: 'yeni', ton: 'calisiyor', kapat }, { anahtar: 'u2', ton: 'durakli' }, { anahtar: 'eski', ton: 'durdu', kapat }, { anahtar: 'e2', ton: 'durdu' }];
    expect(adlar(yuzenler(l, g))).toEqual(['yeni', 'eski', 'bilgi', 'e1', 'e2', 'u1', 'u2']);
  });
  it('aynı ret tek bildirimde toplanır; ayrı ret, eylemli hata ve hata olmayan ileti ayrı kalır (4749)', () => {
    const k = (no: number, ton: string, mesaj: string, eylem?: object) => ({ no, ton, mesaj, ...(eylem ? { eylem } : {}) });
    const l = [k(6, 'hata', 'ORN ret'), k(5, 'hata', 'ORN ret', { etiket: 'Yeniden dene' }), k(4, 'bilgi', 'ORN ret'), k(3, 'hata', 'ORN başka ret'), k(2, 'bilgi', 'ORN ret'), k(1, 'hata', 'ORN ret')];
    expect(tekilIletiler(l).map((x) => x.nolar)).toEqual([[6, 1], [5], [4], [3], [2]]);
  });
  it('işlem iletisi açılır; Geri al tuş sütununda yazıyorsa aynı ileti ayrıca açılmaz', () => {
    const l = [geriAl('ileti:1'), { anahtar: 'ileti:2', ton: 'sirada', kapat: () => undefined }];
    expect(adlar(yuzenler(l, g))).toEqual(['ileti:2']);
    expect(adlar(yuzenler(l, { ...g, geriAlTusta: false }))).toEqual(['ileti:1', 'ileti:2']);
  });
  it('kapatılan aynı işte açılmaz; başka işte ya da tonu ağırlaşınca açılır', () => {
    const uyari = { anahtar: 'hz', ton: 'durakli' };
    const kapatilan = new Set([yuzenKimligi('IE-1', uyari)]);
    expect(yuzenler([uyari], { ...g, kapatilan })).toEqual([]);
    expect(adlar(yuzenler([uyari], { ...g, is: 'IE-2', kapatilan }))).toEqual(['hz']);
    expect(adlar(yuzenler([{ ...uyari, ton: 'durdu' }], { ...g, kapatilan }))).toEqual(['hz']);
  });
  it('engel kendiliğinden kapanmaz; uyarı kapanır; işlem iletisinin süresi kendi kaydındadır', () => {
    expect(yuzenSureliMi({ anahtar: 'a', ton: 'durdu' })).toBe(false);
    expect(yuzenSureliMi({ anahtar: 'a', ton: 'ayar' })).toBe(true);
    expect(yuzenSureliMi({ anahtar: 'a', ton: 'ayar', kapat: () => undefined })).toBe(false);
  });
  it('art arda sayımda yalnız en yeni Geri al iletisi sayılır; ötekiler durur', () => {
    const l = [geriAl('ileti:3'), { anahtar: 'ret', ton: 'durdu', kapat: () => undefined }, geriAl('ileti:2'), geriAl('ileti:1')];
    expect(adlar(gecerliIletiler(l))).toEqual(['ileti:3', 'ret']);
  });
  it('Geri al iletisi bildirim sayısını değiştirmez; ret ve uyarı sayılır', () => {
    expect(bildirimAdedi([geriAl('ileti:1')])).toBe(0);
    expect(bildirimAdedi([geriAl('ileti:2'), { anahtar: 'ret', ton: 'durdu', kapat: () => undefined }, { anahtar: 'not', ton: 'ayar' }])).toBe(2);
  });
  it('rozet 99\'a kadar sayıyı, sonrasında "99+" yazar', () => {
    expect([1, 99, 100, 120].map(rozetYazisi)).toEqual(['1', '99', '99+', '99+']);
  });
});

describe('4637: açılır sekme adı ve vardiya bitişine kalan', () => {
  it('teknik resim sekmesi 3B modeli de adında taşır; öteki sekmeler adını korur', () => {
    expect(acilirSekmeAdi({ id: 'draw', l: 'Teknik Resim' })).toBe('Resim ve ölçü');
    expect(acilirSekmeAdi({ id: 'tl', l: 'Talimatlar' })).toBe('Talimatlar');
  });
  it('vardiya bitişine kalan dakika; tanımsız, vardiya dışı ya da bitmiş vardiyada yok', () => {
    const simdi = Date.UTC(2026, 11, 19, 10, 0);
    const v = { tanimsiz: false, name: 'Gündüz', e: simdi + 95 * 60_000 };
    expect(vardiyaKalaniMetni(v, simdi)).toBe('1 sa 35 dk');
    expect(vardiyaKalaniMetni({ ...v, tanimsiz: true }, simdi)).toBeNull();
    expect(vardiyaKalaniMetni({ ...v, name: '—' }, simdi)).toBeNull();
    expect(vardiyaKalaniMetni({ ...v, e: simdi }, simdi)).toBeNull();
  });
});

describe('4637 vardiya hedefi (ortak uretimHedefi)', () => {
  const S = Date.UTC(2026, 11, 20, 5, 0);
  const vardiya = { s: S, e: S + 8 * 3600e3, breaks: [{ s: S + 4 * 3600e3, e: S + 4.5 * 3600e3 }], tanimsiz: false, name: 'Sabah' };
  const is = { state: 'running', cycle: 60, target: 1000, good: 50, empty: false } as const;
  it('başlayan işte kalan vardiyadan (mola düşülür) ve çevrimden hedef; yapılan başlangıçtan beri iyi sayıdır', () => {
    const h = vardiyaHedefi({ vardiya, is, baslangic: { at: S + 3600e3, good: 40 }, an: S + 2 * 3600e3 });
    expect(h).toMatchObject({ hedef: 390, yapilan: 10 });
    expect(vardiyaHedefiMetni(h!)).toBe('Vardiya hedefi 10 / 390 · 50 geride');
  });
  it('hedef emrin kalanını aşmaz; hazırlıkta kalan ayar süresi düşülür', () => {
    expect(vardiyaHedefi({ vardiya, is: { ...is, target: 70 }, baslangic: { at: S, good: 50 }, an: S })?.hedef).toBe(20);
    expect(vardiyaHedefi({ vardiya, is: { ...is, state: 'setup', setup: 30 }, baslangic: { at: S, good: 50 }, an: S })?.hedef).toBe(420);
  });
  it('başlamamış ya da boş işte hedef yok; vardiya dışında ve çevrimsiz işte nedeni yazar', () => {
    expect(vardiyaHedefi({ vardiya, is: { ...is, state: 'queued' }, baslangic: null, an: S })).toBeNull();
    expect(vardiyaHedefi({ vardiya, is: { ...is, empty: true }, baslangic: null, an: S })).toBeNull();
    // 4755: işlenecek parçası kalmayan CORE işinde hedef satırı yoktur; hedefi girilmemiş yerel işte süreden hesaplanır.
    expect(vardiyaHedefi({ vardiya, is: { ...is, target: 0, pkg: { tmi: { isEmriId: 7 } } as unknown as Is['pkg'] }, baslangic: null, an: S })).toBeNull();
    expect(vardiyaHedefi({ vardiya, is: { ...is, target: 0 }, baslangic: { at: S, good: 50 }, an: S })?.hedef).toBeGreaterThan(0);
    expect(vardiyaHedefiMetni(vardiyaHedefi({ vardiya: { ...vardiya, name: '—' }, is, baslangic: null, an: S })!)).toBe('Vardiya dışında hedef verilmez');
    expect(vardiyaHedefiMetni(vardiyaHedefi({ vardiya, is: { ...is, cycle: 0 }, baslangic: null, an: S })!)).toBe('Çevrim süresi yok');
  });
  it('5004: kayıt okunup iş başı bulunamazsa nedeni yazar; okunmadıysa, iş yeni başladıysa ya da başlamadıysa yazmaz', () => {
    const g = { vardiya, is, baslangic: null, an: S + 3600e3, since: S, kayitOkundu: true };
    expect(vardiyaHedefiSatiri(g)).toEqual({ metin: 'Hedef yok · başlama kaydı bulunamadı', geride: false });
    expect(vardiyaHedefiSatiri({ ...g, since: null })?.metin).toContain('bulunamadı');
    expect(vardiyaHedefiSatiri({ ...g, kayitOkundu: false })).toBeNull();
    expect(vardiyaHedefiSatiri({ ...g, since: g.an - 2000 })).toBeNull();
    expect(vardiyaHedefiSatiri({ ...g, is: { ...is, state: 'queued' } })).toBeNull();
    expect(vardiyaHedefiSatiri({ ...g, vardiya: { ...vardiya, name: '—' } })?.metin).toBe('Vardiya dışında hedef verilmez');
    expect(vardiyaHedefiSatiri({ ...g, baslangic: { at: S, good: 50 } })).toEqual({ metin: 'Vardiya hedefi 0 / 450 · 60 geride', geride: true });
  });
  it('4876: başı okunmamış işte hedef uydurulmaz; eksi düzeltme yapılanı sıfırın altına indirmez', () => {
    expect(vardiyaHedefi({ vardiya, is, baslangic: null, an: S + 3600e3 })).toBeNull();
    expect(vardiyaHedefi({ vardiya, is: { ...is, good: 38 }, baslangic: { at: S, good: 40 }, an: S + 3600e3 })).toMatchObject({ yapilan: 0 });
  });
});

describe('4876 vardiya başı terminal kaydından', () => {
  const S = Date.UTC(2026, 11, 20, 5, 0);
  const olay = (at: number, state: string, pkgId = 'tmi-ie-7-p1') => ({ at, state, orderNo: 'ORN-1', pkgId });
  const sayim = (at: number, delta: number, pkgId = 'tmi-ie-7-p1', kind = 'good') => ({ at, delta, kind, orderNo: 'ORN-1', pkgId });
  const is = { no: 'ORN-1', pkgId: 'tmi-ie-7-p1', good: 20 };
  it('vardiyada başlayan işte ilk başlama; durup sürmesi başı kaydırmaz', () => {
    const k = { ev: [olay(S + 9e6, 'running'), olay(S + 6e6, 'stopped'), olay(S + 3e6, 'setup'), olay(S + 1e6, 'queued')], cn: [sayim(S + 4e6, 6), sayim(S + 5e6, -1), sayim(S + 5e6, 3, 'tmi-ie-7-p1', 'scrap')] };
    expect(vardiyaBasiKayittan(k, is, S)).toEqual({ at: S + 3e6, good: 15 });
  });
  it('önceki vardiyadan süren işte vardiya başı; ondan önceki sayım yapılana girmez', () => {
    const k = { ev: [olay(S - 9e6, 'running'), olay(S + 6e6, 'running')], cn: [sayim(S - 1, 9), sayim(S, 4)] };
    expect(vardiyaBasiKayittan(k, is, S)).toEqual({ at: S, good: 16 });
  });
  it('öteki payın kaydı karışmaz; başlama kaydı yoksa null', () => {
    const k = { ev: [olay(S + 1e6, 'running', 'tmi-ie-7-p2')], cn: [sayim(S + 2e6, 5, 'tmi-ie-7-p2')] };
    expect(vardiyaBasiKayittan(k, is, S)).toBeNull();
    expect(vardiyaBasiKayittan({ ev: [...k.ev, olay(S + 1e6, 'running')], cn: k.cn }, is, S)).toEqual({ at: S + 1e6, good: 20 });
  });
  it('sunucudan yalnız bütün adımın başı istenir; pay, emir paketi ve yerel iş kayıttan', () => {
    expect(['tmi-ie-7', 'tmi-ie-7-p1', 'tmi-ue-7', 'yerel'].map((id) => sunucuIsEmriId({ id }))).toEqual([7, null, null, null]);
  });
});

describe('4876 devir notu', () => {
  const T = Date.UTC(2026, 11, 20, 5, 0);
  const n = (note: string, at: number) => ({ note, by: 'ORN', at });
  it('istasyonun kendi notu önce; yoksa istasyonsuz eski not yeri bilinmediği söylenerek; 12 saatten eski not görünmez', () => {
    expect(devirNotuAnahtari('ORN-T1')).toBe('handover:ORN-T1');
    expect(gosterilecekDevir(n('kendi', T - 1), n('eski', T), T)).toMatchObject({ note: 'kendi', yersiz: false });
    expect(gosterilecekDevir(null, n('eski', T - 1), T)).toMatchObject({ note: 'eski', yersiz: true });
    expect(gosterilecekDevir(n('kendi', T - 12 * 3600e3), n('eski', T - 1), T)?.note).toBe('eski');
    expect(gosterilecekDevir(n('kendi', T - 12 * 3600e3), n('eski', T - 12 * 3600e3), T)).toBeNull();
    expect([devirBasligi({ yersiz: false }), devirBasligi({ yersiz: true })]).toEqual(['Önceki vardiyadan not', 'Önceki vardiyadan not (istasyonu bilinmiyor)']);
  });
});

// Ölçümün Geri al'ı kendi yazdığını döndürür; arada başkasının yazdığı ölçü silinmez.
describe('olcumuGeriAl', () => {
  const m = (v: number, at: number, who: 'op' | 'q' = 'op') => ({ v, ok: true, at, who });
  it('kendi ölçüsünü siler ya da eskisine döndürür, arada gelen kalite ölçüsünü bırakır', () => {
    const once = { 1: m(20, 1) }, yazilan = { 1: m(20.01, 2), 3: m(5, 2) }, kalite = m(30.4, 3, 'q');
    expect(olcumuGeriAl({ ...yazilan, 2: kalite }, once, yazilan)).toEqual({ olcumler: { 1: once[1], 2: kalite }, geriAlinan: ['1', '3'] });
  });
  it('aynı ölçüyü arada kalite ölçtüyse kalitenin değeri kalır', () => {
    const kalite = m(20.3, 3, 'q');
    expect(olcumuGeriAl({ 1: kalite }, {}, { 1: m(20.01, 2) })).toEqual({ olcumler: { 1: kalite }, geriAlinan: [] });
  });
  it('sıfırlanan liste geri gelir', () => {
    expect(olcumuGeriAl({}, { 1: m(20, 1) }, {})).toEqual({ olcumler: { 1: m(20, 1) }, geriAlinan: [] });
  });
});
