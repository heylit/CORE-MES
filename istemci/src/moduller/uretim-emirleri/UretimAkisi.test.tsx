import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { URETIM_AKISI_ASAMALARI } from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { UretimAkisi } from './UretimAkisi.tsx';
import { OKUYUCU, ac, json, sunucuKur, type Istek } from './test-ortak.tsx';

vi.mock('../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const adim = (id: number, opNo: number, ad: string) => ({ id, opNo, ad, makineId: null, makineler: [], operatorIdleri: [2], giren: 40, girilen: 0, tur: 'uretim', fason: null, fasonFirma: null });
// Emir 12'nin iç kimliği, öteki emrin numarasıyla aynı rakamlardır: yazılan numara iç kimlikle eşlenmez.
const EMIRLER = [
  { id: 7, no: 'ORN-UE-7', parca: 'ORN Flanş', adet: 50, siparis: null, adimlar: [adim(31, 30, 'ORN Taşlama'), adim(32, 40, 'ORN Çapak')] },
  { id: 12, no: '4500', parca: 'ORN Mil', adet: 5, siparis: null, adimlar: [adim(41, 10, 'ORN Torna'), adim(42, 20, 'ORN Freze')] },
  { id: 4500, no: '12', parca: 'ORN Pim', adet: 8, siparis: null, adimlar: [adim(51, 10, 'ORN Kesme'), adim(52, 20, 'ORN Delme')] },
];
const ASAMALAR = Object.fromEntries(URETIM_AKISI_ASAMALARI.map((a) => [a, { toplam: 0, sorunlu: 0 }]));
const SECENEKLER = { emirler: EMIRLER, operatorler: [{ id: 2, ad: 'ORN Operatör' }], hurdaNedenleri: [] };
let istekler: Istek[] = [];
const Adres = () => <output data-testid="adres">{useLocation().search}</output>;
function kur(secenekler: () => Response = () => json(200, SECENEKLER), yollar: Parameters<typeof sunucuKur>[1] = {}, adres = '/') {
  istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.uretim-ekle'] }, {
    'GET /akis/uretim-akisi': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50, asamalar: ASAMALAR }),
    'GET /adimli-emirler/elle-hareket/secenekler': secenekler,
    ...yollar,
  });
  ac([{ yol: '/', ekran: () => <><UretimAkisi ara="" /><Adres /></> }], adres);
}
const form = () => screen.getByRole('dialog', { name: /Üretim ekle|Fason hareketi ekle/ });
const formAc = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Üretim ekle' })); return within(form()); };
const emirAra = async (metin: string) => {
  const f = await formAc();
  fireEvent.click(f.getByRole('button', { name: 'Emir' }));
  fireEvent.change(await screen.findByRole('combobox', { name: 'Emir ara' }), { target: { value: metin } });
  return f;
};
const emirSec = async (metin: string) => {
  const f = await emirAra(metin);
  await waitFor(() => { expect(screen.getAllByRole('option', { name: /adet$/ }).length).toBeGreaterThan(0); });
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Emir ara' }), { key: 'Enter' });
  return f;
};
// Zorunlu alanın etiketi yıldızlıdır; eksik varken Kaydet sayısını da yazar.
const alan = (ad: string) => within(form()).getByLabelText<HTMLInputElement | HTMLSelectElement>(new RegExp(`^${ad}( \\*)?$`));
const yaz = (ad: string, deger: string) => { fireEvent.change(alan(ad), { target: { value: deger } }); };
const adimlar = () => Array.from((alan('Operasyon') as HTMLSelectElement).options).map((o) => o.textContent);
const kaydet = (ad = 'Kaydet') => { fireEvent.click(within(form()).getByRole('button', { name: ad === 'Kaydet' ? /^Kaydet( \(\d+ eksik\))?$/ : ad })); };

describe('Üretim ekle: emir numarası elle yazılır (4809)', () => {
  it('numara yazılıp Enter\'a basılınca emir bağlanır ve operasyonları gelir', async () => {
    kur();
    await emirSec('orn-ue-7');
    expect(adimlar()).toEqual(['Seçin', 'OP 30 ORN Taşlama', 'OP 40 ORN Çapak']);
  });
  it('yazılan rakam başka emrin iç kimliğiyle eşlenmez; numarası aynı olan emir üste gelir', async () => {
    // "12" başka emrin numarasının içinde de geçer ve o emir listede önce durur.
    kur(() => json(200, { ...SECENEKLER, emirler: [{ ...EMIRLER[0]!, no: 'ORN-UE-127' }, ...EMIRLER.slice(1)] }));
    await emirSec('12');
    expect(adimlar()).toEqual(['Seçin', 'OP 10 ORN Kesme', 'OP 20 ORN Delme']);
  });
  it('listede olmayan numara bağlanmaz; kaydedince emir istenir ve odak emre gider', async () => {
    kur();
    const f = await emirAra('ORN-UE-99');
    expect(await screen.findByText('Aramaya uyan yok.')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Emir ara' }), { key: 'Escape' });
    kaydet();
    expect(f.getByText('Emir seçin', { selector: '[role=alert]' })).toBeTruthy();
    await waitFor(() => { expect(document.activeElement).toBe(f.getByRole('button', { name: 'Emir' })); });
  });
  it('emir değişince önceki emrin operasyonu, üreteni ve makinesi bırakılır', async () => {
    kur(() => json(200, { ...SECENEKLER, operatorler: [{ id: 2, ad: 'ORN Operatör' }, { id: 3, ad: 'ORN Operatör 3' }], emirler: [EMIRLER[0]!, { ...EMIRLER[1]!, adimlar: EMIRLER[1]!.adimlar.map((a) => ({ ...a, operatorIdleri: [3, 4] })) }] }));
    await emirSec('ORN-UE-7');
    yaz('Operasyon', '31');
    expect(alan('Üreten').value).toBe('2');
    const f = within(form());
    fireEvent.click(f.getByRole('button', { name: 'Emir' }));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Emir ara' }), { target: { value: '4500' } });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Emir ara' }), { key: 'Enter' });
    expect(alan('Operasyon').value).toBe('');
    yaz('Operasyon', '41');
    expect(alan('Üreten').value, 'önceki emrin üreteni bırakılır, bu operasyonun tek uygun kişisi seçilir').toBe('3');
  });
});

describe('Üretim ekle formu (5425)', () => {
  const gonderilen = () => istekler.filter((i) => i.yontem === 'POST');
  let cevap: (n: number) => Response = () => json(200, { uyari: null });
  let emirler: readonly unknown[] = EMIRLER;
  beforeEach(() => { cevap = () => json(200, { uyari: null }); emirler = EMIRLER; });
  const formluKur = () => kur(() => json(200, { ...SECENEKLER, emirler, hurdaNedenleri: [{ id: 5, ad: 'ORN Ölçü' }] }), {
    'POST /adimli-emirler/7/elle-hareket': () => cevap(gonderilen().length),
  });
  const doldur = async () => { const f = await emirSec('ORN-UE-7'); yaz('Operasyon', '31'); yaz('Sağlam', '4'); return f; };

  it('hatalar Kaydet\'e basınca çıkar ve ilk hatalı alana gidilir; hurda yazılınca neden istenir', async () => {
    formluKur();
    const f = await emirSec('ORN-UE-7');
    expect(form().querySelector('[aria-invalid="true"]')).toBeNull();
    yaz('Operasyon', '31');
    kaydet();
    expect(f.getByRole('button', { name: 'Kaydet (1 eksik)' })).toBeTruthy();
    await waitFor(() => { expect(document.activeElement).toBe(alan('Sağlam')); });
    expect(f.queryByLabelText('Hurda nedeni')).toBeNull();
    yaz('Hurda', '2');
    expect(f.getByText('Hurda nedeni seçin')).toBeTruthy();
    yaz('Hurda nedeni', '5');
    kaydet();
    await waitFor(() => { expect(gonderilen()).toHaveLength(1); });
    expect(gonderilen()[0]!.govde).toEqual({ isEmriId: 31, baslangic: null, bitis: null, saglam: 0, hurda: 2, hurdaNedeniId: 5, operatorId: 2, makineId: null, not: null });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('yalnız tarih gün olarak, tarih ve saat an olarak gider', async () => {
    formluKur();
    await doldur();
    yaz('Başlangıç tarihi', '2026-01-05');
    yaz('Bitiş tarihi', '2026-01-05');
    yaz('Bitiş saati', '08:30');
    kaydet();
    await waitFor(() => { expect(gonderilen()).toHaveLength(1); });
    expect(gonderilen()[0]!.govde).toMatchObject({ baslangic: '2026-01-05', bitis: new Date(2026, 0, 5, 8, 30).toISOString() });
  });

  it('"Kaydet ve yeni" emir, operasyon, üreten ve makineyi tutar, adet ve zamanı boşaltır; ikinci kayıt yeni istek kimliğiyle gider', async () => {
    formluKur();
    await doldur();
    yaz('Bitiş tarihi', '2026-01-05');
    kaydet('Kaydet ve yeni');
    await waitFor(() => { expect(alan('Sağlam').value).toBe(''); });
    expect([alan('Operasyon').value, alan('Üreten').value, alan('Bitiş tarihi').value]).toEqual(['31', '2', '']);
    await waitFor(() => { expect(document.activeElement).toBe(alan('Sağlam')); });
    yaz('Sağlam', '4');
    kaydet();
    await waitFor(() => { expect(gonderilen()).toHaveLength(2); });
    expect(gonderilen()[0]!.kimlik).toBeTruthy();
    expect(gonderilen()[1]!.kimlik).not.toBe(gonderilen()[0]!.kimlik);
  });

  it('"Kaydet ve yeni"den sonra biten operasyon seçili kalmış sayılmaz: yeniden seçilmesi istenir', async () => {
    formluKur();
    const f = await doldur();
    emirler = [{ ...EMIRLER[0]!, adimlar: EMIRLER[0]!.adimlar.slice(1) }];
    kaydet('Kaydet ve yeni');
    await waitFor(() => { expect(adimlar()).toEqual(['Seçin', 'OP 40 ORN Çapak']); });
    yaz('Sağlam', '1');
    kaydet();
    expect(await f.findByText('Listede yok; listeden seçin')).toBeTruthy();
    expect(gonderilen()).toHaveLength(1);
  });

  it('ret formda yazar ve yazılanlar durur; sonucu bilinmeyen hatada aynı kimlik, kesin retten sonra yeni kimlik gider', async () => {
    // Sonucu bilinmeyen istek önce kendiliğinden iki kez yinelenir.
    cevap = (n) => (n <= 3 ? json(503, { kod: 'GECICI', mesaj: 'ORN geçici' }) : n === 4 ? json(409, { kod: 'CAKISMA', mesaj: 'ORN emir bitti' }) : json(200, { uyari: null }));
    formluKur();
    const f = await doldur();
    kaydet();
    await f.findByRole('alert', {}, { timeout: 5000 });
    kaydet();
    expect(await f.findByText('ORN emir bitti')).toBeTruthy();
    // Ret formun başındadır, Kaydet sonunda: odak rete gider.
    expect(document.activeElement?.textContent).toBe('ORN emir bitti');
    expect(alan('Sağlam').value).toBe('4');
    kaydet();
    await waitFor(() => { expect(gonderilen()).toHaveLength(5); });
    const kimlikler = gonderilen().map((i) => i.kimlik);
    expect(new Set(kimlikler.slice(0, 4)).size).toBe(1);
    expect(kimlikler[4]).not.toBe(kimlikler[3]);
  }, 10_000);

  it('"Uyarıyla geç" engeli formda listelenir; "Onaylayıp yaz" basılan düğmenin işini sürdürür', async () => {
    cevap = (n) => (n === 1 ? json(409, { kod: 'CAKISMA', mesaj: 'ORN onay ister', ayrinti: { elleEngelleri: [{ kod: 'hazirlik', metin: 'ORN önceki adım bitmedi' }] } }) : json(200, { uyari: null }));
    formluKur();
    const f = await doldur();
    kaydet('Kaydet ve yeni');
    expect((await f.findByRole('list', { name: 'Uyarıyla geçilecek engeller' })).textContent).toContain('ORN önceki adım bitmedi');
    expect(document.activeElement?.textContent).toContain('ORN önceki adım bitmedi');
    for (const ad of ['Kaydet', 'Kaydet ve yeni']) expect(f.getByRole<HTMLButtonElement>('button', { name: ad }).disabled, ad).toBe(true);
    fireEvent.click(f.getByRole('button', { name: 'Onaylayıp yaz' }));
    await waitFor(() => { expect(alan('Sağlam').value).toBe(''); });
    expect((gonderilen()[0]!.govde as { engelOnayi?: boolean }).engelOnayi).toBeUndefined();
    expect(gonderilen()[1]!.govde).toMatchObject({ saglam: 4, engelOnayi: true });
  });

  it('doluyken Vazgeç ve Escape sorar, vazgeçilirse yazılanlar durur; boşken sormadan kapanır', async () => {
    formluKur();
    const f = await doldur();
    for (const kapat of [() => { fireEvent.click(f.getByRole('button', { name: 'Vazgeç' })); }, () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }); }]) {
      kapat();
      const soru = await screen.findByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' });
      fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
      await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' })).toBeNull(); });
      expect(alan('Sağlam').value).toBe('4');
    }
    yaz('Sağlam', '');
    fireEvent.click(f.getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(gonderilen()).toHaveLength(0);
  });
});

describe('Kayıtlar: zaman aralığı (5425 K6)', () => {
  const aralik = (istek: string | undefined) => new URLSearchParams(istek?.split('?')[1]).get('aralik');
  const adres = () => new URLSearchParams(screen.getByTestId('adres').textContent);
  const son = () => istekler.filter((i) => i.yol.startsWith('/akis/uretim-akisi')).at(-1)?.yol;
  it('adreste aralık yoksa Tümü ile açılır; seçim adrese yazılır, Tümü adresten kalkar', async () => {
    kur();
    await waitFor(() => { expect(aralik(son())).toBe('tumu'); });
    fireEvent.click(screen.getByRole('button', { name: 'Filtre' }));
    fireEvent.change(await screen.findByLabelText('Zaman'), { target: { value: '24s' } });
    await waitFor(() => { expect(aralik(son())).toBe('24s'); });
    expect(adres().get('aralik')).toBe('24s');
    fireEvent.change(screen.getByLabelText('Zaman'), { target: { value: 'tumu' } });
    await waitFor(() => { expect(aralik(son())).toBe('tumu'); });
    expect(adres().get('aralik')).toBeNull();
  });
  it('adresteki aralık ve tarihler açılışta geçerlidir; tanınmayan aralık Tümü sayılır', async () => {
    kur(undefined, {}, '/?aralik=ozel&bas=2026-01-02&bit=2026-01-05');
    await waitFor(() => { expect(son()).toContain('aralik=ozel'); });
    expect(son()).toContain('bas=2026-01-02&bit=2026-01-05');
    cleanup();
    kur(undefined, {}, '/?aralik=yarin');
    await waitFor(() => { expect(aralik(son())).toBe('tumu'); });
  });
});

describe('Kayıtlar: Filtre, sorunlu sayısı ve sunucu sıralaması (5658)', () => {
  const satir = { id: 'a1', zaman: '2026-12-05T08:10:00Z', asama: 'uretim', islem: 'Çalışma', emir: { id: 7, no: 'ORN-UE-7' }, parca: null, adim: null, makine: null, istasyon: null, ureten: null,
    baslangic: null, bitis: null, sureDk: null, saglam: 4, hurda: 0, kaynak: null, sonuc: 'yazildi', sahip: null, neden: null, giren: null, nereden: null, cikan: null, nereye: null };
  const cevap = { satirlar: [satir], toplam: 120, sayfa: 1, sayfaBoyu: 50, asamalar: { ...ASAMALAR, uretim: { toplam: 100, sorunlu: 3 }, kapanis: { toplam: 20, sorunlu: 0 } } };
  const son = () => new URLSearchParams(istekler.filter((i) => i.yol.startsWith('/akis/uretim-akisi?')).at(-1)?.yol.split('?')[1]);
  const kayitliKur = (adres = '/') => { kur(undefined, { 'GET /akis/uretim-akisi': (_, q) => json(200, { ...cevap, sayfa: Number(q.get('sayfa')) }) }, adres); };

  it('sorunlu sayısı panel açılmadan görünür ve basınca süzer; çip kaldırılınca sorgudan düşer', async () => {
    kayitliKur();
    fireEvent.click(await screen.findByRole('button', { name: 'Sorunlu 3' }));
    await waitFor(() => { expect(son().get('sorunlu')).toBe('1'); });
    expect(screen.queryByRole('button', { name: 'Sorunlu 3' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Yalnız sorunlu süzgecini kaldır' }));
    await waitFor(() => { expect(son().get('sorunlu')).toBeNull(); });
  });

  it('başlıktan sıralama ve süzgeç sunucuya gider, liste ilk sayfadan okunur; sıralanamayan sütunda düğme yoktur', async () => {
    kayitliKur();
    const t = await screen.findByRole('table', { name: 'Üretim kayıtları' });
    fireEvent.click(screen.getByRole('button', { name: /Sonraki/ }));
    await waitFor(() => { expect(son().get('sayfa')).toBe('2'); });
    fireEvent.click(within(t).getByRole('button', { name: /^Sağlam(?! sütunu)/ }));
    await waitFor(() => { expect([son().get('sirala'), son().get('yon'), son().get('sayfa')]).toEqual(['saglam', 'artan', '1']); });
    expect(within(t).getAllByRole('columnheader').filter((h) => h.querySelector('.tc-tablo-sirala')).map((h) => h.getAttribute('data-sutun') ?? h.textContent?.slice(0, 4))).not.toContain('nereye');
    fireEvent.click(screen.getByRole('button', { name: /Sonraki/ }));
    await waitFor(() => { expect(son().get('sayfa')).toBe('2'); });
    fireEvent.click(screen.getByRole('button', { name: 'Sorunlu 3' }));
    await waitFor(() => { expect([son().get('sorunlu'), son().get('sayfa')]).toEqual(['1', '1']); });
  });

  it('bir süzgecin çipi kaldırılınca ötekiler kalır', async () => {
    kayitliKur('/?asama=kalite&kaynak=elle&sorunlu=1');
    fireEvent.click(await screen.findByRole('button', { name: /^Kaynak: .* süzgecini kaldır$/ }));
    await waitFor(() => { expect([son().get('asama'), son().get('kaynak'), son().get('sorunlu')]).toEqual(['kalite', null, '1']); });
  });

  it('CSV ekrandaki sıralamayla istenir', async () => {
    kur(undefined, { 'GET /akis/uretim-akisi': () => json(200, cevap), 'GET /akis/uretim-akisi/csv': () => json(200, { satirlar: [satir] }) });
    const t = await screen.findByRole('table', { name: 'Üretim kayıtları' });
    fireEvent.click(within(t).getByRole('button', { name: /^Sağlam(?! sütunu)/ }));
    fireEvent.click(within(t).getByRole('button', { name: /^Sağlam(?! sütunu)/ }));
    await waitFor(() => { expect([son().get('sirala'), son().get('yon')]).toEqual(['saglam', 'azalan']); });
    fireEvent.click(screen.getByText('CSV dışa aktar'));
    await waitFor(() => { expect(csvIndir).toHaveBeenCalled(); });
    const c = new URLSearchParams(istekler.find((i) => i.yol.startsWith('/akis/uretim-akisi/csv?'))?.yol.split('?')[1]);
    expect([c.get('sirala'), c.get('yon')]).toEqual(['saglam', 'azalan']);
  });

  it('"Süzgeci temizle" aramayı, Filtre\'yi ve sütun süzgecini birlikte kaldırır', async () => {
    kur(undefined, { 'GET /akis/uretim-akisi': (_, q) => json(200, q.has('ara') ? { ...cevap, satirlar: [], toplam: 0 } : cevap) }, '/?asama=uretim');
    const t = await screen.findByRole('table', { name: 'Üretim kayıtları' });
    fireEvent.click(within(t).getByRole('button', { name: 'Emir sütunu' }));
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Emir süzgeci' }), { target: { value: 'ue-7' } });
    await waitFor(() => { expect(son().get('s_emir')).toBe('ue-7'); });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Kayıtlarda ara' }), { target: { value: 'yok' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Süzgeci temizle' }));
    await waitFor(() => { expect([son().get('ara'), son().get('asama'), son().get('s_emir')]).toEqual([null, null, null]); });
  });

  it('sayım sınırında not, sıralı listede yalnız en yenilerin sıralandığını söyler', async () => {
    kur(undefined, { 'GET /akis/uretim-akisi': () => json(200, { ...cevap, toplam: 10000, toplamSinirli: true }) });
    const t = await screen.findByRole('table', { name: 'Üretim kayıtları' });
    expect(await screen.findByText(/en yeniler listeleniyor/)).toBeTruthy();
    fireEvent.click(within(t).getByRole('button', { name: /^Sağlam(?! sütunu)/ }));
    expect(await screen.findByText(/yalnız en yeniler sıralanıyor/)).toBeTruthy();
  });

  it('adresteki süzgeç açılışta geçerlidir; tanınmayan aşama ve kaynak yok sayılır', async () => {
    kayitliKur('/?asama=kalite&kaynak=elle&sorunlu=1');
    await waitFor(() => { expect([son().get('asama'), son().get('kaynak'), son().get('sorunlu')]).toEqual(['kalite', 'elle', '1']); });
    cleanup();
    kayitliKur('/?asama=yok&kaynak=x&sorunlu=5');
    await waitFor(() => { expect(istekler.some((i) => i.yol.startsWith('/akis/uretim-akisi?'))).toBe(true); });
    expect([son().get('asama'), son().get('kaynak'), son().get('sorunlu')]).toEqual([null, null, null]);
  });

  it('eksik ya da ters tarih aralığında istek gitmez, neden yazar, Filtre açılabilir kalır', async () => {
    kayitliKur('/?aralik=ozel&bas=2026-01-05&bit=2026-01-02');
    expect(await screen.findByText('Bitiş başlangıçtan önce olamaz')).toBeTruthy();
    expect(istekler.some((i) => i.yol.startsWith('/akis/uretim-akisi'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Filtre (1)' }));
    fireEvent.change(within(screen.getByRole('group', { name: 'Filtre' })).getByLabelText('Bitiş', { selector: 'input' }), { target: { value: '2026-01-07' } });
    await waitFor(() => { expect([son().get('bas'), son().get('bit')]).toEqual(['2026-01-05', '2026-01-07']); });
  });
});
