import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BuyukTus, DurumBandi, SayacKarti, SeyrekTuslar, SikTuslar } from './IsEkrani.tsx';
import { biterAni, isEkraniDuzeni, parcaSuresi, sureEkle, tempo } from './is-ekrani.ts';
import { bosIs, tekTusDuzeni } from './kurallar.ts';
import type { SayimTusu } from './Parcalar.tsx';
import { DUZELT_KILIDI_MS, TUS_KILIDI_MS } from './tus-kilidi.ts';

// 5148 D1: tek büyük tuş hep aynı yerde; kilit, basılı tutma, hedef kuralı ve Düzelt.
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

type S = Parameters<typeof isEkraniDuzeni>[1];
const S0: S = { beklemede: false, hedefDolu: false, hedefKipi: 'durdur', iyiVar: true, hurdaVar: true, smartesSayim: false, eksikAdet: 0 };
const duzen = (durum: string, ek: Partial<S> = {}) => isEkraniDuzeni(durum, { ...S0, ...ek });
const ad = (x: ReturnType<typeof duzen>['buyuk']) => (x === null ? null : x.tur === 'durum' ? x.d.etiket : x.tur);
const sayac = () => { const l: string[] = []; return { l, tus: (etiket: string, simge: SayimTusu['simge'] = 'plus', ton: SayimTusu['ton'] = 'iyi'): SayimTusu => ({ etiket, simge, ton, kapali: false, bas: () => { l.push(etiket); } }) }; };
const gec = (ms: number) => { act(() => { vi.advanceTimersByTime(ms); }); };

describe('tuş düzeni', () => {
  it('5439: gelen parçanın işi yeni iş gibi başlatılmaz, "Devam et" denir; başlayınca tuşlar bugünkü gibidir', () => {
    expect([ad(duzen('queued').buyuk), ad(duzen('queued', { gelen: true }).buyuk)]).toEqual(['İşi Başlat', 'Devam et']);
    for (const durum of ['running', 'paused', 'stopped', 'done']) expect(duzen(durum, { gelen: true })).toEqual(duzen(durum));
  });
  it.each([
    ['queued', 'İşi Başlat', ['Hazırlık', 'cagri'], null],
    ['setup', 'İşi Başlat', ['hurda', 'Durdur'], null],
    ['running', 'iyi', ['hurda', 'Durdur'], 'İşi bitir'],
    ['paused', 'Devam et', ['hurda', 'cagri'], 'İşi bitir'],
    ['stopped', 'Devam et', ['cagri'], 'İşi bitir'],
    ['done', 'Sıradaki işi aç', ['cagri'], null],
  ])('%s: büyük tuş %s', (durum, buyuk, sik, bitir) => {
    const d = duzen(durum);
    expect(ad(d.buyuk)).toBe(buyuk);
    expect(d.sik.map(ad)).toEqual(sik);
    expect(d.bitir?.etiket ?? null).toBe(bitir);
  });
  it('duruştan devam, durumun kendi eylemini korur', () => {
    expect(duzen('stopped').buyuk).toMatchObject({ d: { eylem: 'restart' } });
    expect(duzen('paused').buyuk).toMatchObject({ d: { eylem: 'resume' } });
  });
  it.each([['durdur', false], ['sor', true], ['gec', true]] as const)('hedef dolu, kural %s: büyük tuş bitirir, Fazla +1 %s', (hedefKipi, fazla) => {
    const d = duzen('running', { hedefDolu: true, hedefKipi });
    expect(ad(d.buyuk)).toBe('Hedef doldu, işi bitir');
    expect(d.buyuk).toMatchObject({ d: { tut: true } });
    expect(d.fazla).toBe(fazla);
    expect(d.sik.map(ad)).toEqual(['hurda', 'Durdur']);
    expect(d.bitir).toBeNull();
  });
  it('hedefsiz işte İyi +1 kalır, Bitir seyrek sıradadır; parça kalmadıysa büyük tuş bitirir', () => {
    expect(ad(duzen('running', { hedefsiz: true }).buyuk)).toBe('iyi');
    expect(duzen('running', { hedefsiz: true }).bitir?.eylem).toBe('finish');
    expect(ad(duzen('running', { hedefDolu: true, parcaYok: true }).buyuk)).toBe('Parça kalmadı, işi bitir');
  });
  it('eksik bitmiş işte büyük tuş Devam et, sıradaki iş ikincil sırada', () => {
    const d = duzen('done', { eksikBitti: true, eksikAdet: 3 });
    expect(ad(d.buyuk)).toBe('Devam et · 3 adet eksik');
    expect(d.siradaki?.eylem).toBe('next');
    expect(duzen('done').siradaki).toBeNull();
  });
  it('sayımı SmartES’ten gelen işte büyük tuşun yeri bilgi, Bitir ve Durdur durur', () => {
    const d = duzen('running', { smartesSayim: true, iyiVar: false });
    expect(ad(d.buyuk)).toBe('bilgi');
    expect(d.bitir?.eylem).toBe('finish');
    expect(d.toplu && d.duzelt).toBe(true);
    expect(duzen('stopped').toplu || duzen('stopped').duzelt || duzen('queued').toplu).toBe(false);
    expect(ad(duzen('running', { smartesIs: true }).buyuk)).toBe('bilgi');
    expect(duzen('running', { smartesIs: true }).sik).toEqual([]);
  });
  it('tekTusDuzeni’nin çizdiği hiçbir düğme kaybolmaz', () => {
    for (const durum of ['queued', 'setup', 'running', 'paused', 'stopped', 'done']) for (const hedefDolu of [false, true]) for (const hedefKipi of ['durdur', 'sor', 'gec'] as const) for (const smartesSayim of [false, true]) for (const eksikBitti of [false, true]) for (const beklemede of [false, true]) {
      const s = { ...S0, hedefDolu, hedefKipi, smartesSayim, eksikBitti, beklemede };
      const t = tekTusDuzeni(durum, { ...s, cagri: false }), d = isEkraniDuzeni(durum, s);
      const eylemler = (l: ReturnType<typeof duzen>['sik']) => l.map((x) => (x.tur === 'durum' ? `${x.d.eylem}:${String(!!x.d.kapali)}` : x.tur));
      const eski = [...eylemler([...(t.genis ? [t.genis] : []), ...t.alt]), ...(t.diger ? [`${t.diger.eylem}:${String(!!t.diger.kapali)}`] : [])];
      const yeni = [...eylemler([...(d.buyuk ? [d.buyuk] : []), ...d.sik]), ...[d.bitir, d.siradaki].flatMap((x) => (x ? [`${x.eylem}:${String(!!x.kapali)}`] : [])), ...(d.fazla ? ['iyi'] : [])];
      expect(eski.filter((x) => !yeni.includes(x)), `${durum} ${JSON.stringify(s)}`).toEqual([]);
    }
  });
});

describe('büyük tuş', () => {
  const kur = () => {
    const k = sayac(), eylemler: string[] = [];
    const ciz = (isAnahtari: string, d = duzen('running')) => <BuyukTus duzen={d} isAnahtari={isAnahtari} iyi={k.tus('İyi +1')} eylem={(x) => { eylemler.push(`${isAnahtari}:${x.eylem}`); }} erken={() => undefined} bilgi="Sayım SmartES’ten" not={null} altYazi="ORN-CNC-1'de başlayacak" />;
    return { k, eylemler, ciz };
  };
  const tus = () => screen.getByRole('button');
  it('aynı işte art arda 20 dokunuş 20 sayım', () => {
    const { k, ciz } = kur(); render(ciz('A'));
    for (let i = 0; i < 20; i++) fireEvent.click(tus());
    expect(k.l).toHaveLength(20);
  });
  it('İşi Başlat’a çift dokunma sayım yazmaz; kilit bitince sayar', () => {
    const { k, eylemler, ciz } = kur(); const r = render(ciz('A', duzen('queued')));
    expect(tus().textContent).toContain("ORN-CNC-1'de başlayacak");
    fireEvent.click(tus()); r.rerender(ciz('A')); fireEvent.click(tus());
    expect([eylemler, k.l]).toEqual([['A:start'], []]);
    gec(TUS_KILIDI_MS - 1); fireEvent.click(tus()); expect(k.l).toEqual([]);
    gec(1); fireEvent.click(tus()); expect(k.l).toEqual(['İyi +1']);
  });
  it('yazı aynı kalıp iş değişince de kilitlenir', () => {
    const { k, ciz } = kur(); const r = render(ciz('A'));
    fireEvent.click(tus()); r.rerender(ciz('B')); fireEvent.click(tus());
    expect(k.l).toEqual(['İyi +1']);
    gec(TUS_KILIDI_MS); fireEvent.click(tus()); expect(k.l).toHaveLength(2);
  });
  it.each([
    ['iş değişir', 'B', duzen('running', { hedefDolu: true })],
    ['hedef değişir', 'A', duzen('running')],
    ['iş durur', 'A', duzen('stopped')],
  ])('Bitir basılıyken %s: bitirme yazılmaz', (_ad, is, sonra) => {
    const { eylemler, ciz } = kur(); const r = render(ciz('A', duzen('running', { hedefDolu: true })));
    fireEvent.pointerDown(tus()); gec(600); r.rerender(ciz(is, sonra)); gec(3000);
    expect(eylemler).toEqual([]);
  });
  it('Bitir 1,2 saniye basılınca bir kez yazar; odak giderse yazmaz', () => {
    const { eylemler, ciz } = kur(); render(ciz('A', duzen('running', { hedefDolu: true })));
    fireEvent.pointerDown(tus()); gec(600); fireEvent.blur(tus()); gec(2000); expect(eylemler).toEqual([]);
    fireEvent.pointerDown(tus()); gec(1400); expect(eylemler).toEqual(['A:finish']);
  });
  it('sayımı SmartES’ten gelen işte yer boş kalmaz, bilgi yazar', () => {
    const { ciz } = kur(); render(ciz('A', duzen('running', { smartesSayim: true })));
    expect(screen.queryByRole('button')).toBeNull(); expect(screen.getByRole('status').textContent).toBe('Sayım SmartES’ten');
  });
});

describe('sık ve seyrek tuşlar', () => {
  it('Durdur tek dokunuşla eylemi çağırır', () => {
    const k = sayac(), eylemler: string[] = [];
    render(<SikTuslar duzen={duzen('running')} iyi={null} hurda={k.tus('Hatalı', 'trash', 'hurda')} eylem={(d) => { eylemler.push(d.eylem); }} cagir={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Durdur' })); fireEvent.click(screen.getByRole('button', { name: 'Hatalı' }));
    expect([eylemler, k.l]).toEqual([['stop'], ['Hatalı']]);
  });
  const seyrek = (k: ReturnType<typeof sayac>, is = 'A', d = duzen('running'), hal = 'running|30') => (
    <><SeyrekTuslar duzen={d} isAnahtari={is} isHali={hal} iyi={k.tus('Fazla +1')} toplu={k.tus('Toplu giriş', 'layers', 'duz')} eksiler={[k.tus('İyi −1', 'minus', 'duz')]} eylem={(x) => { k.l.push(x.eylem); }} erken={() => undefined} sayiYaz={() => { k.l.push('sayı'); }} /><p>dışarı</p></>
  );
  const duzeltAcik = () => screen.queryByRole('group', { name: 'Sayımı düzelt' }) !== null;
  it('Düzelt eksiyi açar; Esc, dışarı basma ve iş değişince kapanır', () => {
    const k = sayac(); const r = render(seyrek(k)); const ac = () => { fireEvent.click(screen.getByRole('button', { name: 'Düzelt' })); gec(DUZELT_KILIDI_MS); };
    expect(screen.queryByRole('button', { name: 'İyi −1' })).toBeNull();
    ac(); fireEvent.click(screen.getByRole('button', { name: 'İyi −1' })); expect(k.l).toEqual(['İyi −1']); expect(duzeltAcik()).toBe(true);
    expect(screen.queryByRole('button', { name: 'Fazla +1' })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' }); expect(duzeltAcik()).toBe(false);
    ac(); fireEvent.pointerDown(screen.getByText('dışarı')); expect(duzeltAcik()).toBe(false);
    ac(); r.rerender(seyrek(k, 'B')); expect(duzeltAcik()).toBe(false);
  });
  it('Düzelt’e çift dokunma onun yerine gelen düğmeye basmaz', () => {
    const k = sayac(); render(seyrek(k, 'A', duzen('running', { hedefDolu: true, hedefKipi: 'gec' })));
    fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
    const hepsi = () => { for (const ad of ['İyi −1', 'Fazla +1', 'Sayıyı yaz']) fireEvent.click(screen.getByRole('button', { name: ad })); };
    hepsi(); gec(DUZELT_KILIDI_MS - 1); hepsi(); expect(k.l).toEqual([]);
    gec(1); fireEvent.click(screen.getByRole('button', { name: 'İyi −1' })); expect(k.l).toEqual(['İyi −1']);
  });
  it.each([
    ['iş değişir', 'B', 'running|30', 'running'],
    ['hedef değişir', 'A', 'running|40', 'running'],
    ['iş durur', 'A', 'stopped|30', 'stopped'],
    ['iş duraklar', 'A', 'paused|30', 'paused'],
  ])('küçük Bitir basılıyken %s: bitirme yazılmaz', (_ad, is, hal, durum) => {
    const k = sayac(); const r = render(seyrek(k)); const b = () => screen.getByRole('button', { name: /^İşi bitir/ });
    fireEvent.pointerDown(b()); gec(600); r.rerender(seyrek(k, is, duzen(durum), hal)); gec(3000); expect(k.l).toEqual([]);
    fireEvent.pointerDown(b()); gec(1400); expect(k.l).toEqual(['finish']);
  });
  it('beklemedeki emirde büyük tuş basılmaz', () => {
    const basilan = vi.fn();
    render(<BuyukTus duzen={duzen('queued', { beklemede: true })} isAnahtari="A" iyi={null} eylem={basilan} erken={() => undefined} bilgi={null} not={null} altYazi={null} />);
    const b = screen.getByRole<HTMLButtonElement>('button'); fireEvent.click(b); expect([b.disabled, basilan.mock.calls.length]).toEqual([true, 0]);
  });
  it('hedef dolunca Fazla +1 Düzelt’in içindedir', () => {
    const k = sayac(); render(seyrek(k, 'A', duzen('running', { hedefDolu: true, hedefKipi: 'gec' })));
    fireEvent.click(screen.getByRole('button', { name: 'Düzelt' })); gec(DUZELT_KILIDI_MS); fireEvent.click(screen.getByRole('button', { name: 'Fazla +1' }));
    expect(k.l).toEqual(['Fazla +1']);
  });
});

describe('sayaç ve bant', () => {
  it('tempo: üç parçadan az ise plan; planın çok altındaki aralıklar sayılmaz', () => {
    expect(tempo([], 0)).toBeNull();
    expect(tempo([30, 32], 60)).toEqual({ sn: 60, parca: null });
    expect(tempo([1, 1, 1, 1, 1], 60)).toEqual({ sn: 60, parca: null });
    expect(tempo([1, 50, 60, 70], 60)).toEqual({ sn: 60, parca: 3 });
  });
  it('parça süresi yalnız tek parçadan ölçülür; toplu giriş ve hızlı basış girmez, son beşi tutulur', () => {
    expect(sureEkle([], 10, 3000)).toEqual([]);
    expect([1, 1, 1, 1].reduce<readonly number[]>((l) => sureEkle(l, 1, 200), sureEkle([], 1, 40_000))).toEqual([40]);
    expect([1, 2, 3, 4, 5, 6].reduce<readonly number[]>((l, n) => sureEkle(l, 1, n * 1000), [])).toEqual([2, 3, 4, 5, 6]);
  });
  it('biter saati yalnız çalışırken ve kalan varken', () => {
    const t = { sn: 60, parca: null };
    expect(biterAni(0, 2, t, true)).toBe(120_000);
    for (const [k, c, x] of [[2, false, t], [0, true, t], [null, true, t], [2, true, null]] as const) expect(biterAni(0, k, x, c)).toBeNull();
    expect([parcaSuresi(34), parcaSuresi(3725)]).toEqual(['0:34', '1:02:05']);
  });
  const is = { ...bosIs({ l: 'Deneme' }), empty: false, no: 'UE-ORN-1', part: 'ORN burç', op: 'Op 10', target: 30, good: 4, cycle: 0, state: 'running' as const };
  it('bilinmeyen değer çizgi; Geri al neyi geri aldığını yazar', () => {
    const yap = vi.fn();
    const { container } = render(<SayacKarti is={is} hatali={null} kalan={26} toplam={30} yanEtiket="Hatalı" birim="adet" etiket="İyi parça" cevrim={{ gecen: () => 0, son: () => 0, sayac: () => 0, sureler: () => [] }} duzelt={null} geriAl={{ metin: 'İyi parça +1 · 4', is: 'UE-ORN-1', yap }} />);
    expect([...container.querySelectorAll('dl > div')].map((x) => x.textContent)).toEqual(['Hatalı—', 'Kalan26', 'Toplam30', 'Son parça—plan —', 'Biter—']);
    fireEvent.click(screen.getByRole('button', { name: 'Geri al: İyi parça +1 · 4 · UE-ORN-1' })); expect(yap).toHaveBeenCalledOnce();
  });
  it('bant durumu, nedeni, işi ve makineyi yazar', () => {
    render(<DurumBandi adim={{ sira: 2, toplam: 4 }} is={{ ...is, state: 'stopped' }} oz={{ durum: 'durdu', simge: 'stop', kelime: 'Duruş', neden: 'Takım kırıldı', adim: null, adimKisa: null }} since={null} makine="ORN-CNC-1" ac={() => undefined} rotaAc={() => undefined} />);
    expect(screen.getByRole('status').textContent).toBe('DuruşTakım kırıldı');
    expect(screen.getByRole('heading').textContent).toBe('UE-ORN-1');
    expect(screen.getByRole('button', { name: /rotayı aç/ }).textContent).toBe('Op 10 · adım 2/4');
    expect(screen.getByRole('region').textContent).toContain('ORN-CNC-1');
  });
  it('kontrol lotuna bölünmüş işte bant hangi lotta çalışıldığını yazar; planda bölünmüş işte yazmaz', () => {
    const bant = (parca: object) => render(<DurumBandi adim={null} is={{ ...is, pkg: { tmi: { parca } } as never }} oz={{ durum: 'calisiyor', simge: 'play', kelime: 'Çalışıyor', neden: null, adim: null, adimKisa: null }} since={null} makine={null} ac={() => undefined} rotaAc={() => undefined} />);
    const lotlu = bant({ no: 1002, adet: 15, toplam: 3, lot: { sira: 2, toplam: 3 } });
    expect(lotlu.container.textContent).toContain('Lot 2 / 3');
    expect(lotlu.container.textContent).not.toContain('1002');
    lotlu.unmount();
    expect(bant({ no: 2, adet: 15, toplam: 3 }).container.textContent).not.toContain('Lot');
  });
});
