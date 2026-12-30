import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { DevreyeFisi, EmirFisleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { devreyeFisiParcalariniKur } from '../../ortak/arayuz/index.ts';
import { csvSatirlari } from '../../ortak/veri/csv-test-ortak.ts';
import { EmirFisleri, EmirFisleriBolumu } from './EmirFisleri.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 3175 a: emrin Fişler sekmesi. Veriler uydurmadır (ORN-).
const kart = (tur: EmirFisleriCevabi['kartlar'][number]['tur'], p: Partial<EmirFisleriCevabi['kartlar'][number]> = {}) => ({
  tur, no: null, belgeSayisi: 0, satirSayisi: 0, toplam: null, birim: null, sonHareket: null, logo: null, ...p,
});
const hareket = (id: number, tur: 'sarf' | 'fire', kaynak: 'terminal' | 'elle', miktar = '4') => ({
  id, zaman: '2030-01-02T08:00:00Z', tur, geriAlma: false, belgeNo: tur === 'sarf' ? 'SR-000101' : 'FR-000102', malzemeId: 7, malzemeKod: 'ORN-HM-01',
  malzemeAd: 'Örnek çubuk', birim: 'adet', partiEtiketi: 'ORN-LOT-1', miktar, kaynakKonumKod: 'ORN-A1', hedefKonumKod: null, opNo: 10, kaynak, kisiAd: 'Örnek Kişi', aciklama: null, duzeltilebilir: false,
});
const rezerve = (id: number, miktar: string, aciklama: string) => ({
  ...hareket(id, 'sarf', 'elle', miktar), tur: 'rezerve' as const, belgeNo: null, partiEtiketi: null, kaynakKonumKod: null, opNo: null, kaynak: 'emir' as const, aciklama,
});
const cevap = (dolu: boolean): EmirFisleriCevabi => ({
  kartlar: [
    kart('uretim_girisi', { no: 'UG-000100', belgeSayisi: 1, logo: 'bekliyor' }),
    kart('fire', dolu ? { no: 'FR-000102', belgeSayisi: 1, satirSayisi: 1, toplam: '1', birim: 'adet', sonHareket: '2030-01-02T08:00:00Z', logo: 'gonderilmez' } : {}),
    kart('sarf', dolu ? { no: 'SR-000101', belgeSayisi: 1, satirSayisi: 1, toplam: '4', birim: 'adet', sonHareket: '2030-01-02T08:00:00Z', logo: 'gonderildi' } : {}),
    kart('ambar'), kart('teslim'),
    kart('rezerve', dolu ? { belgeSayisi: 0, satirSayisi: 2, toplam: '0', birim: 'adet', sonHareket: '2030-01-03T08:00:00Z' } : {}),
  ],
  hareketler: dolu ? [hareket(1, 'sarf', 'terminal'), hareket(2, 'fire', 'elle', '1'), rezerve(1, '6', 'Emir açılışı'), rezerve(2, '-6', 'Emir iptal edildi')] : [],
  devreyeFisleri: [],
});
const mrp: MrpIhtiyaciCevabi = {
  hesaplanan: '2030-01-02T08:00:00Z', stokGorunur: false, satinAlmaGorunur: false, urunsuzEmir: 0,
  satirlar: [{
    malzeme: { id: 7, kod: 'ORN-HM-01', ad: 'Örnek çubuk', tur: 'hammadde', birim: 'adet' }, brut: 10, serbest: null, disarida: null, acikSiparis: null, net: null, emniyetPayi: null, fasondan: null,
    ihtiyacTarihi: '2030-01-05', eksikTarihi: null, emirler: ['ORN-E1'], acilanlar: [], acildi: false, revizyon: null, hazirLotlar: [],
  }],
};
const ekran = (mrpGorur: boolean) => [{ yol: '/e/:id', ekran: () => <EmirFisleri emirId={3} emirNo="ORN-E1" mrpGorur={mrpGorur} /> }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Emrin fişleri (3175)', () => {
  it('yeni emirde emir fişi numarasıyla, ambar ve teslim "ilk harekette açılır", rezerve "ayrılan yok"; liste boş', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/uretim-emirleri/3/fisler': () => json(200, cevap(false)) });
    ac(ekran(false), '/e/3');
    const kartlar = await screen.findByRole('region', { name: 'Emrin fişleri' });
    expect(within(kartlar).getAllByRole('button')).toHaveLength(6);
    expect(within(kartlar).getByText('UG-000100')).toBeTruthy();
    expect(within(kartlar).getAllByText('İlk harekette açılır')).toHaveLength(4);
    expect(within(kartlar).getByText('Ayrılan yok')).toBeTruthy();
    expect(within(kartlar).getAllByText("Logo'ya gitmez")).toHaveLength(6);
    expect(screen.getByText('Bu emrin henüz malzeme hareketi yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /MRP/ })).toBeNull();
  });

  it('5660: Malzeme sekmesinin altındaki bölüm ekrana yaklaşınca okunur; eski "Fişler" adresinden gelende hemen', async () => {
    let gor: ((l: { isIntersecting: boolean }[]) => void) | null = null;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(f: (l: { isIntersecting: boolean }[]) => void) { gor = f; }
      observe() { /* yok */ }
      disconnect() { /* yok */ }
    });
    const cagrilar = sunucuKur(OKUYUCU, { 'GET /stok/uretim-emirleri/3/fisler': () => json(200, cevap(false)) });
    const fisler = () => cagrilar.filter((c) => c.yol.includes('/fisler')).length;
    const bolum = (git: boolean) => [{ yol: '/e/:id', ekran: () => <EmirFisleriBolumu emirId={3} emirNo="ORN-E1" mrpGorur={false} git={git} /> }];
    ac(bolum(false), '/e/3');
    await screen.findByRole('region', { name: 'Fişler' });
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
    expect(fisler()).toBe(0);
    act(() => { gor?.([{ isIntersecting: false }]); });
    expect(screen.queryByRole('region', { name: 'Emrin fişleri' })).toBeNull();
    act(() => { gor?.([{ isIntersecting: true }]); });
    await screen.findByRole('region', { name: 'Emrin fişleri' });
    expect(fisler()).toBe(1);
    cleanup();
    ac(bolum(true), '/e/3');
    await screen.findByRole('region', { name: 'Emrin fişleri' });
  });

  it('5265: CSV kesirli miktarı ondalık virgülle yazar', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/uretim-emirleri/3/fisler': () => json(200, { ...cevap(true), hareketler: [hareket(1, 'sarf', 'elle', '12.5')] }) });
    ac(ekran(false), '/e/3');
    await screen.findByRole('table', { name: 'ORN-E1 malzeme hareketleri' });
    const [ilk] = await csvSatirlari('ORN-E1-hareketler');
    expect(ilk).toContain('"12,5"');
    expect(ilk).not.toContain('12.5');
  });

  it('devreye alma kartı ve süzgeci yalnız devreye alınmış emirde; satırlarına süzülür (4760)', async () => {
    const dolu = cevap(true);
    const devreye: EmirFisleriCevabi['hareketler'][number] = { ...hareket(9, 'sarf', 'elle', '7'), tur: 'devreye', belgeNo: 'DS-000009' };
    sunucuKur(OKUYUCU, { 'GET /stok/uretim-emirleri/3/fisler': () => json(200, { ...dolu, kartlar: [...dolu.kartlar, kart('devreye', { no: 'DS-000009', belgeSayisi: 1, satirSayisi: 1 })], hareketler: [...dolu.hareketler, devreye] }) });
    ac(ekran(false), '/e/3');
    fireEvent.click(await screen.findByRole('button', { name: /Devreye alma.*DS-000009/ }));
    const tablo = screen.getByRole('table', { name: 'ORN-E1 malzeme hareketleri' });
    expect(within(tablo).getAllByRole('row')).toHaveLength(2);
    expect(within(tablo).getByText('DS-000009')).toBeTruthy();
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /stok/uretim-emirleri/3/fisler': () => json(200, dolu) });
    ac(ekran(false), '/e/3');
    await screen.findByRole('button', { name: /Sarf.*SR-000101/ });
    expect(screen.queryByText('Devreye alma')).toBeNull();
  });

  it('dolu kart fiş no, satır ve toplam yazar; karta dokununca liste o türe süzülür; kaynak sunucudan', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/uretim-emirleri/3/fisler': () => json(200, cevap(true)) });
    ac(ekran(false), '/e/3');
    const sarf = await screen.findByRole('button', { name: /Sarf.*SR-000101/ });
    expect(sarf.textContent).toContain('1 satır · 4 adet');
    expect(sarf.textContent).toContain("Logo'da");
    const tablo = screen.getByRole('table', { name: 'ORN-E1 malzeme hareketleri' });
    expect(within(tablo).getAllByRole('row')).toHaveLength(5);
    expect(tablo.textContent).toContain('Terminal');
    expect(tablo.textContent).toContain('Elle');
    fireEvent.click(sarf);
    expect(sarf.getAttribute('aria-pressed')).toBe('true');
    expect(within(screen.getByRole('table', { name: 'ORN-E1 malzeme hareketleri' })).getAllByRole('row')).toHaveLength(2);
  });

  it('rezerve kartı ayırma ve kaldırmayı nedeniyle gösterir; Logo\'ya gitmez (3179 a)', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/uretim-emirleri/3/fisler': () => json(200, cevap(true)) });
    ac(ekran(false), '/e/3');
    const kartRezerve = await screen.findByRole('button', { name: /Rezerve.*Ayrılan yok/ });
    expect(kartRezerve.textContent).toContain('Ayrılan yok');
    expect(kartRezerve.textContent).toContain("Logo'ya gitmez");
    fireEvent.click(kartRezerve);
    const tablo = screen.getByRole('table', { name: 'ORN-E1 malzeme hareketleri' });
    expect(within(tablo).getAllByRole('row')).toHaveLength(3);
    expect(tablo.textContent).toContain('Ayrıldı · Emir açılışı');
    expect(tablo.textContent).toContain('Kaldırıldı · Emir iptal edildi');
    expect(tablo.textContent).toContain('Sistem');
  });

  it('MRP fişi yalnız planlama okuyana; açılınca hesap tablosu gelir, null bilinmiyor diye çizgi', async () => {
    const istekler = sunucuKur(OKUYUCU, {
      'GET /stok/uretim-emirleri/3/fisler': () => json(200, cevap(false)),
      'GET /plan/uretim-emirleri/3/mrp': () => json(200, mrp),
    });
    ac(ekran(true), '/e/3');
    const kartMrp = await screen.findByRole('button', { name: /MRP/ });
    expect(kartMrp.textContent).toContain("Logo'ya gitmez");
    fireEvent.click(kartMrp);
    const tablo = await screen.findByRole('table', { name: 'ORN-E1 MRP fişi' });
    expect(tablo.textContent).toContain('ORN-HM-01');
    expect(tablo.textContent).toContain('—');
    expect(istekler.some((i) => i.yol === '/plan/uretim-emirleri/3/mrp')).toBe(true);
  });

  it('4620 D7d2a: hazır lot notu brüt altında (plan MRP ile aynı metin)', async () => {
    const lot = { lotNo: 'UL-ORN-1', emirId: 3, emirNo: 'ORN-E1', emirAdet: 20, opNo: 20, adet: 5, dusulen: 0, neden: 'sartli' as const, dugum: null };
    sunucuKur(OKUYUCU, {
      'GET /stok/uretim-emirleri/3/fisler': () => json(200, cevap(false)),
      'GET /plan/uretim-emirleri/3/mrp': () => json(200, { ...mrp, stokGorunur: true, satirlar: [{ ...mrp.satirlar[0]!, hazirLotlar: [lot] }] }),
    });
    ac(ekran(true), '/e/3');
    fireEvent.click(await screen.findByRole('button', { name: /MRP/ }));
    const tablo = await screen.findByRole('table', { name: 'ORN-E1 MRP fişi' });
    expect(tablo.textContent).toContain("UL-ORN-1 OP20'de 5 adet şartlı, düşülmediORN-E1");
    expect(tablo.querySelector('.tc-mrp-sayi-not .tc-mrp-sayi-not-ek')?.textContent).toBe('ORN-E1');
  });

  it('4620 D7d1: yarı mamulün serbest stoğu altında farklı revizyon "sayılmadı" yazar (plan MRP ile aynı metin)', async () => {
    const ym = { ...mrp.satirlar[0]!, malzeme: { id: 8, kod: 'ORN-YM-01', ad: 'Örnek gövde', tur: 'yarimamul', birim: 'adet' }, serbest: 12,
      revizyon: { yururlukte: 'C', farkli: 4, farkliRevizyonlar: ['B'], bilinmiyor: 0 } };
    sunucuKur(OKUYUCU, {
      'GET /stok/uretim-emirleri/3/fisler': () => json(200, cevap(false)),
      'GET /plan/uretim-emirleri/3/mrp': () => json(200, { ...mrp, stokGorunur: true, satirlar: [ym] }),
    });
    ac(ekran(true), '/e/3');
    fireEvent.click(await screen.findByRole('button', { name: /MRP/ }));
    const tablo = await screen.findByRole('table', { name: 'ORN-E1 MRP fişi' });
    expect(tablo.textContent).toContain('Rev farklı (B) 4, sayılmadı');
    expect(tablo.textContent).not.toContain('Rev bilinmiyor');
  });

  it('4889 F31: işlerin fasonda duran malzemesi MRP fişinde serbestin altında yazar', async () => {
    const ym = { ...mrp.satirlar[0]!, malzeme: { id: 8, kod: 'ORN-YM-01', ad: 'Örnek gövde', tur: 'yarimamul', birim: 'adet' }, serbest: 12, disarida: 60 };
    sunucuKur(OKUYUCU, {
      'GET /stok/uretim-emirleri/3/fisler': () => json(200, cevap(false)),
      'GET /plan/uretim-emirleri/3/mrp': () => json(200, { ...mrp, stokGorunur: true, satirlar: [ym] }),
    });
    ac(ekran(true), '/e/3');
    fireEvent.click(await screen.findByRole('button', { name: /MRP/ }));
    const tablo = await screen.findByRole('table', { name: 'ORN-E1 MRP fişi' });
    expect(tablo.textContent).toContain('Ayrıca fasonda 60');
  });

  it('5221: fasondan dönecek miktar MRP fişinde net altında yazar', async () => {
    const ym = { ...mrp.satirlar[0]!, malzeme: { id: 8, kod: 'ORN-YM-01', ad: 'Örnek gövde', tur: 'yarimamul', birim: 'adet' }, serbest: 0, net: 0, fasondan: 10 };
    sunucuKur(OKUYUCU, {
      'GET /stok/uretim-emirleri/3/fisler': () => json(200, cevap(false)),
      'GET /plan/uretim-emirleri/3/mrp': () => json(200, { ...mrp, stokGorunur: true, satirlar: [ym] }),
    });
    ac(ekran(true), '/e/3');
    fireEvent.click(await screen.findByRole('button', { name: /MRP/ }));
    const tablo = await screen.findByRole('table', { name: 'ORN-E1 MRP fişi' });
    expect(tablo.textContent).toContain('10 adet fasondan gelecek, günü belirsiz');
  });

  it('okuma reddedilirse ileti çıkar, kart uydurulmaz', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/uretim-emirleri/3/fisler': () => json(403, { kod: 'YETKI_YOK', mesaj: 'Stok okuma yetkiniz yok.' }) });
    ac(ekran(false), '/e/3');
    await screen.findByText('Stok okuma yetkiniz yok.');
    expect(screen.queryByRole('region', { name: 'Emrin fişleri' })).toBeNull();
  });
});

describe('Devreye alma fişleri bölümü (4760 D4)', () => {
  const FIS: DevreyeFisi = {
    id: 9, no: 'DS-000009', tur: 'devreye_sarf', acilis: '2030-01-02T08:00:00Z', satirlar: [], logodaEski: false, istekBekliyor: false, gonderilebilir: true, vazgecilebilir: false, surum: 4,
    logo: { durum: 'gonderilmez', gonderimSekli: 'elle', neden: null, kayitNo: null, sonDeneme: null, sonrakiDeneme: null, denemeSayisi: 0, ardisikHata: 0 },
  };
  const YONETICI = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'ayarlar.yaz' as const] };
  const veri = (devreyeFisleri: DevreyeFisi[]): EmirFisleriCevabi => ({
    ...cevap(false), devreyeFisleri,
    hareketler: [{ ...hareket(41, 'sarf', 'elle', '50'), tur: 'devreye', duzeltilebilir: true }, { ...hareket(42, 'sarf', 'elle', '45'), tur: 'devreye', aciklama: 'ORN yanlış lot' }],
  });
  const kur = () => {
    devreyeFisiParcalariniKur({ Fisler: ({ fisler }) => <p>ORN fişler: {fisler.map((f) => f.no).join()}</p>, DuzeltPenceresi: ({ hareketId, kapat }) => <button type="button" onClick={kapat}>ORN pencere {hareketId}</button> });
  };
  afterEach(() => { devreyeFisiParcalariniKur(null); });

  it('bölüm yalnız devreye alınmış emirde; Düzelt yalnız düzeltilebilir satırda, ayar yazana', async () => {
    kur();
    sunucuKur(YONETICI, { 'GET /stok/uretim-emirleri/3/fisler': () => json(200, veri([FIS])) });
    ac(ekran(false), '/e/3');
    expect(await screen.findByText('ORN fişler: DS-000009')).toBeTruthy();
    // Ayrı sütun geniş ekranda tabloyu karta düşürüyordu: düğme not hücresinde durur.
    expect(screen.queryByRole('columnheader', { name: 'İşlem' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Düzelt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ORN pencere 41' }));
    expect(screen.queryByRole('button', { name: /ORN pencere/ })).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /stok/uretim-emirleri/3/fisler': () => json(200, veri([])) });
    ac(ekran(false), '/e/3');
    await screen.findByRole('table', { name: 'ORN-E1 malzeme hareketleri' });
    expect(screen.queryByRole('region', { name: 'Devreye alma fişleri' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Düzelt' })).toBeNull();
  });

  it('devreye alma kartında Logo rozeti yoktur; durum fiş başına kendi listesindedir', async () => {
    const v = veri([FIS]);
    sunucuKur(OKUYUCU, { 'GET /stok/uretim-emirleri/3/fisler': () => json(200, { ...v, kartlar: [...v.kartlar, kart('devreye', { no: 'DS-000009', belgeSayisi: 1, satirSayisi: 1, sonHareket: '2030-01-02T08:00:00Z' })] }) });
    ac(ekran(false), '/e/3');
    const devreye = await screen.findByRole('button', { name: /DS-000009/ });
    expect(devreye.textContent).not.toContain('Logo');
    expect(screen.getByRole('button', { name: /^.*Rezerve.*Logo'ya gitmez/ })).toBeTruthy();
  });

  it('parçalar kurulmamışsa bölüm de düğme de yoktur', async () => {
    sunucuKur(YONETICI, { 'GET /stok/uretim-emirleri/3/fisler': () => json(200, veri([FIS])) });
    ac(ekran(false), '/e/3');
    await screen.findByRole('table', { name: 'ORN-E1 malzeme hareketleri' });
    expect(screen.queryByRole('region', { name: 'Devreye alma fişleri' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Düzelt' })).toBeNull();
  });
});
