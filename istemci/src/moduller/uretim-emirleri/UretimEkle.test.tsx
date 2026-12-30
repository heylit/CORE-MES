import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { AcikSiparisSatirlariCevabi, FasonIsleriCevabi, FasonMalzemeKalemi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { UretimEkle } from './UretimEkle.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const FASONCU = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.fason' as const, 'uretim-emirleri.duzenle' as const, 'stok.giris' as const, 'stok.fason-donus' as const] };
const SECENEKLER: ElleHareketSecenekleri = {
  emirler: [{ id: 3, no: 'ORN-UE-3', parca: 'ORN flanş', adet: 9, siparis: null, adimlar: [{
    id: 31, opNo: 10, ad: 'ORN kesim', makineId: null, makineler: [], operatorIdleri: [], giren: 9, girilen: 0, tur: 'fason', fason: { gonderilebilir: 9, gonderilen: 0, donen: 0 },
    fasonFirma: { id: 5, ad: 'ORN Fason', siparis: null },
  }] }],
  operatorler: [], hurdaNedenleri: [],
};
const FAZLA = { satir: 0, isEmriId: 31, emirNo: 'ORN-UE-3', opNo: 10, firmaAd: 'ORN Fason', firmada: 6, girilen: 7, islenecek: 6, fazla: 1, tasinmamis: 0 };
const KALEM: FasonMalzemeKalemi = {
  satir: 0, isEmriId: 31, emirNo: 'ORN-UE-3', opNo: 10, adet: 6, malzemeler: [{
    malzemeId: 1, kod: 'ORN-HM-1', ad: null, birim: 'kg', gereken: '30.0000', eksik: '0.0000', satirlar: [{ konumId: 3, konum: 'ORN-A1', partiId: null, parti: null, kaliteDurumu: 'serbest', miktar: '30.0000' }],
  }],
};

describe('Üretim ekle, fason dönüşü', () => {
  it('5464, 4827: malzeme sorusu gidişin yazıldığını söyler; cevap önceki onayı taşıyan aynı dönüşle gider, gidiş ikinci kez yazılmaz', async () => {
    const soru = (ayrinti: unknown) => json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Deneme sorusu.', ayrinti });
    const istekler = sunucuKur(FASONCU, {
      'GET /adimli-emirler/elle-hareket/secenekler': () => json(200, SECENEKLER),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] } satisfies AcikSiparisSatirlariCevabi),
      'GET /stok/fason-isleri': () => json(200, { isler: [{
        isEmriId: 31, emirNo: 'ORN-UE-3', opNo: 10, adim: 'ORN kesim', gonderilen: 7, donen: 0, hurda: 0, donenKart: { malzemeId: 933, kod: 'ORN-YM-933', ad: 'ORN flanş', birim: 'adet' }, statulu: false, donusYolu: 'gkk',
      }] } satisfies FasonIsleriCevabi),
      'POST /adimli-emirler/3/is-emirleri/31/fason-gidis': () => json(200, { hareketId: 1, tasinamayan: 0 }),
      'POST /stok/mal-kabul': (g) => {
        const { fasonIsi } = (g as MalKabulGovdesi).satirlar[0]!;
        if (fasonIsi?.fazlaBildirimi === undefined) return soru({ fasonFazlasi: [FAZLA] });
        return fasonIsi.malzemeler === undefined ? soru({ fasonMalzemesi: [KALEM] }) : json(200, { belge: { id: 1, no: 'MK-1' }, hareketIdler: [1], uyarilar: ['ORN uyarı.'] });
      },
    });
    const kapat = vi.fn();
    ac([{ yol: '/', ekran: () => <UretimEkle on={{ emir: '3', adim: '31' }} kapat={kapat} /> }], '/');
    fireEvent.change(await screen.findByLabelText(/Fasona giden/), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText(/Dönen sağlam/), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Gidiş yazıldı. Dönüş henüz kaydedilmedi.')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: '6 işle, 1 fazlayı bildir' }));
    const p = within(await screen.findByRole('dialog', { name: 'Malzeme stoktan düşülsün mü?' }));
    expect(p.getByText('Gidiş yazıldı. Dönüş henüz kaydedilmedi.')).toBeTruthy();
    fireEvent.click(p.getByRole('radio', { name: 'Şimdi stoktan düşülsün' }));
    fireEvent.click(p.getByRole('button', { name: 'Dönüşü kaydet' }));
    await waitFor(() => { expect(kapat).toHaveBeenCalledTimes(1); });
    expect(screen.getByText('ORN-UE-3: ORN uyarı.')).toBeTruthy();
    expect(istekler.filter((i) => i.yol.endsWith('/fason-gidis'))).toHaveLength(1);
    expect((istekler.filter((i) => i.yol === '/stok/mal-kabul').at(-1)!.govde as MalKabulGovdesi).satirlar[0]!.fasonIsi).toEqual({
      isEmriId: 31, fazlaBildirimi: 1, malzemeler: [{ malzemeId: 1, karar: 'dussun', satirlar: [{ konumId: 3, partiId: null, kaliteDurumu: 'serbest', miktar: '30.0000' }] }],
    });
  });
});

const adim = (id: number, ek: Partial<ElleHareketSecenekleri['emirler'][number]['adimlar'][number]> = {}): ElleHareketSecenekleri['emirler'][number]['adimlar'][number] => (
  { id, opNo: id, ad: `ORN adım ${String(id)}`, makineId: null, makineler: [], operatorIdleri: [2], giren: 9, girilen: 4, tur: 'uretim', fason: null, fasonFirma: null, ...ek });
const FASON_ADIMI = SECENEKLER.emirler[0]!.adimlar[0]!;
const kurForm = (secenekler: () => Response | Promise<Response>, islemler: readonly string[] = FASONCU.islemler, on = { emir: '3', adim: '20' }, uclar: Parameters<typeof sunucuKur>[1] = {}, kapat: () => void = () => undefined) => {
  const istekler = sunucuKur({ ...FASONCU, islemler: islemler as typeof FASONCU.islemler }, {
    'GET /adimli-emirler/elle-hareket/secenekler': secenekler,
    'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] } satisfies AcikSiparisSatirlariCevabi),
    'POST /adimli-emirler/3/elle-hareket': () => json(200, { hareketId: 1, uyari: null }), ...uclar,
  });
  ac([{ yol: '/', ekran: () => <UretimEkle on={on} kapat={kapat} /> }], '/');
  return () => istekler.filter((i) => i.yontem === 'POST');
};
const cevapla = (...adimlar: ReturnType<typeof adim>[]) => () => json(200, { ...SECENEKLER, emirler: [{ ...SECENEKLER.emirler[0]!, adimlar }], operatorler: [{ id: 2, ad: 'ORN Operatör' }], hurdaNedenleri: [{ id: 5, ad: 'ORN Ölçü' }] });
const kaydetDugmesi = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Kaydet( \(\d+ eksik\))?$/ });
const ozet = () => within(screen.getByRole('complementary', { name: 'Özet' }));

describe('Üretim ekle özetli formda (5502)', () => {
  it('yalnız dönüş yetkisi olanda adetsiz Kaydet istek yollamaz, imleç açık olan "Dönen sağlam"a gider', async () => {
    const gidenler = kurForm(cevapla(FASON_ADIMI), FASONCU.islemler.filter((i) => i !== 'uretim-emirleri.fason'), { emir: '3', adim: '31' });
    const saglam = await screen.findByLabelText('Dönen sağlam');
    fireEvent.click(kaydetDugmesi());
    await waitFor(() => { expect(document.activeElement).toBe(saglam); });
    expect(gidenler()).toHaveLength(0);
  });
  it('ne gidiş ne dönüş yetkisi varsa kaydetme kapalıdır ve nedeni yazar', async () => {
    kurForm(cevapla(FASON_ADIMI), OKUYUCU.islemler, { emir: '3', adim: '31' });
    await screen.findByLabelText('Dönen sağlam');
    expect(kaydetDugmesi().disabled).toBe(true);
    expect(ozet().getByText('Fason hareketi yazma yetkiniz yok.')).toBeTruthy();
  });
  it('seçenekler gelmeden Kaydet istek yollamaz; özet okunduğunu, gelmezse okunamadığını yazar', async () => {
    let coz: (r: Response) => void = () => undefined;
    const gidenler = kurForm(() => new Promise<Response>((x) => { coz = x; }));
    await waitFor(() => { expect(ozet().getAllByText('okunuyor').length).toBeGreaterThan(0); });
    fireEvent.click(kaydetDugmesi());
    expect(await screen.findByText('Emir listesi okunuyor')).toBeTruthy();
    coz(cevapla(adim(20))());
    await waitFor(() => { expect(ozet().getByText('ORN-UE-3')).toBeTruthy(); });
    expect(screen.queryByText('Emir listesi okunuyor')).toBeNull();
    expect(gidenler()).toHaveLength(0);
  });
  it('aynı anda gelen iki Ctrl+Enter ve düğme basışı tek kayıt yazar', async () => {
    const gidenler = kurForm(cevapla(adim(20)), FASONCU.islemler, { emir: '3', adim: '20', ureten: '2', saglam: '4' } as { emir: string; adim: string });
    await waitFor(() => { expect(ozet().getByText('ORN-UE-3')).toBeTruthy(); });
    const form = document.querySelector('form')!;
    const yeni = screen.getByRole('button', { name: 'Kaydet ve yeni' });
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      yeni.click();
    });
    await waitFor(() => { expect(gidenler().length).toBeGreaterThan(0); });
    await screen.findByText('Üretim girişi yazıldı.');
    expect(gidenler()).toHaveLength(1);
  });
  it('üretimden fason operasyona geçince başlık, kutular ve özet birlikte değişir; geri dönünce yazılan durur', async () => {
    kurForm(cevapla(adim(20), FASON_ADIMI));
    fireEvent.change(await screen.findByLabelText('Sağlam'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Hurda'), { target: { value: '1' } });
    expect(kaydetDugmesi().textContent).toBe('Kaydet (2 eksik)');
    fireEvent.change(screen.getByLabelText(/^Operasyon/), { target: { value: '31' } });
    expect(screen.getByRole('dialog', { name: 'Fason hareketi ekle' })).toBeTruthy();
    expect([screen.queryByLabelText(/^Üreten/), screen.queryByLabelText(/^Hurda nedeni/)]).toEqual([null, null]);
    expect([kaydetDugmesi().textContent, ozet().getByText('4 dönen, 1 hasarlı')]).toEqual(['Kaydet', expect.anything()]);
    fireEvent.change(screen.getByLabelText(/^Operasyon/), { target: { value: '20' } });
    expect(ozet().getByText('4 sağlam, 1 hurda')).toBeTruthy();
  });
  it('seçili emir listeden düşmüşse alanında yazar ve kayıt gitmez', async () => {
    const gidenler = kurForm(cevapla(adim(20)), FASONCU.islemler, { emir: '99', adim: '20', ureten: '2', saglam: '4' } as { emir: string; adim: string });
    await waitFor(() => { expect(ozet().getAllByText('yeniden seçin').length).toBeGreaterThan(0); });
    fireEvent.click(kaydetDugmesi());
    expect(await screen.findByText('Listede yok; listeden seçin')).toBeTruthy();
    expect(gidenler()).toHaveLength(0);
  });
  it('cevap gelmezse yeniden basış aynı istek kimliğini taşır; alan değişince kimlik yenilenir', async () => {
    kurForm(cevapla(adim(20)), FASONCU.islemler, { emir: '3', adim: '20', ureten: '2', saglam: '4' } as { emir: string; adim: string }, { 'POST /adimli-emirler/3/elle-hareket': () => json(504, { kod: 'HATA', mesaj: 'ORN cevap yok.' }) });
    const kimlikler = () => vi.mocked(fetch).mock.calls.filter(([, i]) => i?.method === 'POST').map(([, i]) => new Headers(i?.headers).get('istek-kimligi'));
    await waitFor(() => { expect(ozet().getByText('ORN-UE-3')).toBeTruthy(); });
    const bas = async () => {
      const once = kimlikler().length;
      fireEvent.click(kaydetDugmesi());
      await waitFor(() => { expect(kimlikler().length).toBeGreaterThan(once); expect(kaydetDugmesi().getAttribute('aria-busy')).not.toBe('true'); }, { timeout: 15_000 });
    };
    await bas();
    await bas();
    expect(kimlikler()[0]).toBeTruthy();
    expect(new Set(kimlikler()).size).toBe(1);
    fireEvent.change(screen.getByLabelText('Sağlam'), { target: { value: '5' } });
    await bas();
    expect(new Set(kimlikler()).size).toBe(2);
  }, 60_000);
  it('gidişi yazılıp dönüşü reddedilen form kapanınca liste yeniden okunur; özet gidişin yazıldığını söyler', async () => {
    let okuma = 0;
    const kapat = vi.fn();
    const gidenler = kurForm(() => { okuma += 1; return cevapla(FASON_ADIMI)(); }, FASONCU.islemler, { emir: '3', adim: '31' }, {
      'POST /adimli-emirler/3/is-emirleri/31/fason-gidis': () => json(200, { hareketId: 1, tasinamayan: 0 }), 'GET /stok/fason-isleri': () => json(200, { isler: [] } satisfies FasonIsleriCevabi),
    }, kapat);
    fireEvent.change(await screen.findByLabelText(/Fasona giden/), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText(/Dönen sağlam/), { target: { value: '7' } });
    fireEvent.click(kaydetDugmesi());
    expect(await screen.findByText(/^Gidiş yazıldı, dönüş yazılmadı:/)).toBeTruthy();
    expect(ozet().getByText('Gidiş yazıldı; yalnız dönüş gidecek.')).toBeTruthy();
    expect(gidenler()).toHaveLength(1);
    const once = okuma;
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydetmeden çık' }));
    expect(kapat).toHaveBeenCalledTimes(1);
    await waitFor(() => { expect(okuma).toBeGreaterThan(once); });
  });
  it.each(['firma', 'hizmet'])('yalnız fason %s seçilmişken form sormadan kapanmaz', async (secilen) => {
    const kapat = vi.fn();
    const hizmet = (id: number) => ({ id, isEmriId: 31, siparisNo: `ORN-SIP-${String(id)}`, tedarikciAdi: 'ORN Fason', kalanMiktar: '9', birim: 'adet' });
    kurForm(cevapla({ ...FASON_ADIMI, fasonFirma: { id: null, ad: null, siparis: null } }), FASONCU.islemler, { emir: '3', adim: '31' }, {
      'GET /adimli-emirler/fason-firmalari': () => json(200, { firmalar: [{ id: 5, kod: null, ad: 'ORN Fason', fason: true }] }),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [hizmet(51), hizmet(52)] }),
    }, kapat);
    const hizmetKutusu = await screen.findByLabelText(/^Dönüşün hizmet sipariş satırı/);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(kapat).toHaveBeenCalledTimes(1);
    if (secilen === 'hizmet') fireEvent.change(hizmetKutusu, { target: { value: '52' } });
    else {
      fireEvent.click(screen.getAllByRole('button', { name: /^Firma/ }).find((x) => x.closest('[data-git=firma]') !== null && x.closest('aside') === null)!);
      fireEvent.click(await screen.findByRole('option', { name: 'ORN Fason' }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(await screen.findByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' })).toBeTruthy();
    expect(kapat).toHaveBeenCalledTimes(1);
  });
});
