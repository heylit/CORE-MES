import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { EMIR_LISTESI, emirSayfasiAc, json, ornekDurum, rrAc, sunucuKur, YONETICI, type Istek } from '../test-ortak.tsx';
import { adimOrnegi } from '../rotalar/test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4282 D5: partilere tam dağıtım ekranı. Emrin bütün adedi partilere gider; ana emir üretmez, partilerin üst kaydı olur.
// Veri uydurmadır (test-ortak ornekDurum: UE-0001, 10 adet).
const DAGIT = '/adimli-emirler/61/partilere-dagit';
const dagitim = (istekler: readonly Istek[]) => istekler.filter((i) => i.yontem !== 'GET' && i.yol === DAGIT);
const adim = (opNo: number, seq: number) => ({ ...adimOrnegi(), id: `s${String(opNo)}`, seq, opNo, name: `Adım ${String(opNo)}` });
const ucAdimli = () => {
  const d = ornekDurum();
  d.routes = { '11': { base: null, steps: [adim(10, 1), adim(20, 2), adim(30, 3)] } } as unknown as typeof d.routes;
  d.emirler = { ...d.emirler!, orders: d.emirler!.orders.map((o) => ({ ...o, status: 'serbest' as const })) };
  return d;
};
const emir61 = {
  id: 61, parti: { ustEmirId: null, bolunmeSira: null, altEmirIdleri: [], birlestigiEmirId: null, birlesmeOpNo: null },
  isEmirleri: [{ id: 701, opNo: 10, sira: 1, durum: 'bekliyor' }, { id: 702, opNo: 20, sira: 2, durum: 'bekliyor' }, { id: 703, opNo: 30, sira: 3, durum: 'bekliyor' }], surum: 1,
};
const sayfa = async () => {
  emirSayfasiAc(61);
  const b = await screen.findByRole('region', { name: 'Emir sayfası' });
  await within(b).findByRole('button', { name: /işlemleri$/ });
  return b;
};
const partiPaneli = async () => {
  const istekler = sunucuKur(YONETICI, {
    durum: ucAdimli(),
    yazmalar: { 'GET /adimli-emirler/61': () => json(200, { emir: emir61 }), [`POST ${DAGIT}`]: () => json(200, { emir: emir61, altEmirIdleri: [62, 63], ayriEmirIdleri: [], anaIptal: false }) },
  });
  const ayrinti = await sayfa();
  fireEvent.click(within(ayrinti).getByRole('button', { name: 'UE-0001 işlemleri' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }));
  fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl' }));
  return { istekler, ayrinti };
};
const adetler = (k: HTMLElement) => within(k).getAllByLabelText(/^Parti \d+$/, { selector: 'input' }).map((i) => (i as HTMLInputElement).value);
const dagitilmayan = (k: HTMLElement) => (within(k).getByLabelText('Dağıtılmayan', { selector: 'input' }) as HTMLInputElement).value;
const gonder = (k: HTMLElement) => within(k).getByRole('button', { name: 'Partilere böl ve onaya gönder' });

describe('4282 D5 partilere tam dağıtım ekranı', () => {
  it('hızlı doldurma: parti sayısıyla artan son partiye, parti başına adetle kalan son partiye; sınır dışı satır açmaz ve nedenini yazar', async () => {
    const { ayrinti } = await partiPaneli();
    expect(within(ayrinti).queryByRole('button', { name: 'Eşit böl' })).toBeNull();
    const kutu = within(ayrinti).getByRole('group', { name: 'Hızlı doldur' });
    fireEvent.change(within(kutu).getByLabelText('Parti sayısı', { selector: 'input' }), { target: { value: '3' } });
    fireEvent.click(within(kutu).getByRole('button', { name: 'Doldur' }));
    expect(adetler(ayrinti)).toEqual(['3', '3', '4']);
    expect(dagitilmayan(ayrinti)).toBe('0');
    fireEvent.change(within(kutu).getByRole('combobox', { name: 'Hızlı doldur' }), { target: { value: 'basina' } });
    fireEvent.change(within(kutu).getByLabelText('Parti başına adet', { selector: 'input' }), { target: { value: '4' } });
    fireEvent.click(within(kutu).getByRole('button', { name: 'Doldur' }));
    expect(adetler(ayrinti)).toEqual(['4', '4', '2']);
    fireEvent.change(within(kutu).getByLabelText('Parti başına adet', { selector: 'input' }), { target: { value: '10' } });
    fireEvent.click(within(kutu).getByRole('button', { name: 'Doldur' }));
    // Hata satırın altında okunur (alanın altında dursa yalnız o alan uzar, satır hizadan kayar).
    expect(within(ayrinti).getAllByRole('alert').map((a) => a.textContent)).toContain('En az 2 parti; parti başına adedi küçültün.');
    expect(within(kutu).queryByText('En az 2 parti; parti başına adedi küçültün.')).toBeNull();
    expect(adetler(ayrinti)).toEqual(['4', '4', '2']);
  });

  it('dağıtılmayan adet varken ya da partiler fazlayken gönderme kapalı, nedeni yanında; tek parti gönderilmez; tam toplamda tek istek gider', async () => {
    const { istekler, ayrinti } = await partiPaneli();
    // Engel bir kez, gönder düğmesinin yanında yazılır; önizleme aynı iletiyi yinelemez.
    expect(within(ayrinti).getAllByText('Parti adetlerini girin ya da hızlı doldurun.')).toHaveLength(1);
    fireEvent.change(within(ayrinti).getByLabelText('Parti 1', { selector: 'input' }), { target: { value: '5' } });
    fireEvent.change(within(ayrinti).getByLabelText('Parti 2', { selector: 'input' }), { target: { value: '4' } });
    expect(dagitilmayan(ayrinti)).toBe('1');
    const d = gonder(ayrinti);
    expect(d.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(d.getAttribute('aria-describedby')!)?.textContent).toBe('Dağıtılmayan 1 adet; partilerin toplamı 10 olmalı.');
    expect(within(ayrinti).getAllByText('Dağıtılmayan 1 adet; partilerin toplamı 10 olmalı.')).toHaveLength(1);
    fireEvent.click(d);
    fireEvent.change(within(ayrinti).getByLabelText('Parti 2', { selector: 'input' }), { target: { value: '8' } });
    expect(document.getElementById(gonder(ayrinti).getAttribute('aria-describedby')!)?.textContent).toBe('Partiler 3 adet fazla; toplam 10 olmalı.');
    fireEvent.change(within(ayrinti).getByLabelText('Parti 2', { selector: 'input' }), { target: { value: '' } });
    fireEvent.change(within(ayrinti).getByLabelText('Parti 1', { selector: 'input' }), { target: { value: '10' } });
    expect(document.getElementById(gonder(ayrinti).getAttribute('aria-describedby')!)?.textContent).toBe('En az 2 parti girin.');
    expect(dagitim(istekler)).toHaveLength(0);
    fireEvent.change(within(ayrinti).getByLabelText('Parti 1', { selector: 'input' }), { target: { value: '6' } });
    fireEvent.change(within(ayrinti).getByLabelText('Parti 2', { selector: 'input' }), { target: { value: '4' } });
    expect(gonder(ayrinti).getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(gonder(ayrinti));
    await waitFor(() => { expect(dagitim(istekler)).toHaveLength(1); });
    expect(dagitim(istekler)[0]?.govde).toEqual({ surum: 1, partiler: [{ adet: 6 }, { adet: 4 }] });
    expect(istekler.some((i) => i.yol === '/adimli-emirler/61/bol')).toBe(false);
  });

  it('en az 2 parti kalır; partide ek adım bölümü yoktur, kolda vardır; önizlemede ana emir "partilerde"', async () => {
    const { ayrinti } = await partiPaneli();
    expect((within(ayrinti).getByRole('button', { name: 'Son partiyi çıkar' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Parti ekle' }));
    expect((within(ayrinti).getByRole('button', { name: 'Son partiyi çıkar' }) as HTMLButtonElement).disabled).toBe(false);
    expect(within(ayrinti).queryByRole('group', { name: 'Rework, tamir ya da ek adım' })).toBeNull();
    expect(within(ayrinti).getByText(/Emrin bütün adedi partilere dağıtılır; ana emir üretmez, partilerin üst kaydı olur\./)).toBeTruthy();
    fireEvent.change(within(ayrinti).getByLabelText('Parti 1', { selector: 'input' }), { target: { value: '5' } });
    fireEvent.change(within(ayrinti).getByLabelText('Parti 2', { selector: 'input' }), { target: { value: '5' } });
    const tablo = within(ayrinti).getByRole('table', { name: 'Bölme önizlemesi' });
    expect(within(tablo).getByRole('rowheader', { name: /UE-0001/ }).closest('tr')?.textContent).toContain('partilerde');
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Kol ayır' }));
    fireEvent.click(within(ayrinti).getByRole('button', { name: /^1\. adım/ }));
    fireEvent.click(within(ayrinti).getByRole('button', { name: /^3\. adım/ }));
    expect(within(ayrinti).getByRole('group', { name: 'Rework, tamir ya da ek adım' })).toBeTruthy();
    expect(within(ayrinti).getByLabelText('Ana emirde kalan', { selector: 'input' })).toBeTruthy();
  });

  it('4323 D3b: siparişin teslim takvimi varsayılan partilerdir (adet ve teslim satırdan, bağlı); farklı teslim bağsız, adedi değişen partinin bağı kalkar; gövde teslim ve satırı taşır', async () => {
    const istekler = sunucuKur(YONETICI, {
      durum: ucAdimli(),
      yazmalar: {
        'GET /adimli-emirler/61': () => json(200, { emir: emir61 }),
        'GET /adimli-emirler/61/takvim-partileri': () => json(200, { partiler: [{ takvimId: 31, adet: 4, termin: '2027-01-10' }, { takvimId: 32, adet: 6, termin: '2027-01-20' }] }),
        [`POST ${DAGIT}`]: () => json(200, { emir: emir61, altEmirIdleri: [62, 63], ayriEmirIdleri: [], anaIptal: false }),
      },
    });
    const ayrinti = await sayfa();
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }));
    await waitFor(() => { expect(adetler(ayrinti)).toEqual(['4', '6']); });
    const teslim = (n: number) => within(ayrinti).getByLabelText(`Parti ${String(n)} teslim`, { selector: 'input' }) as HTMLInputElement;
    expect([teslim(1).value, teslim(2).value]).toEqual(['2027-01-10', '2027-01-20']);
    expect(within(ayrinti).getByText(/Partiler siparişin teslim takviminden geldi/)).toBeTruthy();
    expect(within(ayrinti).getByText('Teslim satırı 1, 10.01.2027')).toBeTruthy();
    fireEvent.change(teslim(2), { target: { value: '2027-01-18' } });
    expect(within(ayrinti).getByText('Satırın termini 20.01.2027; bu tarihle bağsız açılır')).toBeTruthy();
    fireEvent.click(gonder(ayrinti));
    await waitFor(() => { expect(dagitim(istekler)).toHaveLength(1); });
    expect(dagitim(istekler)[0]?.govde).toEqual({ surum: 1, partiler: [{ adet: 4, teslim: '2027-01-10', takvimId: 31 }, { adet: 6, teslim: '2027-01-18', takvimId: 32 }] });
  });

  it('4371 D2: dağıtılmamış takvimli emirde ilk teslim işareti; "Bölme\'den dağıt" Bölme\'yi takvim partileriyle açar; işaret yoksa bant yok', async () => {
    const takvimli = { ...emir61, dagitilmamisTakvim: { ilkTermin: '2027-01-10', ilkAdet: 4, satirSayisi: 2 } };
    sunucuKur(YONETICI, {
      durum: ucAdimli(),
      yazmalar: {
        'GET /adimli-emirler/61': () => json(200, { emir: takvimli }),
        'GET /adimli-emirler/61/takvim-partileri': () => json(200, { partiler: [{ takvimId: 31, adet: 4, termin: '2027-01-10' }, { takvimId: 32, adet: 6, termin: '2027-01-20' }] }),
      },
    });
    const ayrinti = await sayfa();
    const bant = await within(ayrinti).findByText('Teslim takvimi dağıtılmadı; ilk teslim 10.01.2027, 4 adet');
    fireEvent.click(within(bant.closest('[data-takvim-isareti]') as HTMLElement).getByRole('button', { name: 'Bölme\'den dağıt' }));
    await waitFor(() => { expect(adetler(ayrinti)).toEqual(['4', '6']); });
    cleanup();
    sunucuKur(YONETICI, { durum: ucAdimli(), yazmalar: { 'GET /adimli-emirler/61': () => json(200, { emir: { ...emir61, dagitilmamisTakvim: null } }) } });
    const bos = await sayfa();
    await waitFor(() => { expect(within(bos).queryByText(/Teslim takvimi dağıtılmadı/)).toBeNull(); });
  });

  it('4323 D3b: adedi değişen partinin satır bağı kalkar; "Teslim takviminden doldur" geri getirir, hızlı doldurma bağları kaldırır; takvimsiz emirde düğme yok, boş teslim ana emrinki', async () => {
    const { ayrinti } = await partiPaneli();
    expect(within(ayrinti).queryByRole('button', { name: 'Teslim takviminden doldur' })).toBeNull();
    expect(within(ayrinti).getAllByText(/^Boşsa ana emrin teslimi/).length).toBe(2);
    cleanup();
    sunucuKur(YONETICI, {
      durum: ucAdimli(),
      yazmalar: {
        'GET /adimli-emirler/61': () => json(200, { emir: emir61 }),
        'GET /adimli-emirler/61/takvim-partileri': () => json(200, { partiler: [{ takvimId: 31, adet: 4, termin: '2027-01-10' }, { takvimId: 32, adet: 6, termin: '2027-01-20' }] }),
      },
    });
    const b = await sayfa();
    fireEvent.click(within(b).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }));
    await waitFor(() => { expect(adetler(b)).toEqual(['4', '6']); });
    fireEvent.change(within(b).getByLabelText('Parti 1', { selector: 'input' }), { target: { value: '3' } });
    expect(within(b).queryByText('Teslim satırı 1, 10.01.2027')).toBeNull();
    fireEvent.click(within(b).getByRole('button', { name: 'Teslim takviminden doldur' }));
    expect(adetler(b)).toEqual(['4', '6']);
    expect(within(b).getByText('Teslim satırı 1, 10.01.2027')).toBeTruthy();
    // Hızlı doldurma satır bağlarını kaldırır (adetler satırlardan gelmez); bağlı partinin teslimi de boşa döner.
    const kutu = within(b).getByRole('group', { name: 'Hızlı doldur' });
    fireEvent.change(within(kutu).getByLabelText('Parti sayısı', { selector: 'input' }), { target: { value: '2' } });
    fireEvent.click(within(kutu).getByRole('button', { name: 'Doldur' }));
    expect(adetler(b)).toEqual(['5', '5']);
    expect(within(b).queryByText(/^Teslim satırı/)).toBeNull();
    expect(within(b).queryByText(/Partiler siparişin teslim takviminden geldi/)).toBeNull();
    expect((within(b).getByLabelText('Parti 1 teslim', { selector: 'input' }) as HTMLInputElement).value).toBe('');
  });

  const ustKayitli = () => {
    const d = ucAdimli();
    const ana = d.emirler!.orders[0]!;
    d.emirler = {
      ...d.emirler!,
      orders: [
        { ...ana, qty: 0, ustKayit: true },
        { ...ana, id: '62', kayitNo: 62, no: 'UE-0001/1', qty: 4, parentId: '61' },
        { ...ana, id: '63', kayitNo: 63, no: 'UE-0001/2', qty: 6, parentId: '61' },
      ],
    };
    return d;
  };

  it('üst kayıt listede ve satır ayrıntısında adet yerine partileriyle görünür ("2 parti, 10 adet")', async () => {
    sunucuKur(YONETICI, { durum: ustKayitli() });
    rrAc(EMIR_LISTESI);
    const b = await screen.findByRole('region', { name: 'Üretim emirleri' });
    await waitFor(() => { expect(b.textContent).toContain('2 parti, 10 adet'); });
    fireEvent.click(within(b).getAllByRole('button', { name: /UE-0001/ })[0]!);
    const ayrinti = await within(b).findByLabelText('UE-0001 ayrıntısı');
    expect(ayrinti.textContent).toContain('2 parti, 10 adet');
  });

  // Durumu sahibi türetir (uretim-emirleri emirDilimi: partisi başlamış üst kayıt 'basladi'); ekran gelen durumu rozetler, kendi adımlarına bakmaz.
  it('üst kaydın durum rozeti partilerinden gelen durumdur: partisi başlamışsa Başladı, hiçbiri başlamamışsa Planlı', async () => {
    const satir = async (durum: 'serbest' | 'uretimde') => {
      const d = ustKayitli();
      d.emirler = { ...d.emirler!, orders: d.emirler!.orders.map((o) => (o.id === '61' || o.id === '62' ? { ...o, status: durum } : o)) };
      sunucuKur(YONETICI, { durum: d });
      rrAc(EMIR_LISTESI);
      const b = await screen.findByRole('region', { name: 'Üretim emirleri' });
      await waitFor(() => { expect(b.textContent).toContain('2 parti, 10 adet'); });
      const metin = within(b).getAllByRole('button', { name: /UE-0001/ })[0]!.closest('[role=row],tr,li,div')!.textContent;
      cleanup();
      return metin;
    };
    const baslamis = await satir('uretimde');
    expect(baslamis).toContain('Başladı');
    expect(baslamis).not.toContain('Planlı');
    const baslamamis = await satir('serbest');
    expect(baslamamis).toContain('Planlı');
    expect(baslamamis).not.toContain('Başladı');
  });

  it('üst kayıt sayfasında not bir kez yazılır; plan yerleşimi uyarısı, Böl ve Adım ekle yoktur', async () => {
    sunucuKur(YONETICI, { durum: ustKayitli(), yazmalar: { 'GET /adimli-emirler/61': () => json(200, { emir: emir61 }) } });
    const ayrinti = await sayfa();
    expect(within(ayrinti).getAllByText(/partilere dağıtıldı/)).toHaveLength(1);
    expect(within(ayrinti).getByText(/Bu emir partilere dağıtıldı: üretmez, partilerin üst kaydıdır\./)).toBeTruthy();
    expect(within(ayrinti).queryByText(/plan motorunun yerleşiminde yok/)).toBeNull();
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'UE-0001 işlemleri' }));
    expect(screen.queryByRole('menuitem', { name: 'Böl (parti ya da kol)' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Adım ekle|Ek operasyon/ })).toBeNull();
  });
});
