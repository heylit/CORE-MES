import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { PpapDosyaOzeti } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import type { KmResim, KmStudyoOzeti } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kayitYazmalari, kmAc, kmAdresi, kmAramasi, kmGeri, MUAYENECI, MUHENDIS, OKUYAN, type SunucuSecenegi, type TestKayitlari, type TestKullanicisi } from '../test-ortak.tsx';
import { parcaKimligi, parcaninDosyalari, parcaUyar, ppapAcikMi } from './parca.ts';

// Parça numaraları ve adları sentetiktir.
const KAYITLAR: TestKayitlari = {
  sup: [{ _id: 's1', kod: 'T01', ad: 'Deneme Tedarik' }],
  parca: [{ _id: parcaKimligi('DNM-01'), parcaNo: 'DNM-01', ad: 'Deneme mili', malzeme: 'Deneme alaşımı', tedarikci: 's1' }],
  insp: [
    { _id: 'i1', no: 'MU-1', tur: 'Final', parcaNo: 'DNM-01 ', tarih: '2026-10-01', sonuc: 'Kabul' },
    { _id: 'i2', no: 'MU-2', tur: 'Final', parcaNo: 'DNM-01', tarih: '2026-10-05', adimli: true, sonuc: 'Devam ediyor' },
  ],
  lot: [{ _id: 'l1', no: 'LOT-1', parcaNo: 'dnm-01', tarih: '2026-10-03', karar: 'Ret', N: 50 }],
  ncr: [{ _id: 'n1', no: 'NCR-1', parcaNo: 'DNM-01', tarih: '2026-10-04', durum: 'Açık', ciddiyet: 'Majör', hataTipi: 'Ölçü' }],
  cizim: [{ _id: 'r1', parcaNo: 'DNM-02', parcaAdi: 'Deneme flanşı', dosyaAdi: 'flans.pdf', tarih: '2026-09-01', balonlar: [{ sinif: 'Kritik' }] }],
};
const ac = (k: TestKullanicisi, kayitlar = KAYITLAR) => kmAc('parcalar', k, kayitlar);
const YENI = 'Yeni parça, resim ya da PPAP dosyası';
const satir = (ad: RegExp) => screen.findByRole('row', { name: ad });

// jsdom tuval çizmez; FAI paketindeki grafik kurulmaz, geri kalanı sınanır.
beforeAll(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const ozet = (malzemeNo: number, o: Partial<KmStudyoOzeti> = {}): KmStudyoOzeti => ({ malzemeNo, resim: 0, model: 0, balon: 0, numunePlani: 0, merkezde: 0, ...o });
const dosya = (id: number, malzemeNo: number, o: Partial<PpapDosyaOzeti> = {}): PpapDosyaOzeti => ({
  id, resimId: 1, malzemeNo, parcaKodu: `DNM-${String(malzemeNo)}`, parcaAdi: 'Deneme', revizyon: 'B', seviye: 3, neden: 'yeni-parca', pswDurumu: 'hazirlaniyor', acilis: '2026-10-20T08:00:00.000Z', ...o,
});
const balon = (no: number, o: Partial<KmResim['balonlar'][number]> = {}): KmResim['balonlar'][number] => ({
  id: no, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.95', ust: '10.05', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, surum: 1, ...o,
});
const resim = (id: number, o: Partial<KmResim> = {}): KmResim => ({
  id, malzemeNo: 61, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: `Deneme resim ${String(id)}`, revizyon: 'B', aktif: true, surum: 3, eklendi: '2026-10-20T08:00:00.000Z',
  balonlar: [balon(2), balon(1, { kritik: true, sinif: 'CC' })], ...o,
});
const MALZEMELER = [{ malzemeNo: 61, kod: 'DNM-61', ad: 'Deneme gövde', aktif: true }, { malzemeNo: 62, kod: 'DNM-62', ad: 'Deneme kapak', aktif: true }];
const parcali = (o: SunucuSecenegi = {}, dosyalar: PpapDosyaOzeti[] = []): SunucuSecenegi => ({
  parcalar: MALZEMELER, studyo: { ozetler: [ozet(61, { resim: 1, model: 1, balon: 2, numunePlani: 1 })], parcalar: { 61: { resimler: [resim(1)], numunePlanlari: [], alinmamis: 0 } } },
  uc: (yontem, yol) => (yontem === 'GET' && yol === '/kalite-merkezi/ppap' ? json(200, { dosyalar }) : null), ...o,
});
const tablo = () => screen.getByRole('table', { name: 'Parçalar' });
const cip = (ad: RegExp) => within(screen.getByRole('group', { name: 'Durum' })).getByRole('button', { name: ad });

describe('Parçalar listesi', () => {
  it('parçalar kayıtlardan birleşir (büyük-küçük harf aynı parça); açık uygunsuzluğu ve son muayenesi satırdadır', async () => {
    ac(MUAYENECI);
    const s = await satir(/DNM-01/);
    expect(within(s).getByText('Deneme mili')).toBeTruthy();
    expect(within(s).getByText('05.10.2026')).toBeTruthy();
    await waitFor(() => { expect(cip(/^Tümü 2$/)).toBeTruthy(); });
    fireEvent.click(cip(/^Açık uygunsuzluk 1$/));
    await waitFor(() => { expect(within(tablo()).queryByRole('row', { name: /DNM-02/ })).toBeNull(); });
    expect(within(tablo()).getByRole('row', { name: /DNM-01/ })).toBeTruthy();
  });

  it('1993 a: kaydı olmayan mamul kartı da satırdır, kaydı olan ikinci kez gelmez; mamul olmayan ama resmi olan kart da listededir', async () => {
    const uretilen = [{ malzemeNo: 50, kod: 'DNM-01', ad: 'Deneme mili', aktif: true }, { malzemeNo: 51, kod: 'DNM-09', ad: 'Deneme gövde', aktif: true }];
    const resimli = { malzemeNo: 70, kod: 'DNM-70', ad: 'Deneme döküm', aktif: true };
    kmAc('parcalar', MUAYENECI, KAYITLAR, { parcalar: [...uretilen, resimli], studyo: { ozetler: [ozet(70, { resim: 1, balon: 4 })] }, uc: (_y, yol) => (yol === '/kalite-merkezi/parca-kaynaklari?uretilen=1' ? json(200, { parcalar: uretilen }) : null) });
    expect(within(await satir(/DNM-09/)).getByText('Ölçü yok')).toBeTruthy();
    expect(within(await satir(/DNM-70 Deneme döküm/)).getByText('4')).toBeTruthy();
    expect(screen.getAllByRole('row', { name: /DNM-01/ })).toHaveLength(1);
  });

  it('ölçü, resim ve PPAP durumu satırdadır; süzgeçler ayırır', async () => {
    kmAc('parcalar', MUAYENECI, {}, parcali({}, [dosya(4, 61, { pswDurumu: 'onaylandi' }), dosya(3, 61)]));
    const s = await satir(/DNM-61/);
    await waitFor(() => { expect(within(s).getByText('Resim, 3D')).toBeTruthy(); });
    // Yeni dosya onaylı da olsa açık duran gösterilir.
    expect(within(s).getByText('Hazırlanıyor')).toBeTruthy();
    fireEvent.click(cip(/^PPAP açık 1$/));
    await waitFor(() => { expect(screen.queryByRole('row', { name: /DNM-62/ })).toBeNull(); });
    fireEvent.click(cip(/^Ölçüsü yok 1$/));
    await satir(/DNM-62/);
    expect(screen.queryByRole('row', { name: /DNM-61/ })).toBeNull();
  });

  it('ölçü sayıları okunamazsa söylenir; "Ölçü yok" ve sayı uydurulmaz', async () => {
    kmAc('parcalar', MUAYENECI, {}, parcali({ uc: (_y, yol) => (yol === '/kalite-merkezi/studyo/parcalar' ? json(500, { kod: 'SUNUCU_HATASI', mesaj: 'Deneme' }) : yol === '/kalite-merkezi/ppap' ? json(200, { dosyalar: [] }) : null) }));
    await satir(/DNM-61/);
    expect(await screen.findByText(/Resim ve ölçü sayıları/)).toBeTruthy();
    expect(screen.queryByText('Ölçü yok')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Ölçüsü yok/ })).toBeNull();
  });

  it('kapanmış uygunsuzluk açık sayısına girmez', async () => {
    const kapali = (id: string, parcaNo: string) => ({ _id: id, no: `NCR-${id}`, parcaNo, tarih: '2026-10-02', durum: 'Kapalı', mrb: 'Hurda', kapanis: '2026-10-08' });
    ac(MUAYENECI, { ...KAYITLAR, ncr: [...KAYITLAR.ncr!, kapali('8', 'DNM-01'), kapali('9', 'DNM-02')] });
    const s = await satir(/DNM-01/);
    expect(s.querySelector('[data-sutun="acik-olay"]')?.textContent).toBe('1');
    fireEvent.click(cip(/^Açık uygunsuzluk 1$/));
    await waitFor(() => { expect(within(tablo()).queryByRole('row', { name: /DNM-02/ })).toBeNull(); });
  });

  it('arama parça no ve adda yapılır', async () => {
    ac(MUAYENECI);
    await satir(/DNM-01/);
    fireEvent.change(screen.getByLabelText('Parça ara'), { target: { value: 'flanş' } });
    await waitFor(() => { expect(screen.queryByRole('row', { name: /DNM-01/ })).toBeNull(); });
    expect(await satir(/DNM-02/)).toBeTruthy();
  });

  it('kayıt yokken açıklama; okuyan ekleme görmez', async () => {
    ac(OKUYAN, {});
    expect(await screen.findByText(/Henüz parça yok/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Parça ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: YENI })).toBeNull();
  });

  it('parça ekleme Malzemeler kartı ister; numara kartın stok kodu, kartta yalnız malzeme kimliği ve kalite alanları (592 B2 a)', async () => {
    const s = kmAc('parcalar', MUAYENECI, KAYITLAR, { parcalar: [{ malzemeNo: 41, kod: 'DNM-03', ad: 'Deneme burcu', aktif: true }] });
    await satir(/DNM-01/);
    fireEvent.click(screen.getByRole('button', { name: YENI }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Parça ekle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Parça ekle' });
    expect(within(pencere).queryByLabelText(/Parça no/)).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect((await screen.findAllByText('Malzeme kartı seçin.')).length).toBeGreaterThan(0);
    expect(kayitYazmalari(s.yazmalar, 'parca')).toHaveLength(0);
    fireEvent.click(within(pencere).getByRole('button', { name: /Kart seç/ }));
    const secici = await screen.findByRole('dialog', { name: 'Malzeme kartı seç' });
    fireEvent.change(within(secici).getByLabelText('Kart ara'), { target: { value: 'burc' } });
    fireEvent.click(await within(secici).findByText('DNM-03'));
    expect(await within(pencere).findByText('Deneme burcu')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(kayitYazmalari(s.yazmalar, 'parca')).toHaveLength(1); });
    const y = kayitYazmalari(s.yazmalar, 'parca')[0];
    expect(y?.yol).toContain('/kayitlar/parca/p-DNM-03/');
    expect(y?.govde).toMatchObject({ govde: { parcaNo: 'DNM-03', malzemeNo: 41 } });
    expect((y?.govde as { govde: Record<string, unknown> }).govde.ad).toBeUndefined();
  });

  it('var olan kart düzenlenince kendi kimliğiyle yazılır; satırın yazımından ikinci kart açılmaz', async () => {
    const kayitlar = { ...KAYITLAR, parca: [{ _id: 'p-DNM-01-ESKI', parcaNo: 'dnm-01', ad: 'Deneme mili' }] };
    const s = ac(MUAYENECI, kayitlar);
    fireEvent.click(await satir(/dnm-01/));
    await screen.findByRole('heading', { level: 2, name: /dnm-01/ });
    fireEvent.click(screen.getByRole('button', { name: /diğer işlemler/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Parça bilgisini düzenle' }));
    const pencere = await screen.findByRole('dialog', { name: /bilgileri/ });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(kayitYazmalari(s.yazmalar, 'parca')).toHaveLength(1); });
    expect(kayitYazmalari(s.yazmalar, 'parca')[0]?.yol).toContain('/kayitlar/parca/p-DNM-01-ESKI/');
  });

  it('kartı Malzemeler\'e bağlı parçanın adı oradan gelir', async () => {
    const kayitlar = { ...KAYITLAR, parca: [{ _id: parcaKimligi('DNM-01'), parcaNo: 'DNM-01', malzemeNo: 40, ad: 'Eski ad' }] };
    kmAc('parcalar', MUAYENECI, kayitlar, { parcalar: [{ malzemeNo: 40, kod: 'DNM-01', ad: 'Kart adı', aktif: true }] });
    expect(await satir(/DNM-01 Kart adı/)).toBeTruthy();
  });
});

describe('Parça sayfası', () => {
  const sekme = (ad: RegExp) => within(screen.getByRole('tablist', { name: /bölümleri$/ })).getByRole('tab', { name: ad });
  const parcayiAc = async (k: TestKullanicisi, kayitlar = KAYITLAR, secenek?: SunucuSecenegi, no = 'DNM-01') => {
    const s = kmAc('parcalar', k, kayitlar, secenek);
    fireEvent.click(await satir(new RegExp(no)));
    await screen.findByRole('heading', { level: 2, name: new RegExp(no) });
    return s;
  };

  it('tek sekme sırası, bilgiler ve süren ölçüm görünür; açık parça adrestedir, geri tuşu listeye döner', async () => {
    await parcayiAc(MUAYENECI);
    expect(screen.getByText(/Malzeme: Deneme alaşımı · Tedarikçi: Deneme Tedarik/)).toBeTruthy();
    const sekmeler = within(screen.getByRole('tablist', { name: 'DNM-01 bölümleri' })).getAllByRole('tab').map((x) => x.textContent?.replace(/\d.*$/, '').trim());
    expect(sekmeler).toEqual(['Ölçüler ve resim', 'Muayeneler', 'Uygunsuzluk', 'PPAP', 'Ölçüm analizi', 'Belgeler']);
    fireEvent.click(screen.getByRole('button', { name: 'MU-2' }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/muayeneler'); });
    kmGeri();
    await screen.findByRole('heading', { level: 2, name: /DNM-01/ });
    kmGeri();
    await satir(/DNM-02/);
  });

  it('adres parçayı ve bölümünü açar; olmayan parça söylenir', async () => {
    kmAc('parcalar?parca=dnm-01&sekme=ncr', MUAYENECI, KAYITLAR);
    expect(await screen.findByRole('table', { name: 'Parçanın uygunsuzlukları' })).toBeTruthy();
    cleanup();
    kmAc('parcalar?parca=DNM-99', MUAYENECI, KAYITLAR);
    expect(await screen.findByText('DNM-99 numaralı parça bulunamadı.')).toBeTruthy();
    await satir(/DNM-01/);
  });

  it('kartlar gelmeden "bulunamadı" denmez; mamul olmayan kartın adı beklenir', async () => {
    let birak = () => {};
    const kapi = new Promise<void>((coz) => { birak = coz; });
    const resimli = { malzemeNo: 70, kod: 'DNM-70', ad: 'Deneme döküm', aktif: true };
    const s = kmAc('parcalar?parca=DNM-70', MUAYENECI, {}, { studyo: { ozetler: [ozet(70, { resim: 1 })] },
      uc: (_y, yol) => (yol === '/kalite-merkezi/parca-kaynaklari?uretilen=1' ? json(200, { parcalar: [] }) : yol === '/kalite-merkezi/parca-kaynaklari?idler=70' ? kapi.then(() => json(200, { parcalar: [resimli] })) : null) });
    await waitFor(() => { expect(s.fetch.mock.calls.some(([a]) => a.endsWith('?idler=70'))).toBe(true); });
    expect(screen.queryByText(/bulunamadı/)).toBeNull();
    birak();
    expect(await screen.findByRole('heading', { level: 2, name: /DNM-70/ })).toBeTruthy();
  });

  it('PPAP listesi okunamasa ya da gelmese de olmayan parça söylenir', async () => {
    for (const ppap of [() => json(500, { kod: 'SUNUCU_HATASI', mesaj: 'Deneme' }), () => new Promise<Response>(() => {})]) {
      kmAc('parcalar?parca=DNM-99', MUAYENECI, KAYITLAR, { uc: (_y, yol) => (yol === '/kalite-merkezi/ppap' ? ppap() : null) });
      expect(await screen.findByText('DNM-99 numaralı parça bulunamadı.')).toBeTruthy();
      cleanup(); vi.unstubAllGlobals();
    }
  });

  it('sekme değişimi geçmişe eklenmez: geri tuşu tek basışta listeye döner', async () => {
    await parcayiAc(MUAYENECI);
    fireEvent.click(sekme(/^Muayeneler/));
    fireEvent.click(sekme(/^Uygunsuzluk/));
    await screen.findByRole('table', { name: 'Parçanın uygunsuzlukları' });
    kmGeri();
    await satir(/DNM-02/);
    expect(kmAramasi()).toBe('');
  });

  it('listeden açılan PPAP dosyası o parçanın PPAP sekmesini açar', async () => {
    const aday = { resimId: 1, malzemeNo: 61, parcaKodu: 'DNM-61', parcaAdi: 'Deneme gövde', revizyon: 'B', acikDosyaId: null };
    const s = kmAc('parcalar', MUAYENECI, {}, parcali({ uc: (y, yol) => (yol === '/kalite-merkezi/ppap/adaylar' ? json(200, { resimler: [aday] })
      : yol === '/kalite-merkezi/ppap' ? json(200, y === 'GET' ? { dosyalar: [] } : { dosya: dosya(6, 61), ogeler: [] }) : null) }));
    await satir(/DNM-61/);
    fireEvent.click(screen.getByRole('button', { name: YENI }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'PPAP dosyası aç' }));
    const p = await screen.findByRole('dialog', { name: 'PPAP dosyası aç' });
    await within(p).findByRole('option', { name: /DNM-61/ });
    fireEvent.change(within(p).getByLabelText(/Parça ve resim revizyonu/), { target: { value: '1' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Dosyayı aç' }));
    await screen.findByRole('heading', { level: 2, name: /DNM-61/ });
    expect(sekme(/^PPAP/).getAttribute('aria-selected')).toBe('true');
    expect(Object.fromEntries(new URLSearchParams(kmAramasi()))).toEqual({ parca: 'DNM-61', sekme: 'ppap' });
    await waitFor(() => { expect(s.fetch.mock.calls.some(([a]) => a === '/api/kalite-merkezi/ppap/6')).toBe(true); });
  });

  it('ölçüler balon sırasıyla okunur; düğme parçanın kendi stüdyosunu açar', async () => {
    await parcayiAc(MUAYENECI, {}, parcali(), 'DNM-61');
    const t = await screen.findByRole('table', { name: 'Ölçüler' });
    expect(within(t).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual([expect.stringMatching(/^1Ø109,9510,05CC, emniyet, Kritik/), expect.stringMatching(/^2Ø209,9510,05/)]);
    expect(screen.getByText(/2 ölçü, 1 kritik/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Resim üzerinde düzenle' }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/resimler'); });
    expect(new URLSearchParams(kmAramasi()).get('parca')).toBe('61');
  });

  it('eski revizyon güncelin arkasındadır ve seçilebilir', async () => {
    const s = parcali();
    s.studyo!.parcalar = { 61: { resimler: [resim(10, { aktif: false, revizyon: 'C', balonlar: [balon(1), balon(2), balon(3), balon(4)] }), resim(9, { eski: true, revizyon: 'A', balonlar: [balon(1), balon(2), balon(3)] }), resim(1)], numunePlanlari: [], alinmamis: 0 } };
    await parcayiAc(OKUYAN, {}, s, 'DNM-61');
    expect(within(await screen.findByRole('table', { name: 'Ölçüler' })).getAllByRole('row')).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Resim ya da model'), { target: { value: '9' } });
    expect(within(screen.getByRole('table', { name: 'Ölçüler' })).getAllByRole('row')).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'Resim üzerinde düzenle' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Resmi aç' })).toBeTruthy();
  });

  it('ölçüsü olmayan parçada ölçüm uyarır ve Ölçüler sekmesine döner', async () => {
    await parcayiAc(MUAYENECI);
    fireEvent.click(sekme(/^Muayeneler/));
    fireEvent.click(screen.getByRole('button', { name: 'Ölçüm yap' }));
    expect(await screen.findByText('Bu parçanın ölçüsü yok; önce resimden ölçü alın.')).toBeTruthy();
    await waitFor(() => { expect(sekme(/^Ölçüler/).getAttribute('aria-selected')).toBe('true'); });
  });

  it('muayeneler yalnız bu parçanındır, yeniden eskiye; satır kaydı açar', async () => {
    const baska = { _id: 'i9', no: 'MU-9', tur: 'Final', parcaNo: 'DNM-02', tarih: '2026-10-09', sonuc: 'Kabul' };
    await parcayiAc(MUAYENECI, { ...KAYITLAR, insp: [...KAYITLAR.insp!, baska] });
    fireEvent.click(sekme(/^Muayeneler$/));
    const t = await screen.findByRole('table', { name: 'Muayeneler' });
    expect(within(t).getAllByRole('row').slice(1).map((r) => /MU-\d|LOT-\d/.exec(r.textContent ?? '')?.[0])).toEqual(['LOT-1', 'MU-1']);
    fireEvent.click(within(t).getByRole('row', { name: /MU-1/ }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/kayitlar'); });
    expect(await screen.findByRole('dialog', { name: /MU-1/ })).toBeTruthy();
  });

  it('giriş kontrolü ve hatalı parça kararı onaylayana görünür; okunamazsa söylenir', async () => {
    const uc: SunucuSecenegi['uc'] = (_y, yol) => (yol === '/kalite-merkezi/karar-ozetleri' ? json(500, { kod: 'SUNUCU_HATASI', mesaj: 'Deneme' }) : null);
    await parcayiAc(MUHENDIS, KAYITLAR, { uc });
    fireEvent.click(sekme(/^Muayeneler/));
    expect(await screen.findByText(/Giriş kontrolü ve hatalı parça kararları okunamadı/)).toBeTruthy();
  });

  it('uygunsuzluk aynı sayfada açılır; bildirim parça bilgisiyle gelir', async () => {
    await parcayiAc(MUAYENECI);
    fireEvent.click(sekme(/^Uygunsuzluk \(1\)$/));
    fireEvent.click(within(await screen.findByRole('table', { name: 'Parçanın uygunsuzlukları' })).getByRole('row', { name: /NCR-1/ }));
    expect(await screen.findByRole('dialog', { name: /NCR-1/ })).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi/parcalar');
    cleanup(); vi.unstubAllGlobals();
    await parcayiAc(MUAYENECI);
    fireEvent.click(screen.getByRole('button', { name: /diğer işlemler/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Uygunsuzluk bildir' }));
    expect((await screen.findAllByDisplayValue(/DNM-01/)).length).toBeGreaterThan(0);
  });

  it('revizyon yürürlükteki resimden gelir; başlıkta ve bildirimde yazar', async () => {
    const o = parcali();
    o.studyo!.parcalar = { 61: { resimler: [resim(9, { eski: true, revizyon: 'A' }), resim(1)], numunePlanlari: [], alinmamis: 0 } };
    await parcayiAc(MUAYENECI, {}, o, 'DNM-61');
    expect(await screen.findByText(/^\s*Rev B/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /diğer işlemler/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Uygunsuzluk bildir' }));
    expect(await screen.findByDisplayValue('B')).toBeTruthy();
  });

  it('PPAP: yalnız bu parçanın dosyaları; dosyası olmayanda yazan açar, okuyan açamaz', async () => {
    await parcayiAc(MUAYENECI, {}, parcali({}, [dosya(3, 61), dosya(5, 61, { pswDurumu: 'ret' }), dosya(4, 62)]), 'DNM-61');
    fireEvent.click(sekme(/^PPAP \(1\)$/));
    const t = await screen.findByRole('table', { name: 'PPAP dosyaları' });
    expect(within(t).getAllByRole('row').slice(1).map((r) => /PPAP-\d/.exec(r.textContent ?? '')?.[0])).toEqual(['PPAP-5', 'PPAP-3']);
    expect(screen.getByRole('button', { name: 'PPAP dosyası aç' })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    await parcayiAc(OKUYAN, {}, parcali(), 'DNM-61');
    fireEvent.click(sekme(/^PPAP$/));
    expect(await screen.findByText('Bu parçanın PPAP dosyası yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'PPAP dosyası aç' })).toBeNull();
  });

  it('tek PPAP dosyası doğrudan açılır', async () => {
    const s = await parcayiAc(MUAYENECI, {}, parcali({}, [dosya(3, 61)]), 'DNM-61');
    fireEvent.click(sekme(/^PPAP \(1\)$/));
    await waitFor(() => { expect(s.fetch.mock.calls.some(([a]) => a === '/api/kalite-merkezi/ppap/3')).toBe(true); });
  });

  it('ölçüm analizi parçayı yeniden sordurmaz; eski seri yalnız bu parçanındır', async () => {
    const seri = (id: string, parcaNo: string, char: string) => ({ _id: id, parcaNo, parcaAdi: 'Deneme', char, nominal: 10, altTol: 0.1, ustTol: 0.1, degerler: [10, 10.01, 9.99], tarih: '2026-10-01' });
    await parcayiAc(MUAYENECI, { spc: [seri('q1', 'DNM-61', 'Delik'), seri('q2', 'DNM-62', 'Kanal')] }, parcali(), 'DNM-61');
    fireEvent.click(sekme(/^Ölçüm analizi$/));
    expect(await screen.findByText(/tablodan ölçü seçin/)).toBeTruthy();
    expect(screen.queryByLabelText('Parça')).toBeNull();
  });

  it('okuyan parça sayfasında yazma düğmelerini görmez', async () => {
    await parcayiAc(OKUYAN);
    expect(screen.queryByRole('button', { name: 'Ölçüm yap' })).toBeNull();
    const menu = screen.queryByRole('button', { name: /diğer işlemler/ });
    if (menu) fireEvent.click(menu);
    for (const ad of ['Uygunsuzluk bildir', 'Parça bilgisini düzenle']) expect(screen.queryByRole('menuitem', { name: ad })).toBeNull();
  });

  it('Belgeler sekmesi ortak ek bölümünü taşır; okuyan belge ekleyemez', async () => {
    await parcayiAc(MUAYENECI);
    fireEvent.click(sekme(/^Belgeler/));
    expect(await screen.findByRole('button', { name: 'Belge ekle' })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    await parcayiAc(OKUYAN);
    fireEvent.click(sekme(/^Belgeler/));
    expect(screen.queryByRole('button', { name: 'Belge ekle' })).toBeNull();
  });

  it('Parçalar düğmesi listeye döner', async () => {
    await parcayiAc(MUAYENECI);
    fireEvent.click(screen.getByRole('button', { name: 'Parçalar' }));
    await satir(/DNM-02/);
  });
});

describe('Parça kuralları', () => {
  it('PPAP: onaylanan ve reddedilen kapalıdır, şartlı onay açıktır', () => {
    expect((['hazirlaniyor', 'gonderildi', 'onaylandi', 'sartli', 'ret'] as const).filter((pswDurumu) => ppapAcikMi({ pswDurumu }))).toEqual(['hazirlaniyor', 'gonderildi', 'sartli']);
  });
  it('okunamayan ölçü sayısı "ölçüsü yok" sayılmaz', () => {
    const p = { ppap: null, acikOlay: 0 };
    expect([null, 0, 3].map((olcu) => parcaUyar({ ...p, olcu }, 'olcu'))).toEqual([false, true, false]);
  });
  it('kartı olan parçanın dosyası kart numarasıyla, kartı olmayanınki parça numarasıyla bulunur', () => {
    const l = [dosya(1, 61, { parcaKodu: 'DNM-62' }), dosya(2, 62, { parcaKodu: 'dnm-62' })];
    expect(parcaninDosyalari(l, { k: 'DNM-62', meta: { _id: '', malzemeNo: 62 } }).map((d) => d.id)).toEqual([2]);
    expect(parcaninDosyalari(l, { k: 'DNM-62', meta: null }).map((d) => d.id)).toEqual([2, 1]);
  });
});
