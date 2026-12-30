import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { BitenEmirlerCevabi, Emir, EmirlerCevabi, IzlemeEmri, IzlemeListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { tabloTercihleriniSifirla } from '../../ortak/veri/tablo-tercihi.ts';
import { emirSutunlari } from './emir-sutunlari.tsx';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { OKUYUCU, ac, filtrePaneli, json, sunucuKur } from './test-ortak.tsx';

// 4070: üretim emirleri listesi Malzeme kataloğu gibi ızgaradır; her değer kendi sütunundadır, sıralama ve sütun süzgeci bütün listeye uyar.
const TEMEL = {
  parcaAd: 'ORN mil', adet: 10, istasyon: { id: 3, ad: 'ORN Tezgah 1' }, acan: { id: 7, ad: 'ORN Planlamaci' },
  baslama: null, bitis: null, iptal: null, saglamAdet: null,
} as const;
// Açılma metni sıraya uymaz: "1 Kas" metinde "5 Eki"den önce gelir, zamanda sonradır.
const EKIM = { ...TEMEL, id: 1, emirNo: 'UE-1', parcaNo: 'ORN-200', durum: 'planli', acilma: '2026-10-05T08:00:00+00:00' } satisfies Emir;
const KASIM = {
  ...TEMEL, id: 2, emirNo: 'UE-2', parcaNo: 'ORN-100', durum: 'basladi', acilma: '2026-11-01T08:00:00+00:00', baslama: '2026-11-02T06:30:00+00:00',
  canli: { calisma: 'calisiyor', saglam: 4, hurda: 1, durusNedeni: null, durusBaslangic: null }, bitenUrun: { adet: 3, opNo: 30 },
  planBaslangic: '2026-11-02T05:00:00+00:00', planBitis: '2026-11-04T14:00:00+00:00', termin: '2026-11-10', hataliAdet: 2,
} satisfies IzlemeEmri;
const BITMIS = {
  ...TEMEL, id: 3, emirNo: 'UE-3', parcaNo: 'ORN-300', durum: 'bitti', acilma: '2026-09-01T08:00:00+00:00',
  baslama: '2026-09-02T06:00:00+00:00', bitis: '2026-09-03T15:00:00+00:00', saglamAdet: 9, bitenUrun: { adet: 9, opNo: null },
} satisfies IzlemeEmri;

const ekran = [{ yol: '/uretim-emirleri', ekran: UretimEmirleri }];
const emirSirasi = () => within(screen.getByRole('table', { name: 'Üretim emirleri' })).getAllByRole('row').slice(1)
  .map((r) => r.querySelector('td[data-baslik="Emir / iş emri no"]')?.textContent).filter(Boolean);
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); tabloTercihleriniSifirla(); });

describe('4070 Üretim emirleri ızgarası', () => {
  it('her değer kendi sütunundadır: malzeme no, adı, adetler, açan, açılma ve gerçekleşen üretim zamanları', async () => {
    // SmartES okundu, takılı sayım yok: "Yazılamayan sayım" sütunu çizilmez (4761).
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EKIM, KASIM] } satisfies EmirlerCevabi),
      'GET /smartes/emir-durumlari': () => json(200, { emirler: [] } satisfies SmartesEmirDurumlariCevabi),
      'GET /adimli-emirler/adim-matrisi': () => json(200, { yazabilir: false, emirler: [] }),
    });
    vi.setSystemTime(new Date('2026-11-05T09:00:00+03:00'));
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-1');
    await waitFor(() => { expect(screen.queryByText('Okunamadı')).toBeNull(); });
    const tablo = screen.getByRole('table', { name: 'Üretim emirleri' });
    const basliklar = within(tablo).getAllByRole('columnheader').map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(basliklar).toEqual(['Ayrıntı', 'Emir / iş emri no', 'Malzeme / operasyon', 'Durum', 'Son durum', 'Adımlar', 'Planlanan makine / kişi', 'Seçilen makine / kişi', 'Hazırlık', 'Rota', 'Parça rev.', 'Planlanan başlangıç', 'Planlanan bitiş', 'Termin', 'Emir adedi', 'Biten adet', 'Hurda', 'Hatalı', 'Bekleyen', 'Şu an', 'İstasyon', 'SmartES', 'Son güncelleme', 'Açan / düzenleyen', 'Açılma', 'Üretim başlangıcı', 'Üretim bitişi', 'Süre (ayar + adet)']);
    const satir = screen.getByText('UE-2').closest('tr')!;
    const h = (b: string) => satir.querySelector(`td[data-baslik="${b}"]`)?.textContent;
    expect([h('Malzeme / operasyon'), h('Emir adedi'), h('Biten adet'), h('Hurda')]).toEqual(['ORN-100ORN mil', '10', '3', '1']);
    expect(h('Açan / düzenleyen')).toContain('ORN Planlamaci');
    expect(h('Üretim başlangıcı')).toBe(new Date(KASIM.baslama).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }));
    expect(h('Üretim bitişi')).toBe('—');
    // 4081: termin gündür (saat dilimine çevrilmez); planlanan zamanlar ve hatalı adet sunucudan, yoksa çizgi.
    const zaman = (iso: string) => new Date(iso).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
    expect([h('Termin'), h('Hatalı'), h('Planlanan başlangıç'), h('Planlanan bitiş')]).toEqual(['10.11.2026', '2', zaman(KASIM.planBaslangic), zaman(KASIM.planBitis)]);
    const ekim = screen.getByText('UE-1').closest('tr')!;
    expect(['Termin', 'Hatalı', 'Planlanan başlangıç'].map((b) => ekim.querySelector(`td[data-baslik="${b}"]`)?.textContent)).toEqual(['—', '—', '—']);
    // İptal edilmiş ya da kapanışı tamamlanmış emir yoksa o sütunlar çizilmez.
    expect(basliklar).not.toContain('İptal');
    expect(basliklar).not.toContain('Kapanış');
  });

  it('planlanan bitişi hesaplanamayan emirde nedeni yazar, CSV\'de de; planı olmayan biten ve iptal emirde çizgi, CSV\'de boş', async () => {
    const emirler = [
      { ...EKIM, planBitis: null, planEksikAdim: 2, planDonusuBilinmiyor: true }, { ...KASIM, planEksikAdim: 0 }, { ...EKIM, id: 6, emirNo: 'UE-6', planBitis: null },
      { ...BITMIS, planBitis: null }, { ...EKIM, id: 7, emirNo: 'UE-7', durum: 'iptal', iptal: '2026-10-06T08:00:00+00:00', planBitis: null },
    ] satisfies IzlemeEmri[];
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler } satisfies IzlemeListeCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-1');
    const beklenen = ['2 adım planda değil; fasondan dönüş tarihi belli değil', new Date(KASIM.planBitis).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }), 'Planda yok', null, null];
    expect(emirler.map((e) => screen.getByText(e.emirNo).closest('tr')!.querySelector('td[data-baslik="Planlanan bitiş"]')?.textContent)).toEqual(beklenen.map((b) => b ?? '—'));
    const sutun = emirSutunlari({ resimler: new Map(), smartes: null, biten: false, yetki: { okur: false, yazar: false }, adimlar: null, bekleyen: null }).find((x) => x.anahtar === 'planBitis');
    const csv = sutun?.csv;
    expect(emirler.map((e) => (typeof csv === 'function' ? csv(e) : undefined))).toEqual(beklenen);
  });

  it('4702: Termin hücresi günün sipariş termini olup olmadığını yazar; farklıysa sipariş terminini de; siparişsiz emirde yalnız gün; geçmiş termin "Gecikti"', async () => {
    vi.setSystemTime(new Date('2026-11-10T09:00:00+03:00'));
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [
      { ...KASIM, musteriTermini: '2026-11-10' }, { ...KASIM, id: 4, emirNo: 'UE-4', musteriTermini: '2026-11-25' }, { ...KASIM, id: 5, emirNo: 'UE-5', musteriTermini: null },
    ] } satisfies IzlemeListeCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-2');
    expect(['UE-2', 'UE-4', 'UE-5'].map((no) => screen.getByText(no).closest('tr')!.querySelector('td[data-baslik="Termin"]')?.textContent))
      .toEqual(['10.11.2026Sipariş termini', '10.11.2026Sipariş termini 25.11.2026', '10.11.2026']);
    cleanup();
    vi.setSystemTime(new Date('2026-11-11T09:00:00+03:00'));
    ac(ekran, '/uretim-emirleri');
    expect((await screen.findByText('UE-5')).closest('tr')!.querySelector('td[data-baslik="Termin"]')?.textContent).toBe('10.11.2026 Gecikti');
  });

  it('4081: kapanışı tamamlanmış emir varsa Kapanış sütunu çizilir', async () => {
    const KAPANAN = { ...BITMIS, kapanis: '2026-09-04T10:00:00+00:00' } satisfies IzlemeEmri;
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri/bitenler': () => json(200, { satirlar: [KAPANAN], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies BitenEmirlerCevabi),
    });
    ac(ekran, '/uretim-emirleri?gorunum=bitenler');
    await screen.findByText('UE-3');
    expect(screen.getByText('UE-3').closest('tr')!.querySelector('td[data-baslik="Kapanış"]')?.textContent)
      .toBe(new Date(KAPANAN.kapanis).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }));
  });

  it('tarih sütunu zamana göre sıralanır, ekrandaki metne göre değil; ikinci basış ters çevirir', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [KASIM, EKIM] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-1');
    const tablo = screen.getByRole('table', { name: 'Üretim emirleri' });
    const acilma = within(tablo).getByRole('columnheader', { name: 'Açılma' });
    fireEvent.click(acilma.querySelector('.tc-tablo-sirala')!);
    expect(emirSirasi()).toEqual(['UE-1', 'UE-2']);
    fireEvent.click(acilma.querySelector('.tc-tablo-sirala')!);
    expect(emirSirasi()).toEqual(['UE-2', 'UE-1']);
  });

  it('4081: termin ve planlanan başlangıç zamana göre sıralanır (metin sırası tersidir)', async () => {
    // Metinde "01.12.2026" "20.11.2026"den, "5 Kas" "20 Eki"den önce gelir; zamanda sonradır.
    const A = { ...EKIM, id: 11, emirNo: 'UE-A', termin: '2026-12-01', planBaslangic: '2026-11-05T08:00:00+00:00' } satisfies IzlemeEmri;
    const B = { ...EKIM, id: 12, emirNo: 'UE-B', termin: '2026-11-20', planBaslangic: '2026-10-20T08:00:00+00:00' } satisfies IzlemeEmri;
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [A, B] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-A');
    const tablo = screen.getByRole('table', { name: 'Üretim emirleri' });
    for (const ad of ['Termin', 'Planlanan başlangıç']) {
      const baslik = within(tablo).getByRole('columnheader', { name: ad });
      fireEvent.click(baslik.querySelector('.tc-tablo-sirala')!);
      expect(emirSirasi(), ad).toEqual(['UE-B', 'UE-A']);
      fireEvent.click(baslik.querySelector('.tc-tablo-sirala')!);
      expect(emirSirasi(), ad).toEqual(['UE-A', 'UE-B']);
    }
  });

  it('4081-2, 4702: telefonda termin kapalı kayıtta, planlanan bitiş "Ayrıntı"da yazar; hurda ve açan telefonda yoktur', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)' || q === '(max-width: 1023px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [KASIM] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-2');
    const satir = screen.getByText('UE-2').closest('tr')!;
    expect(satir.closest('[data-kip]')?.getAttribute('data-kip')).toBe('kart');
    expect([...satir.querySelectorAll('.tc-kisa-satir')].map((x) => x.textContent?.replace(/\u00a0/g, ' '))[0]).toBe('3 / 10 adet bitti · Termin 10.11.2026');
    fireEvent.click(within(satir).getByRole('button', { name: 'Ayrıntı: UE-2' }));
    const gorunur = (b: string) => satir.querySelector(`td[data-baslik="${b}"]`)?.hasAttribute('data-kart-gizli') === false;
    expect(['Planlanan bitiş', 'Hurda', 'Açan / düzenleyen'].map(gorunur)).toEqual([true, false, false]);
  });

  it('5047: açan ve son düzenleyen aynı sütundadır; sıra son dokunulan zamana göredir', async () => {
    const iz = { acan: { ad: 'ORN Planlamaci', zaman: EKIM.acilma }, duzenleyen: { ad: 'ORN Duzenleyen', zaman: '2026-11-20T08:00:00+00:00' } };
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [{ ...EKIM, iz }, KASIM] } satisfies IzlemeListeCevabi) });
    ac(ekran, '/uretim-emirleri');
    const hucre = (await screen.findByText('UE-1')).closest('tr')!.querySelector('td[data-baslik="Açan / düzenleyen"]');
    expect(hucre?.textContent).toMatch(/ORN Planlamaci.*ORN Duzenleyen/);
    fireEvent.click(screen.getByRole('button', { name: /^Açan \/ düzenleyen(?! sütunu)/ }));
    expect(emirSirasi()).toEqual(['UE-2', 'UE-1']);
    fireEvent.click(screen.getByRole('button', { name: /^Açan \/ düzenleyen(?! sütunu)/ }));
    expect(emirSirasi()).toEqual(['UE-1', 'UE-2']);
  });

  it('5047: sütun açanın adıyla süzülür; düzenleyenin adı süzgece girmez', async () => {
    const iz = { acan: { ad: 'ORN Acan', zaman: EKIM.acilma }, duzenleyen: { ad: 'ORN Duzenleyen', zaman: '2026-11-20T08:00:00+00:00' } };
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [{ ...EKIM, acan: { ...EKIM.acan, ad: 'ORN Acan' }, iz }, KASIM] } satisfies IzlemeListeCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-1');
    fireEvent.click(screen.getByRole('button', { name: 'Açan / düzenleyen sütunu' }));
    const suz = (value: string) => { fireEvent.change(screen.getByRole('searchbox', { name: 'Açan / düzenleyen süzgeci' }), { target: { value } }); };
    suz('orn acan');
    expect(emirSirasi()).toEqual(['UE-1']);
    suz('orn duzenleyen');
    expect(emirSirasi()).toEqual([]);
  });

  it('sütun süzgeci başlık menüsünden bütün listeye uyar; Süzgeci temizle hepsini geri getirir', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [EKIM, KASIM] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-1');
    // 4133: ayrı "Süzgeç satırı" düğmesi yoktur; süzgeç sütunun 3 nokta menüsündedir.
    expect(screen.queryByRole('button', { name: 'Süzgeç satırı' })).toBeNull();
    // 4133 B, 5655: Filtre düğmesi ve açık emir sayısı tablonun araç çubuğundadır; tablo üstünde ayrı satır kalmaz.
    const arac = document.querySelector('.tc-tablo-arac');
    expect(arac?.contains(screen.getByRole('button', { name: 'Filtre' }))).toBe(true);
    expect(arac?.contains(screen.getByRole('status'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Malzeme / operasyon sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Malzeme / operasyon süzgeci' }), { target: { value: 'orn-1' } });
    expect(emirSirasi()).toEqual(['UE-2']);
    expect(screen.getByRole('status').textContent).toBe('1 / 2 açık emir');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Süzgeci temizle' }));
    expect(emirSirasi()).toEqual(['UE-1', 'UE-2']);
  });

  it('4484: Rota ve Parça rev. sütunları CSV değeriyle süzülür ve sıralanır; rotasız emir "Rotasız" olarak', async () => {
    const rota = (ad: string, harf: string) => ({ ad, standart: ad === 'Standart', harf, yururlugeAlma: null, yururlukteHarf: harf });
    const S = { ...EKIM, id: 21, emirNo: 'UE-S', malzemeNo: 5, parcaRevizyonu: '02', rota: rota('Standart', 'A') } satisfies IzlemeEmri;
    const F = { ...EKIM, id: 22, emirNo: 'UE-F', malzemeNo: 5, parcaRevizyonu: '01', rota: rota('FAI', 'C') } satisfies IzlemeEmri;
    const R = { ...EKIM, id: 23, emirNo: 'UE-R', malzemeNo: 5, parcaRevizyonu: null, rota: null } satisfies IzlemeEmri;
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [S, F, R] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-S');
    const tablo = screen.getByRole('table', { name: 'Üretim emirleri' });
    const baslik = within(tablo).getByRole('columnheader', { name: 'Rota' });
    fireEvent.click(baslik.querySelector('.tc-tablo-sirala')!);
    expect(emirSirasi()).toEqual(['UE-F', 'UE-R', 'UE-S']);
    fireEvent.click(baslik.querySelector('.tc-tablo-sirala')!);
    expect(emirSirasi()).toEqual(['UE-S', 'UE-R', 'UE-F']);
    // Süzgecin değer listesi CSV değeridir.
    const degerler = (sutun: string) => within(screen.getByRole('group', { name: `${sutun} değerleri` })).getAllByRole('checkbox').map((k) => k.closest('label')?.textContent ?? '');
    fireEvent.click(screen.getByRole('button', { name: 'Parça rev. sütunu' }));
    expect(degerler('Parça rev.').filter((d) => d.startsWith('Rev'))).toEqual([expect.stringMatching(/^Rev 01/), expect.stringMatching(/^Rev 02/)]);
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Parça rev. süzgeci' }), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Rota sütunu' }));
    expect(degerler('Rota')).toEqual(expect.arrayContaining([expect.stringContaining('FAI · Rev C'), expect.stringContaining('Rotasız'), expect.stringContaining('Standart · Rev A')]));
    const fai = within(screen.getByRole('group', { name: 'Rota değerleri' })).getAllByRole('checkbox').find((k) => k.closest('label')?.textContent?.includes('FAI · Rev C'));
    // Değer listesi hepsi seçili açılır: FAI kaldırılınca yalnız onun satırı düşer.
    fireEvent.click(fai!);
    expect(emirSirasi()).toEqual(['UE-S', 'UE-R']);
  });

  it('Bitenler sunucuda sayfalıdır: sıralama yalnız sunucunun dizdiği sütunlardadır, süzgeç yoktur, sütunlar aynı düzendedir', async () => {
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri/bitenler': () => json(200, { satirlar: [BITMIS], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies BitenEmirlerCevabi),
    });
    ac(ekran, '/uretim-emirleri?gorunum=bitenler');
    await screen.findByText('UE-3');
    const tablo = screen.getByRole('table', { name: 'Biten üretim emirleri' });
    expect([...tablo.querySelectorAll('.tc-tablo-sirala')].map((d) => d.textContent)).toEqual(['Emir / iş emri no', 'Malzeme / operasyon', 'Termin', 'Emir adedi', 'Biten adet']);
    expect(screen.queryByRole('button', { name: 'Süzgeç satırı' })).toBeNull();
    const satir = screen.getByText('UE-3').closest('tr')!;
    expect(satir.querySelector('td[data-baslik="Biten adet"]')?.textContent).toBe('9');
    expect(satir.querySelector('td[data-baslik="Üretim bitişi"]')?.textContent).toBe(new Date(BITMIS.bitis).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }));
    expect(satir.querySelector('td[data-baslik="Şu an"]')).toBeNull();
  });
});

// 4284 D4: açık listede değer listesi ve "Emirlerde ara" (adreste, Bitenler ile ortak); Bitenler'de sunucu araması.
describe('4284 Üretim emirleri süzgeç ve arama', () => {
  const durumMenusu = () => { fireEvent.click(screen.getByRole('button', { name: 'Durum sütunu' })); };

  it('Durum değer listesinden seçim satırları süzer, sayaç "N / M açık emir" ve çip çıkar (T13)', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [EKIM, KASIM] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-1');
    durumMenusu();
    const degerler = within(screen.getByRole('group', { name: 'Durum değerleri' })).getAllByRole('checkbox').map((k) => k.closest('label')?.textContent);
    expect(degerler).toHaveLength(3);
    fireEvent.click(within(screen.getByRole('group', { name: 'Durum değerleri' })).getAllByRole('checkbox')[1]!);
    expect(emirSirasi()).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toBe('1 / 2 açık emir');
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Durum süzgeci' }), { key: 'Escape' });
    expect(within(screen.getByRole('group', { name: 'Etkin sütun süzgeçleri' })).getByRole('button', { name: /^Durum süzgecini kaldır/ })).toBeTruthy();
  });

  it('Emirlerde ara bütün süzülebilir sütunlarda arar, süzgeçle birlikte; Termin gün metniyle aranır (T13)', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [EKIM, KASIM] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-1');
    const ara = screen.getByRole('searchbox', { name: 'Emirlerde ara' });
    fireEvent.change(ara, { target: { value: 'orn planlamaci' } });
    expect(emirSirasi(), 'Açan sütununda').toEqual(['UE-1', 'UE-2']);
    fireEvent.change(ara, { target: { value: '10.11.2026' } });
    expect(emirSirasi(), 'Termin gün metni').toEqual(['UE-2']);
    fireEvent.change(ara, { target: { value: 'orn-' } });
    fireEvent.click(screen.getByRole('button', { name: 'Malzeme / operasyon sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Malzeme / operasyon süzgeci' }), { target: { value: '200' } });
    expect(emirSirasi()).toEqual(['UE-1']);
  });

  it('arama adreste kalır: Bitenler aynı aramayla açılır, istekte ara gider ve sayfa 1\'e döner (T14)', async () => {
    const istekler = sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EKIM] } satisfies EmirlerCevabi),
      'GET /uretim-emirleri/bitenler': () => json(200, { satirlar: [BITMIS], toplam: 120, sayfa: 1, sayfaBoyu: 50 } satisfies BitenEmirlerCevabi),
    });
    ac(ekran, '/uretim-emirleri?gorunum=bitenler');
    await screen.findByText('UE-3');
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki sayfa' }));
    await vi.waitFor(() => { expect(istekler.some((i) => i.yol.includes('sayfa=2'))).toBe(true); });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Bitenlerde ara' }), { target: { value: 'UE-3' } });
    await vi.waitFor(() => { expect(istekler.some((i) => i.yol === '/uretim-emirleri/bitenler?istasyonsuz=1&sayfa=1&ara=UE-3')).toBe(true); });
    fireEvent.click(within(filtrePaneli()).getByRole('button', { name: /^Açık/ }));
    expect((await screen.findByRole('searchbox', { name: 'Emirlerde ara' }) as HTMLInputElement).value).toBe('UE-3');
    expect(await screen.findByRole('button', { name: 'Bitenlerde ara' }), 'açıkta yok: Bitenlerde ara').toBeTruthy();
  });

  it('açık emir yokken araç satırı ve arama yerinde; boş ileti çıkar (T15)', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    expect(await screen.findByText('Açık emir yok')).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Emirlerde ara' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filtre' })).toBeTruthy();
  });

  it('yetkiye bağlı SmartES ve Şu an sütunları süzülmez ve aranmaz (T16, Risk r2)', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [EKIM, KASIM] } satisfies EmirlerCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-1');
    for (const ad of ['SmartES', 'Şu an']) {
      expect(screen.getByRole('button', { name: `${ad} sütunu` }).getAttribute('title'), ad).toMatch(/\(bu sütun süzülmez\)$/);
      fireEvent.click(screen.getByRole('button', { name: `${ad} sütunu` }));
      expect(screen.queryByRole('searchbox', { name: `${ad} süzgeci` }), ad).toBeNull();
      fireEvent.keyDown(screen.getAllByRole('menuitem')[0]!, { key: 'Escape' });
    }
    const suAn = screen.getByText('UE-2').closest('tr')!.querySelector('td[data-baslik="Şu an"]')?.textContent ?? '';
    expect(suAn.trim()).not.toBe('');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Emirlerde ara' }), { target: { value: suAn.trim() } });
    expect(screen.queryByRole('table', { name: 'Üretim emirleri' })?.querySelectorAll('td[data-baslik="Emir / iş emri no"]').length ?? 0).toBe(0);
  });
});
