import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AcikSiparisSatiri, AcikSiparisSatirlariCevabi, KonumlarCevabi, MalKabullerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, ac, json, sunucuKur } from './test-ortak.tsx';
import { bosSatir, kalemSayisi } from './MalKabul.tsx';
import type * as BelgeMerkezi from '../belge-merkezi/disari.ts';

const yukle = vi.hoisted(() => ({ sonuc: 'basarili' as 'basarili' | 'hata' | 'surer', cagri: 0 }));
vi.mock('../belge-merkezi/disari.ts', async (asil) => {
  const m = await asil<typeof BelgeMerkezi>();
  return {
    ...m,
    dosyaYukle: async () => {
      yukle.cagri += 1;
      if (yukle.sonuc === 'surer') await new Promise(() => undefined);
      if (yukle.sonuc === 'hata') throw new m.DosyaHatasi('ORN dosya reddedildi.');
      return 'ozet-orn-1';
    },
  };
});

// 4094: Yeni mal kabul formu ortak form düzeninde (4088): 5502: özetli form; "Kalem N" başlıkları,
// sertifika dosyası için Türkçe düğme. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); yukle.sonuc = 'basarili'; yukle.cagri = 0; });

function kur() {
  const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
  return sunucuKur(DEPOCU, {
    'GET /stok/konumlar': () => json(200, bos satisfies KonumlarCevabi),
    'GET /stok/mal-kabuller': () => json(200, bos satisfies MalKabullerCevabi),
    'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] } satisfies AcikSiparisSatirlariCevabi),
  });
}
const bolumler = (form: HTMLElement) => [...form.querySelectorAll('section.tc-ozf-kart')].map((b) => b.querySelector('h3')!.textContent);

describe('4094 mal kabul formu ortak düzende', () => {
  it('4601: bölümler İrsaliye ve Kalemler; satın almada Kalemler arama kutusuyla başlar, kalem yoktur; Kabul et eksiği söyler', async () => {
    kur();
    ac('/stok/mal-kabul');
    const tur = await screen.findByLabelText('Tür');
    const form = tur.closest('form')!;
    expect(bolumler(form)).toEqual(['İrsaliye', 'Kalemler']);
    const belge = within(form).getByRole('region', { name: 'İrsaliye' });
    expect(within(belge).getByLabelText('İrsaliye no')).toBeTruthy();
    expect(within(belge).getByLabelText('İrsaliye tarihi')).toBeTruthy();
    const kalemler = within(form).getByRole('region', { name: 'Kalemler' });
    expect(within(kalemler).getByLabelText('Sipariş ya da malzeme ara')).toBeTruthy();
    expect(kalemler.querySelectorAll('legend')).toHaveLength(0);
    expect(within(kalemler).queryByRole('button', { name: 'Kalem ekle' })).toBeNull();
    expect(within(form).getByRole('button', { name: 'Kabul et (1 eksik)' })).toBeTruthy();
    expect(within(form).getByText('Eksik: kalem')).toBeTruthy();
    fireEvent.change(tur, { target: { value: 'diger' } });
    expect(within(kalemler).queryByLabelText('Sipariş ya da malzeme ara')).toBeNull();
    await waitFor(() => expect([...kalemler.querySelectorAll('legend')].map((l) => l.textContent)).toEqual(['Kalem 1']));
  });

  it('siparişsiz türde kalemler "Kalem N" başlıklı; Kalem ekle ikinciyi açar, kaldırma düğmesi kalemi adıyla anar', async () => {
    kur();
    ac('/stok/mal-kabul');
    fireEvent.change(await screen.findByLabelText('Tür'), { target: { value: 'diger' } });
    const kalemler = await screen.findByRole('region', { name: 'Kalemler' });
    await waitFor(() => expect([...kalemler.querySelectorAll('legend')].map((l) => l.textContent)).toEqual(['Kalem 1']));
    fireEvent.click(within(kalemler).getByRole('button', { name: 'Kalem ekle' }));
    expect([...kalemler.querySelectorAll('legend')].map((l) => l.textContent)).toEqual(['Kalem 1', 'Kalem 2']);
    fireEvent.click(within(kalemler).getByRole('button', { name: 'Kalem 1: kaldır' }));
    expect([...kalemler.querySelectorAll('legend')].map((l) => l.textContent)).toEqual(['Kalem 1']);
  });

  it('sertifika dosyası tarayıcı kutusu değil: etiketli Türkçe "Dosya seç" düğmesi, dosya girdisi gizli', async () => {
    kur();
    ac('/stok/mal-kabul');
    fireEvent.change(await screen.findByLabelText('Tür'), { target: { value: 'diger' } });
    const kalemler = await screen.findByRole('region', { name: 'Kalemler' });
    const girdi = await within(kalemler).findByLabelText<HTMLInputElement>('Sertifika dosyası');
    expect(girdi.type).toBe('file');
    expect(girdi.hidden).toBe(true);
    const alan = girdi.closest('.tc-alan') as HTMLElement;
    expect(within(alan).getByText('Sertifika dosyası')).toBeTruthy();
    expect(within(alan).getByRole('button', { name: 'Dosya seç' })).toBeTruthy();
  });
  it('Dosya seç gizli girdiyi açar; seçilen dosya yüklenir, düğme "Değiştir" olur; yükleme hatası alanın altında', async () => {
    kur();
    ac('/stok/mal-kabul');
    fireEvent.change(await screen.findByLabelText('Tür'), { target: { value: 'diger' } });
    const kalemler = await screen.findByRole('region', { name: 'Kalemler' });
    const girdi = await within(kalemler).findByLabelText<HTMLInputElement>('Sertifika dosyası');
    const alan = girdi.closest('.tc-alan') as HTMLElement;
    const tik = vi.spyOn(girdi, 'click').mockImplementation(() => undefined);
    fireEvent.click(within(alan).getByRole('button', { name: 'Dosya seç' }));
    expect(tik).toHaveBeenCalledTimes(1);
    const dosya = new File(['ORN'], 'orn-sertifika.pdf', { type: 'application/pdf' });
    // jsdom'un File'ında arrayBuffer yok.
    Object.defineProperty(dosya, 'arrayBuffer', { value: async () => new ArrayBuffer(3) });
    fireEvent.change(girdi, { target: { files: [dosya] } });
    expect(await within(alan).findByRole('button', { name: 'Değiştir' })).toBeTruthy();
    expect(yukle.cagri).toBe(1);
    expect(within(alan).getByText(/orn-sertifika\.pdf yüklendi/)).toBeTruthy();
    yukle.sonuc = 'hata';
    fireEvent.change(girdi, { target: { files: [dosya] } });
    const hata = await within(alan).findByRole('alert');
    expect(hata.textContent).toBe('ORN dosya reddedildi.');
    await waitFor(() => expect(alan.classList.contains('tc-alan-hatali')).toBe(true));
  });
});

const sip = (id: number, malzemeId = 901): AcikSiparisSatiri => ({
  id, siparisNo: `ORN-SIP-${String(id)}`, talepNo: '', tedarikciAdi: 'ORN Tedarikçi', malzemeId, malzemeTur: 'hammadde', kalemAdi: `ORN kalem ${String(id)}`, miktar: '7', kalanMiktar: '7', birim: 'adet', beklenenTeslim: null, stokBirimi: 'adet', donusum: null,
} as unknown as AcikSiparisSatiri);
const formAc = async (satirlar: AcikSiparisSatiri[]) => {
  const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
  const istekler = sunucuKur(DEPOCU, {
    'GET /stok/konumlar': () => json(200, bos satisfies KonumlarCevabi), 'GET /stok/mal-kabuller': () => json(200, bos satisfies MalKabullerCevabi),
    'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar }),
    'POST /stok/mal-kabul': () => json(200, { belge: { id: 5, no: 'ORN-MK-5' }, hareketIdler: [] }),
  });
  ac('/stok/mal-kabul');
  await screen.findByLabelText('Tür');
  return { yazilan: () => istekler.filter((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul').map((i) => i.govde as { satirlar: { miktar: string }[] }), kabul: () => screen.getByRole<HTMLButtonElement>('button', { name: /^Kabul et/ }) };
};
const ekle = async () => { fireEvent.click((await screen.findAllByRole('button', { name: 'Ekle' }))[0]!); };

describe('5502 mal kabul özetli formda', () => {
  it('eksik miktar hangi kalemdeyse adıyla yazar; gönderim istek yollamaz, imleç o kutuya gider; dolunca bir kez gönderilir, sonra eksik göstermez', async () => {
    const { yazilan, kabul } = await formAc([sip(41), sip(42)]);
    await ekle();
    fireEvent.change(screen.getByLabelText('Sipariş ya da malzeme ara'), { target: { value: 'ORN-SIP-42' } });
    await ekle();
    const miktarlar = () => screen.getAllByLabelText<HTMLInputElement>(/Sayılan miktar/);
    await waitFor(() => { expect(miktarlar()).toHaveLength(2); });
    fireEvent.change(miktarlar()[1]!, { target: { value: '' } });
    expect(screen.getByText('2 kalem')).toBeTruthy();
    expect(screen.getByText('Eksik: 2. kalemin miktarı')).toBeTruthy();
    fireEvent.click(kabul());
    expect(document.activeElement).toBe(miktarlar()[1]);
    expect(screen.getByText('Gönderilmedi: 2. kalemin miktarı')).toBeTruthy();
    // Sıfır eksik değildir; kabul edilip edilmeyeceğini sunucu söyler.
    fireEvent.change(miktarlar()[1]!, { target: { value: '0' } });
    expect(yazilan()).toHaveLength(0);
    expect(kabul().textContent).toBe('Kabul et');
    fireEvent.click(kabul());
    expect(await screen.findByText('ORN-MK-5 kaydedildi.')).toBeTruthy();
    expect(yazilan().map((g) => g.satirlar.map((s) => s.miktar))).toEqual([['7', '0']]);
    await waitFor(() => { expect(screen.getByText('0 kalem')).toBeTruthy(); });
    expect(screen.queryByText(/^Eksik:/)).toBeNull();
    expect(kabul().textContent).toBe('Kabul et');
  });

  it('okuyucunun gönderdiği Enter kabul etmez, sıradaki kutuya geçer; Ctrl+Enter bir kez kabul eder', async () => {
    const { yazilan } = await formAc([sip(41)]);
    await ekle();
    const irsaliye = screen.getByLabelText('İrsaliye no');
    irsaliye.focus();
    fireEvent.keyDown(irsaliye, { key: 'Enter' });
    expect(document.activeElement).toBe(screen.getByLabelText('İrsaliye tarihi'));
    expect(yazilan()).toHaveLength(0);
    fireEvent.keyDown(irsaliye, { key: 'Enter', ctrlKey: true });
    await waitFor(() => { expect(yazilan()).toHaveLength(1); });
  });

  it('malzemesiz kalem istek yollamaz; Diğer türünün boş kalemi sayılmaz, tür değişince eksikler yenilenir', async () => {
    const { yazilan, kabul } = await formAc([]);
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'diger' } });
    const malzeme = await screen.findByLabelText(/^Malzeme/, { selector: 'input' });
    expect(screen.getByText('0 kalem')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '3' } });
    fireEvent.click(kabul());
    expect(screen.getByText('Gönderilmedi: malzeme')).toBeTruthy();
    expect(document.activeElement).toBe(malzeme);
    // Yazılıp listeden seçilmeyen metin malzeme değildir; numarasız istek gitmez.
    fireEvent.change(malzeme, { target: { value: 'orn sac' } });
    expect(screen.getByText('Gönderilmedi: malzeme')).toBeTruthy();
    fireEvent.click(kabul());
    expect(document.activeElement).toBe(malzeme);
    expect(yazilan()).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'iade' } });
    expect(kabul().disabled).toBe(true);
    expect(document.getElementById(kabul().getAttribute('aria-describedby') ?? '')?.textContent).toMatch(/müşteri/i);
  });

  it('kabulü kapatan iki neden birlikte yazar', async () => {
    yukle.sonuc = 'surer';
    const { kabul } = await formAc([]);
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'iade' } });
    const nedenler = () => document.getElementById(kabul().getAttribute('aria-describedby') ?? '')?.textContent;
    const iadeNedeni = nedenler();
    expect(iadeNedeni).toMatch(/müşteri/i);
    const dosya = new File(['ORN'], 'orn-sertifika.pdf', { type: 'application/pdf' });
    Object.defineProperty(dosya, 'arrayBuffer', { value: async () => new ArrayBuffer(3) });
    fireEvent.change(await screen.findByLabelText('Sertifika dosyası'), { target: { files: [dosya] } });
    await waitFor(() => { expect(nedenler()).toBe(`${String(iadeNedeni)} Sertifika yükleniyor.`); });
  });

  it('iki lota bölünen sipariş kalemi tek kalem sayılır', () => {
    const lot = (d: Partial<ReturnType<typeof bosSatir>>) => ({ ...bosSatir(), kart: '901', miktar: '1', ...d });
    expect(kalemSayisi([lot({ siparisSatirId: '41' }), lot({ siparisSatirId: '41' }), lot({ siparisSatirId: '42' }), bosSatir()])).toBe('2 kalem, 3 lot');
    expect(kalemSayisi([lot({}), lot({})])).toBe('2 kalem');
  });
});
