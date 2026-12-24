import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DONEMLI_ILK_VARDIYA, DONEMLI_PENCERELER, DONEMLI_VARDIYA_SAATI, DONEMLI_VERI } from '#paylasilan/test-fiksturleri/vardiya-donemi.ts';
import { calismaOku } from './durum.ts';
import { ekranAc } from './ic/veri/test-veri.tsx';
import { KIMLIK_ADLARI } from './kaynak-kodu.tsx';
import { Kapasite } from './kokpit/Kapasite.tsx';
import { hazirAnlar } from './kokpit/dunle.ts';
import { mesaiButcesi, operatorSorunu, vardiyaAdi } from './kokpit/kurallar.ts';
import { sahteTaslak } from './kokpit/taslak-test-yardim.ts';
import { ekMesaiFormu } from './maliyet/formlar.ts';
import { mesaiAtamasi, mesaiBedeli, normalVardiyadaMi, takvimKur, vardiyaSaati } from './maliyet/kurallar.ts';
import { ilkVardiyaBasi } from './malzeme/kurallar.ts';
import { calismaEkMesai } from './motor/atolye/kurallar.ts';
import { gunlukDagilim, matris } from './motor/cizelge/kurallar.ts';
import { derle, girdiKur, planOku, veriDenetimi, type Derleme } from './motor/kurallar.ts';
import { OlayFormu } from './motor/olay/OlayFormu.tsx';
import { mesaiAdaylari } from './motor/secim/kurallar.ts';
import type { PlanlamaCalismasi } from './tipler.ts';
import { tezgahPencereleri, yillikAyarOku, yillikVeri, zamanKur } from './ufuk/kurallar.ts';

// 4931 D2b: planlama ekranları her günü o günün vardiya düzeniyle okur. Örnek tablo motorunkiyle aynıdır (sunucu vardiya-donemi-4931.test.ts).
// Plan 21 Ekim 2026 çarşamba başlar; düzen 26 Ekim'de (5. gün) değişir, 2 Kasım'da (12. gün) bugünküne döner. Şimdi 23 Ekim 08:00'dir (dün farklıydı).
const SIMDI = 56;
function calisma(ek: Record<string, unknown> = {}, D: Record<string, unknown> = {}): PlanlamaCalismasi {
  const c = calismaOku({ surum: 2, dataVer: 1, kisitSurum: 2, simdi: SIMDI, D: { ...structuredClone(DONEMLI_VERI), ...D }, ...ek });
  if (c === null) throw new Error('örnek çalışma okunamadı');
  return c;
}
const kes = (l: readonly (readonly [number, number])[], a: number, b: number) => l.filter(([x, y]) => y > a && x < b).map(([x, y]) => [Math.max(x, a), Math.min(y, b)]);

beforeEach(() => { vi.useFakeTimers({ now: Date.parse('2026-10-23T08:00:00+03:00'), toFake: ['Date'] }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('ileri tarihli vardiya düzeni (4931)', () => {
  it.each(DONEMLI_PENCERELER)('K-15: Kokpit, ek mesai takvimi ve yük haritası motorla aynı saati verir: $ad', ({ tezgah, a, b, pencere }) => {
    const c = calisma();
    expect(kes(derle(girdiKur(c)).M[tezgah]!.sw, a, b)).toEqual(pencere);
    expect(kes(takvimKur(c).M[tezgah]!.rw, a, b)).toEqual(pencere);
    expect(kes(tezgahPencereleri(c)[tezgah]!, a, b)).toEqual(pencere);
  });

  it('K-15: ek mesainin saati, bütçesi ve tutarı o günün vardiyasındandır', () => {
    const c = calisma({}, { maliyetSis: { mesaiUcret: 200 } });
    for (const [gun, v, saat] of DONEMLI_VARDIYA_SAATI) expect([gun, v, vardiyaSaati(c.D, v, gun)]).toEqual([gun, v, saat]);
    const T = takvimKur(c), tutar = (gun: number, vardiya: string) => mesaiBedeli(c, T, { m: 'ORN-T1', gun, vardiya });
    if (tutar(4, 'V1') !== null) expect(tutar(10, 'V1')! / tutar(4, 'V1')!).toBeCloseTo(8 / 9);
    // Kokpit bütçesi molayı düşer (motorunki gibi); atölye özeti düşmez. 4: pazar, eski düzen; 10: cumartesi, yeni düzen.
    const ekli = calisma({ ekMesai: [{ m: 'ORN-T1', gun: 4, vardiya: 'V1' }, { m: 'ORN-T1', gun: 10, vardiya: 'V1' }, { m: 'ORN-T1', gun: 10, vardiya: 'V4' }] });
    expect([mesaiButcesi(ekli, 4).kullanilan, mesaiButcesi(ekli, 10).kullanilan, mesaiButcesi(ekli, 10).vardiyaSaati('V4'), mesaiButcesi(ekli, 4).vardiyaSaati('V4')]).toEqual([8, 15, 8, 0]);
    expect(calismaEkMesai(ekli).saat).toBe(9 + 8 + 8);
    expect([vardiyaAdi(ekli, 'V1', 4), vardiyaAdi(ekli, 'V1', 10), vardiyaAdi(ekli, 'V4')]).toEqual(['08:00–17:00', '07:00–15:00', '15:00–23:00']);
  });

  it('K-15: kişinin ve tezgâhın vardiyası o günündür (operatör, atama, normal vardiya, öneri, olay)', () => {
    const c = calisma();
    // K1 bugün V1'de, 26 Ekim'den sonra V4'te çalışır. Gün 6: salı, yeni düzen; gün 2: cuma, eski düzen.
    const sorun = (gun: number, vardiya: string) => operatorSorunu(c, { tezgah: 'ORN-T1', gun, vardiya, personel: 'K1' });
    expect([sorun(2, 'V1'), sorun(6, 'V1'), sorun(6, 'V4')]).toEqual(['Ek vardiya operatörün kendi vardiyasıyla çakışıyor.', null, 'Ek vardiya operatörün kendi vardiyasıyla çakışıyor.']);
    expect([normalVardiyadaMi(c, 'ORN-T2', 2, 'V1'), normalVardiyadaMi(c, 'ORN-T2', 6, 'V1'), normalVardiyadaMi(c, 'ORN-T2', 6, 'V4')]).toEqual([true, false, true]);
    const atanan = (gun: number, vardiya: string) => mesaiAtamasi(calisma({ ekMesai: [{ m: 'ORN-T1', gun, vardiya }] })).liste[0]!.kisiler.map((k) => k.id);
    expect([atanan(6, 'V4'), atanan(2, 'V1')]).toEqual([['K2'], ['K2']]);
    const cx = derle(girdiKur(c));
    expect(mesaiAdaylari(c, cx, 'ORN-T2').map((x) => `${String(x.gun)} ${x.vardiya}`)).toEqual(['2 V3', '3 V3', '4 V3', '5 V1', '5 V3', '6 V1', '6 V3']);
  });

  it('K-15: çizelgede kişi satırı işi o günün vardiyasındaki kişiye verir, kapasitesi o günün saatidir', () => {
    // K1 ile K2 tornada yetkin: 22 Ekim öncesi V1'i K1, 26 Ekim'den sonra V4'ü K1 çalışır; freze (ORN-T2) o gün V4'tedir, yetkinliği K2'dedir.
    const isler = { 'S1.10': { job: 'S1', m: 'ORN-T1', S: 56, C: 60, run: 4, su: 0 }, 'S2.10': { job: 'S2', m: 'ORN-T1', S: 127, C: 131, run: 4, su: 0 } };
    const c = calisma({ plan: { dataVer: 1, ozet: {}, ops: isler, J: { S1: { C: 60, T: 0 }, S2: { C: 131, T: 0 } } } }, {
      urunler: [{ id: 'U1', rota: [{ k: '10', tezgahlar: [{ id: 'ORN-T1', cevrim: 60 }] }] }], siparisler: [{ id: 'S1', urun: 'U1', adet: 4 }, { id: 'S2', urun: 'U1', adet: 4 }],
    });
    const cx: Derleme = derle(girdiKur(c)), p = planOku(c)!;
    const v = gunlukDagilim(c, p, cx);
    // 26 Ekim'de V1'de kimse yoktur: K1 V4'e geçti.
    expect(Object.fromEntries(Object.entries(v.kisi).map(([k, g]) => [k, Object.keys(g).map(Number)]))).toEqual({ K1: [2], _bos: [5] });
    const satir = matris(c, p, cx, v, 'kisi', 'gun', 7).gruplar[0]!.satirlar.find((x) => x.id === 'K1')!;
    expect(satir.hucreler[0]!.oran).toBeCloseTo(4 / 9);
  });

  it('K-15: yıllık planın kişi kapasitesi her düzeni kendi gün sayısı kadar sayar', () => {
    const kap = (D: Record<string, unknown>) => yillikVeri(calisma({}, { personel: [{ id: 'K1', vardiya: 'V1', gruplar: ['TORNA'] }], ...D }), zamanKur(DONEMLI_VERI as never)!, yillikAyarOku(DONEMLI_VERI as never)).kapH['TORNA']!;
    const { donemler, dunkuDuzen: _d, ...duz } = structuredClone(DONEMLI_VERI);
    const sabit = kap({ ...duz, donemler: undefined, dunkuDuzen: undefined, personel: [{ id: 'K1', vardiya: 'V1', gruplar: ['TORNA'] }] });
    // Bugünkü düzen haftada 5 x 9 saat; bütün ufuk 26 Ekim'den sonra V4 olsaydı 5 x 8 saat olurdu.
    const yalnizIlk = kap({ donemler: [donemler[0]], dunkuDuzen: undefined, personel: [{ id: 'K1', vardiya: 'V1', gruplar: ['TORNA'] }] });
    expect(sabit).toBeCloseTo(45);
    expect(yalnizIlk).toBeLessThan(sabit);
    expect(yalnizIlk).toBeGreaterThan(40);
  });

  it('K-15: veri denetimi her düzeni sınar; bugün olmayan bulgu düzenin gününü yazar', () => {
    const c = calisma();
    const bulgular = veriDenetimi(c, derle(girdiKur(c))).filter((x) => x.k === 'personel' || x.k === 'ayarci').map((x) => x.t);
    expect(bulgular).toEqual([
      'ORN-T2 V1 vardiyasında açık ama FREZE yetkinliğinde personel yok; bu vardiyadaki işler yerleşemez.',
      '26.10.2026 gününden başlayarak: ORN-T1 V1 vardiyasında açık ama TORNA yetkinliğinde personel yok; bu vardiyadaki işler yerleşemez.',
      '26.10.2026 gününden başlayarak: ORN-T1 V1 vardiyasında ayarcı yok; ayar bu vardiyada yapılamaz.',
      '26.10.2026 gününden başlayarak: ORN-T2 V4 vardiyasında açık ama FREZE yetkinliğinde personel yok; bu vardiyadaki işler yerleşemez.',
    ]);
  });

  it('K-16: Kokpit ek mesai formu seçilen günün vardiyalarını listeler; o gün olmayan vardiya seçili kalmaz, eski satır bunu söyler', () => {
    const c = calisma({ ekMesai: [{ m: 'ORN-T1', gun: 10, vardiya: 'V4' }, { m: 'ORN-T1', gun: 17, vardiya: 'V4' }] }), { t } = sahteTaslak(1);
    render(<Kapasite c={c} m={{ tezgahlar: [{ id: 'ORN-T1', kod: 'T1', ad: '', fason: false }], simdi: SIMDI }} taslak={t} yazabilir zaman={(x) => String(x)} kapat={vi.fn()} />);
    const form = within(screen.getByRole('form', { name: 'Ek mesai ekle' })), vardiya = () => form.getByLabelText<HTMLSelectElement>('Vardiya');
    const liste = () => [...vardiya().options].map((o) => o.textContent);
    const gun = (g: string) => { fireEvent.change(form.getByLabelText('Gün'), { target: { value: g } }); };
    expect(liste()).toEqual(['08:00–17:00', '22:00–06:00']);
    gun('2026-10-31');
    expect(liste()).toEqual(['07:00–15:00', '15:00–23:00', '23:00–07:00']);
    fireEvent.change(vardiya(), { target: { value: 'V4' } });
    gun('2026-10-30');
    expect(vardiya().value).toBe('V4');
    gun('2026-10-25');
    expect([vardiya().value, liste()]).toEqual(['V1', ['08:00–17:00', '22:00–06:00']]);
    // Yalnız 7 Kasım'ın (17) satırı söyler; 31 Ekim'de (10) V4 vardır.
    expect(screen.getAllByText(/o gün bu vardiya yok/).map((x) => x.closest('li')!.dataset['anahtar'])).toEqual(['m-17-V4']);
  });

  it('K-16: maliyet ekranının ek mesai formu ve olay formu da seçilen günün vardiyalarını verir', async () => {
    const f = ekMesaiFormu(calisma(), vi.fn(() => true), 2);
    const vardiyalari = (gun: string) => f.alanlar({ gun }).find((a) => a.k === 'vardiya')!.secenek!.map((x) => x.deger);
    expect([vardiyalari('2026-10-25'), vardiyalari('2026-10-31')]).toEqual([['V1', 'V3'], ['V1', 'V4', 'V3']]);
    expect(f.kontrol!({ m: 'ORN-T1', gun: '2026-10-25', vardiya: 'V4' }, 1)).toBe('Bu vardiya o gün yok; vardiya düzeni o tarihte değişiyor.');
    expect(f.kontrol!({ m: 'ORN-T1', gun: '2026-10-31', vardiya: 'V4' }, 1)).toBeNull();
    const ekle = vi.fn(() => Promise.resolve(true));
    render(<OlayFormu c={calisma()} ad={KIMLIK_ADLARI} ekle={ekle} kapat={vi.fn()} on="eksik" />);
    const tarih = screen.getByLabelText('Gün'), vardiya = screen.getByLabelText<HTMLSelectElement>('Vardiya');
    fireEvent.change(tarih, { target: { value: '2026-10-27' } });
    fireEvent.change(vardiya, { target: { value: 'V4' } });
    fireEvent.change(tarih, { target: { value: '2026-10-23' } });
    expect([...vardiya.options].map((o) => o.value)).toEqual(['V1', 'V3']);
    fireEvent.click(screen.getByRole('button', { name: 'Olayı ekle' }));
    await vi.waitFor(() => { expect(ekle).toHaveBeenCalledWith(expect.objectContaining({ tip: 'eksik', gun: 2, vardiya: 'V1' })); });
  });

  it('K-17: Veri sekmesi bekleyen düzenleri tarihiyle ve değişenleriyle salt okunur yazar; bekleyen yokken bölüm çizilmez', () => {
    const ac = (c: PlanlamaCalismasi) => { ekranAc({ c }); fireEvent.click(screen.getByRole('button', { name: 'Takvim' })); };
    ac(calisma());
    const satir = (ad: string) => within(screen.getByRole('table', { name: ad })).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((h) => h.textContent));
    expect(satir('26.10.2026 gününden başlayan vardiya düzeni')).toEqual([
      ['Vardiya', 'V1', '08:00-17:00, mola 12:00-13:00', '07:00-15:00, mola 11:00-12:00'],
      ['Vardiya', 'V3', '22:00-06:00, mola 02:00-02:30', '23:00-07:00, mola 03:00-04:00'],
      ['Vardiya', 'V4', 'yok', '15:00-23:00'],
      ['Çalışma günleri', 'Açılan', 'Pzt-Cum V4 kapalı', 'Pzt-Cum V4 açık'],
      ['Tezgâh', 'ORN-T2', 'Pzt-Cum V1', 'Pzt-Cum V4'],
      ['Personel', 'ORN-Kisi 1', 'V1', 'V4'],
    ]);
    expect(satir('02.11.2026 gününden başlayan vardiya düzeni')).toHaveLength(6);
    expect(satir('02.11.2026 gününden başlayan vardiya düzeni')[3]).toEqual(['Çalışma günleri', 'Kapanan', 'Pzt-Cum V4 açık', 'Pzt-Cum V4 kapalı']);
    expect(within(screen.getByRole('table', { name: '26.10.2026 gününden başlayan vardiya düzeni' })).queryByRole('button')).toBeNull();
    cleanup();
    ac(calisma({}, { donemler: undefined, dunkuDuzen: undefined }));
    expect(screen.queryByText(/gününden başlayarak/)).toBeNull();
  });

  it('K-18: tahmini gelişin tabanı motorunkidir; ilk çalışma günü yeni düzendeyken de', () => {
    for (const [baslangic, saat] of DONEMLI_ILK_VARDIYA) expect(ilkVardiyaBasi({ ...DONEMLI_VERI, meta: { baslangic } } as never, Date.parse(`${baslangic}T00:00:00Z`))).toBe(saat);
  });

  it('"dün akşam" dünün vardiyasının sonudur, "bu sabah" bugünün', () => {
    const h = hazirAnlar(Date.parse('2026-10-23T09:00:00+03:00'), [{ bas: '08:00', bit: '17:00' }], null, [{ bas: '09:00', bit: '18:00' }]);
    expect(h).toEqual({ dunAksam: Date.parse('2026-10-22T18:00:00+03:00'), buSabah: Date.parse('2026-10-23T08:00:00+03:00') });
  });
});
