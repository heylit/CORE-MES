import { describe, expect, it } from 'vitest';
import { HAZIRLIK_DURDU } from '../../../../../../arkon/web/src/data/biten-is.ts';
import type { IsinMalzemeOzeti, IsinMalzemesi } from '../../../stok/disari.ts';
import { akisKarari, type AkisGirdisi } from './is-akisi.ts';

const YOK = { satir: 0, adet: 0 };
const pay = (adet: number | null, satir = 1) => ({ satir, adet });
const ozet = (ek: Partial<IsinMalzemeOzeti> = {}, liste: 'okundu' | 'okunuyor' | 'okunamadi' = 'okundu'): IsinMalzemesi => ({
  hal: 'okundu', ozet: { girdi: 1, gelen: YOK, elde: 30, eksik: 0, bekleyen: null, elden: null, hazir: YOK, fason: YOK, burada: YOK, depoda: YOK, belirsiz: YOK, kalite: YOK, edilen: 0, ...ek }, liste,
});
const girdi = (ek: Partial<AkisGirdisi> = {}): AkisGirdisi => ({ durum: 'running', iyi: 3, hedef: 30, kalan: Math.max(0, (ek.hedef ?? 30) - (ek.iyi ?? 3)), hazirlik: { hal: 'okundu', eksik: 0, zorunlu: 0 }, ayar: { sureDk: null, yapildi: true }, uretimAcik: true, malzeme: ozet(), ...ek });
const karar = (ek: Partial<AkisGirdisi>) => {
  const l = akisKarari(girdi(ek));
  expect(l.map((a) => a.ad)).toEqual(['Teslim al', 'Hazırlık', 'Üretim', 'Teslim et']);
  expect(l.filter((a) => a.hal === 'simdi').length).toBeLessThanOrEqual(1);
  return { al: l[0]!, hazirlik: l[1]!, uretim: l[2]!, et: l[3]!, simdi: l.find((a) => a.hal === 'simdi')?.id ?? null };
};

describe('adımların durum yazısı', () => {
  it.each<[string, IsinMalzemesi, string, string]>([
    ['yetkisiz', { hal: 'yetki-yok' }, 'Yetki yok', 'kapali'],
    ['okunamadı', { hal: 'okunamadi' }, 'Okunmadı', 'uyari'],
    ['okunuyor', { hal: 'okunuyor' }, 'Okunuyor', 'sonra'],
    ['geldi, adedi belli', ozet({ gelen: pay(30), eksik: 30, elde: 0 }), '30 geldi', 'simdi'],
    ['geldi, adedi belirsiz', ozet({ gelen: pay(null) }), 'Geldi', 'simdi'],
    ['girdisiz adım', ozet({ girdi: 0, elde: null, eksik: null }), 'Gerekmez', 'bitti'],
    ['iş listede yok, liste yeniden okunuyor', ozet({ girdi: 0, elde: null, eksik: null }, 'okunuyor'), 'Okunuyor', 'sonra'],
    ['iş listede yok, okuma düştü', ozet({ girdi: 0, elde: null, eksik: null }, 'okunamadi'), 'Okunmadı', 'uyari'],
    ['iş listede yok ama yolda teslimi var', ozet({ girdi: 0, elde: null, eksik: null, gelen: pay(5) }, 'okunuyor'), '5 geldi', 'simdi'],
    ['eksik', ozet({ elde: 20, eksik: 10 }), '10 eksik', 'uyari'],
    ['istendi', ozet({ elde: 20, eksik: 10, bekleyen: 'istendi' }), '10 istendi', 'sonra'],
    ['yolda', ozet({ elde: 20, eksik: 10, bekleyen: 'yolda' }), '10 yolda', 'sonra'],
    ['hesaplanamıyor', ozet({ elde: null, eksik: null }), 'Elde ?', 'sonra'],
    ['yeterli', ozet({ elde: 27 }), 'Elde 27', 'bitti'],
    ['aynı istasyondaki önceki adımdan', ozet({ elde: 10, elden: 10 }), "OP10'dan burada: 10", 'bitti'],
    ['ek sayıya uyar', ozet({ elde: 4, elden: 20 }), "OP20'den burada: 4", 'bitti'],
  ])('Teslim al: %s', (_ad, malzeme, yazi, hal) => { const { al } = karar({ malzeme }); expect([al.yazi, al.hal]).toEqual([yazi, hal]); });
  it('biten işin adımı listeden düşünce Teslim al "Gerekmez" demez', () => {
    const { al } = karar({ durum: 'done', malzeme: ozet({ girdi: 0, elde: null, eksik: null }) });
    expect([al.yazi, al.hal]).toEqual(['Bitti', 'sonra']);
  });
  it('depoda duran parça Teslim et adımını ancak işin bütün parçası sayılınca bitirir', () => {
    const malzeme = ozet({ depoda: pay(30) });
    const yari = karar({ iyi: 3, malzeme: ozet({ depoda: pay(3) }) }).et, dolu = karar({ iyi: 30, malzeme }).et, biten = karar({ durum: 'done', iyi: 30, malzeme }).et;
    expect([[yari.yazi, yari.hal], [dolu.yazi, dolu.hal], [biten.yazi, biten.hal]]).toEqual([['3 depoda', 'sonra'], ['30 depoda', 'bitti'], ['30 depoda', 'bitti']]);
  });
  it('iş listede yokken yalnız Teslim al okunmamıştır: Teslim et ve Üretim bildiğini yazar', () => {
    const { et, uretim } = karar({ iyi: 30, malzeme: ozet({ girdi: 0, elde: null, eksik: null }, 'okunuyor') });
    expect([et.yazi, uretim.yazi]).toEqual(['Parça yok', 'Bitirin']);
  });

  it.each<[string, Partial<AkisGirdisi>, string, string]>([
    ['okunamadı sürüyorken de', { durum: 'setup', hazirlik: { hal: 'okunamadi' } }, 'Okunmadı', 'simdi'],
    ['sürüyor', { durum: 'setup' }, 'Sürüyor', 'simdi'],
    ['makine hazırlıkta durdu', { durum: HAZIRLIK_DURDU }, 'Durdu', 'simdi'],
    ['okunuyor', { hazirlik: { hal: 'okunuyor' } }, 'Okunuyor', 'sonra'],
    ['başlamadan eksik', { durum: 'queued', hazirlik: { hal: 'okundu', eksik: 2, zorunlu: 3 } }, '2 madde', 'simdi'],
    ['başlamışken eksik', { hazirlik: { hal: 'okundu', eksik: 2, zorunlu: 3 } }, '2 madde', 'uyari'],
    ['ayarı yapılıp başladı', {}, 'Tamam', 'bitti'],
    ['ayar kaydı olmadan başladı', { ayar: { sureDk: 60, yapildi: false } }, 'Ayar kaydı yok', 'sonra'],
    ['başladı, ayar bilgisi gelmedi', { ayar: { sureDk: 60, yapildi: null } }, 'Maddeler tamam', 'sonra'],
    ['başlamadı, ayar süresi tanımlı', { durum: 'queued', ayar: { sureDk: 60, yapildi: false } }, 'Ayar yapılmadı, 60\u00a0dk', 'sonra'],
    ['başlamadı, ayar süresi de madde de yok', { durum: 'queued', ayar: { sureDk: null, yapildi: false } }, 'Zorunlu madde yok', 'sonra'],
    ['başlamadı, maddeleri işaretli', { durum: 'queued', hazirlik: { hal: 'okundu', eksik: 0, zorunlu: 3 }, ayar: { sureDk: null, yapildi: null } }, 'Maddeler tamam', 'sonra'],
    ['ayarı yapıldı, sıraya döndü', { durum: 'queued', ayar: { sureDk: 60, yapildi: true } }, 'Ayar yapıldı', 'sonra'],
    ['madde eksikken ayar süresi yazılmaz', { durum: 'queued', hazirlik: { hal: 'okundu', eksik: 2, zorunlu: 3 }, ayar: { sureDk: 60, yapildi: false } }, '2 madde', 'simdi'],
  ])('Hazırlık: %s', (_ad, ek, yazi, hal) => { const { hazirlik } = karar(ek); expect([hazirlik.yazi, hazirlik.hal]).toEqual([yazi, hal]); });

  it.each<[string, Partial<AkisGirdisi>, string, string]>([
    ['bitti', { durum: 'done' }, 'Bitti', 'bitti'],
    ['sırada', { durum: 'queued' }, 'Başlamadı', 'simdi'],
    ['hazırlıkta', { durum: 'setup' }, 'Başlamadı', 'sonra'],
    ['durdu', { durum: 'stopped' }, 'Durdu', 'simdi'],
    ['ara verildi', { durum: 'paused' }, 'Ara verildi', 'simdi'],
    ['sürüyor', {}, '27 kaldı', 'simdi'],
    ['hedefsiz', { hedef: 0 }, '3 iyi', 'simdi'],
    ['hedef dolu, parça yok', { iyi: 30 }, 'Bitirin', 'simdi'],
    ['hedef dolu, hazır parça var', { iyi: 30, malzeme: ozet({ hazir: pay(30) }) }, 'Sayıldı', 'sonra'],
    ['hedef dolu, teslim okunamadı', { iyi: 30, malzeme: { hal: 'okunamadi' } }, 'Sayıldı', 'simdi'],
    ['hedef dolu, teslim okunuyor', { iyi: 30, malzeme: { hal: 'okunuyor' } }, 'Sayıldı', 'simdi'],
  ])('Üretim: %s', (_ad, ek, yazi, hal) => { const { uretim } = karar(ek); expect([uretim.yazi, uretim.hal]).toEqual([yazi, hal]); });

  it.each<[string, Partial<AkisGirdisi>, string, string]>([
    ['yetkisiz', { malzeme: { hal: 'yetki-yok' } }, 'Yetki yok', 'kapali'],
    ['hazır', { malzeme: ozet({ hazir: pay(3), fason: pay(1), kalite: pay(4) }) }, '3 hazır', 'bekler'],
    ['hazır, adedi belirsiz', { malzeme: ozet({ hazir: pay(null) }) }, 'Hazır', 'bekler'],
    ['okunamadı', { malzeme: { hal: 'okunamadi' } }, 'Okunmadı', 'uyari'],
    ['okunuyor', { malzeme: { hal: 'okunuyor' } }, 'Okunuyor', 'sonra'],
    ['fasona', { malzeme: ozet({ fason: pay(3), kalite: pay(4) }) }, '3 fasona', 'sonra'],
    ['yeri belirsiz', { malzeme: ozet({ belirsiz: pay(3) }) }, 'Yeri belirsiz', 'uyari'],
    ['aynı istasyonda sürecek', { malzeme: ozet({ burada: pay(3) }) }, '3 burada', 'sonra'],
    ['kalitede', { malzeme: ozet({ kalite: pay(4) }) }, '4 kalitede', 'sonra'],
    ['bitti ve teslim edildi', { durum: 'done', malzeme: ozet({ edilen: 30 }) }, 'Edildi', 'bitti'],
    ['bitti, teslim edilen yok', { durum: 'done' }, 'Parça yok', 'sonra'],
    ['sürerken teslim edilmiş', { malzeme: ozet({ edilen: 3 }) }, 'Parça yok', 'sonra'],
  ])('Teslim et: %s', (_ad, ek, yazi, hal) => { const { et } = karar(ek); expect([et.yazi, et.hal]).toEqual([yazi, hal]); });

  it('şeride sığmayan bilgi ekran okuyucuya kalır', () => {
    expect(karar({ malzeme: ozet({ hazir: pay(3), kalite: pay(4) }) }).et.ayrinti).toBe('4 kalitede');
    expect(karar({ durum: 'setup', hazirlik: { hal: 'okundu', eksik: 2, zorunlu: 3 } }).hazirlik.ayrinti).toBe('2 madde eksik');
  });
});

describe('şimdiki adım', () => {
  it.each<[string, Partial<AkisGirdisi>, string | null]>([
    ['gelen malzeme her şeyden önce', { durum: 'queued', hazirlik: { hal: 'okundu', eksik: 2, zorunlu: 3 }, malzeme: ozet({ gelen: pay(30) }) }, 'al'],
    ['başlamadan elde hiç yok', { durum: 'queued', hazirlik: { hal: 'okundu', eksik: 2, zorunlu: 3 }, malzeme: ozet({ elde: 0, eksik: 30, bekleyen: 'istendi' }) }, 'al'],
    ['başlamadan bir kısmı var', { durum: 'queued', malzeme: ozet({ elde: 5, eksik: 25 }) }, 'uretim'],
    ['başlamışken elde yok', { malzeme: ozet({ elde: 0, eksik: 27 }) }, 'uretim'],
    ['hazırlık durmuşken', { durum: HAZIRLIK_DURDU }, 'hazirlik'],
    ['üretim sürerken hazır parça', { malzeme: ozet({ hazir: pay(3) }) }, 'uretim'],
    ['hedef dolunca önce teslim', { iyi: 30, malzeme: ozet({ hazir: pay(30) }) }, 'et'],
    ['bitmiş işte teslim edilecek', { durum: 'done', iyi: 30, malzeme: ozet({ hazir: pay(30) }) }, 'et'],
    ['bitmiş ve teslim edilmiş', { durum: 'done', iyi: 30, malzeme: ozet({ edilen: 30 }) }, null],
    ['fasona giden şimdiki olmaz', { durum: 'done', malzeme: ozet({ fason: pay(3) }) }, null],
    ['yeri belirsiz şimdiki olmaz', { durum: 'done', malzeme: ozet({ belirsiz: pay(3) }) }, null],
    ['malzeme yetkisi yok', { malzeme: { hal: 'yetki-yok' } }, 'uretim'],
    ['başlatma kapalı', { durum: 'queued', uretimAcik: false }, null],
    ['sayım kapalı, hazır parça var', { uretimAcik: false, malzeme: ozet({ hazir: pay(3) }) }, 'et'],
  ])('%s', (_ad, ek, beklenen) => { expect(karar(ek).simdi).toBe(beklenen); });
});
