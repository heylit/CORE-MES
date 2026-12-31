import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ArtanHedefleriCevabi, ArtanParcalarCevabi } from '#paylasilan/sozlesme/stok.ts';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 4985: bitmiş işten artan parça başka işe onayla geçer. Veriler uydurmadır.
const PLANCI = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'stok.artan-ver' as const] };
const STATULER = { statuler: [{ id: 7, malzemeNo: 'YM-900', ad: 'OP 10 Tornalama', kaynakAdim: '12-o10', urunKodu: 'MM-950', revizyon: 'B', renk: 'x', tur: 'YM', zaman: '2026-10-05T08:00:00+03:00' }] };
const ARTAN: ArtanParcalarCevabi['satirlar'][number] = {
  malzemeId: 901, malzemeKod: 'HM-001', malzemeAd: 'Deneme sac', statuId: 7, konumId: 40, konumKod: 'IST-04', partiId: 3, lotNo: 'ORN-L3', kaliteDurumu: 'serbest', eskiEmirId: 11, eskiEmirNo: 'ORN-11', miktar: '3.000', butun: false, engel: null,
};
const DEVIR: ArtanParcalarCevabi['devirler'][number] = {
  id: 5, malzemeId: 901, malzemeKod: 'HM-001', malzemeAd: 'Deneme sac', statuId: 7, konumKod: 'IST-04', lotNo: 'ORN-L3', miktar: '2.000', eskiEmirNo: 'ORN-11', yeniEmirNo: 'ORN-12', kisiAd: 'Deneme Plancı', zaman: '2026-12-24T09:00:00Z',
};
const ISLER: ArtanHedefleriCevabi = { isler: [{ uretimEmriId: 13, emirNo: 'ORN-13', adet: 5, engel: 'Çizim revizyonu farklı.' }, { uretimEmriId: 12, emirNo: 'ORN-12', adet: 4, engel: null }] };
const kur = (g: Partial<ArtanParcalarCevabi>, kisi = PLANCI, eksiKalan = false) => {
  const istekler = sunucuKur(kisi, {
    'GET /stok/sahipsiz-statulu': () => json(200, { satirlar: [] }), 'GET /stok/statuler': () => json(200, STATULER),
    'GET /stok/artan-parcalar': () => json(200, { satirlar: [], devirler: [], ...g }), 'GET /stok/artan-parcalar/hedefler': () => json(200, ISLER),
    'POST /stok/artan-parcalar/ver': () => json(200, { devirId: 5, eksiKalan }), 'POST /stok/artan-devirleri/5/geri-al': () => json(200, { devirId: 5, eksiKalan: false }),
  });
  ac('/stok/malzemeler?gorunum=sahipsiz');
  return istekler;
};
const yazmalar = (l: ReturnType<typeof kur>) => l.filter((x) => x.yontem === 'POST').map((x) => [x.yol, x.govde]);
const pencereAc = async (): Promise<HTMLElement> => {
  fireEvent.click(await screen.findByRole('button', { name: 'Başka işe ver' }));
  const p = await screen.findByRole('dialog', { name: 'Artan parçayı başka işe ver' });
  await within(p).findAllByRole('radio');
  return p;
};

describe('Bitmiş işten artan parça (4985)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('artanı işiyle, yeriyle ve lotuyla gösterir; seçilen işe yazılan adedi verir', async () => {
    const istekler = kur({ satirlar: [ARTAN] });
    const satir = (await screen.findByText('ORN-11')).closest('tr')!;
    for (const x of ['Deneme sac', 'IST-04 · ORN-L3', '3']) expect(satir.textContent).toContain(x);
    const p = await pencereAc();
    const ver = within(p).getByRole<HTMLButtonElement>('button', { name: 'Onayla ve ver' });
    expect(ver.disabled).toBe(true);
    const [uygun, kapali] = within(p).getAllByRole<HTMLInputElement>('radio') as [HTMLInputElement, HTMLInputElement];
    expect([uygun.closest('label')!.textContent, uygun.disabled]).toEqual(['ORN-12 iş 4 adet', false]);
    expect([kapali.closest('label')!.textContent, kapali.disabled]).toEqual(['ORN-13 iş 5 adetÇizim revizyonu farklı.', true]);
    fireEvent.click(uygun);
    const adet = within(p).getByLabelText<HTMLInputElement>(/Verilecek adet/);
    expect(adet.value).toBe('3');
    for (const gecersiz of ['4', '0', '', '1,2345']) {
      fireEvent.change(adet, { target: { value: gecersiz } });
      expect(ver.disabled, gecersiz).toBe(true);
    }
    fireEvent.change(adet, { target: { value: '2' } });
    fireEvent.click(ver);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(yazmalar(istekler)).toEqual([['/stok/artan-parcalar/ver', { malzemeId: 901, konumId: 40, partiId: 3, statuId: 7, kaliteDurumu: 'serbest', eskiEmirId: 11, uretimEmriId: 12, miktar: '2' }]]);
  });

  it('hedef listesi satırın hâliyle ve lotuyla sorulur; lotsuz satırda lot gitmez (5546)', async () => {
    for (const [partiId, sorgu] of [[3, 'eskiEmirId=11&statuId=7&partiId=3'], [null, 'eskiEmirId=11&statuId=7']] as const) {
      const istekler = kur({ satirlar: [{ ...ARTAN, partiId }] });
      await pencereAc();
      expect(istekler.map((x) => x.yol).filter((y) => y.includes('/hedefler'))).toEqual([`/stok/artan-parcalar/hedefler?${sorgu}`]);
      cleanup();
    }
  });

  it('eksi açık kalırsa pencere ne zaman kapanacağını yazar', async () => {
    kur({ satirlar: [ARTAN] }, PLANCI, true);
    const p = await pencereAc();
    fireEvent.click(within(p).getAllByRole('radio')[0]!);
    fireEvent.click(within(p).getByRole('button', { name: 'Onayla ve ver' }));
    expect(await within(p).findByText(/ORN-12 için ayrıldı\. .*istasyonunda teslim alınınca kapanır/)).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Onayla ve ver' })).toBeNull();
  });

  it('numaralı lot bütünüyle verilir; şartlı parçada şart yazar', async () => {
    const istekler = kur({ satirlar: [{ ...ARTAN, butun: true, kaliteDurumu: 'sartli' }] });
    const p = await pencereAc();
    expect(within(p).queryByLabelText(/Verilecek adet/)).toBeNull();
    expect(within(p).getByText(/bölünmeden, bütünüyle verilir/)).toBeTruthy();
    expect(within(p).getByText(/şartlı kabul edildi/)).toBeTruthy();
    fireEvent.click(within(p).getAllByRole('radio')[0]!);
    fireEvent.click(within(p).getByRole('button', { name: 'Onayla ve ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toMatchObject([['/stok/artan-parcalar/ver', { miktar: '3', kaliteDurumu: 'sartli' }]]));
  });

  it('verilemeyen satırda düğme yerine nedeni yazar', async () => {
    kur({ satirlar: [{ ...ARTAN, engel: 'Parça yolda.' }] });
    expect(await screen.findByText('Parça yolda.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Başka işe ver' })).toBeNull();
  });

  it('K19: yetkisi olmayan parçayı görür, veremez ve geri alamaz', async () => {
    kur({ satirlar: [ARTAN], devirler: [DEVIR] }, OKUYUCU);
    expect(await screen.findByText('Planlama onayı gerekir')).toBeTruthy();
    expect(screen.getByText('ORN-12')).toBeTruthy();
    for (const ad of ['Başka işe ver', 'Geri al']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
  });

  it('verilen parça sorularak geri alınır', async () => {
    const istekler = kur({ devirler: [DEVIR] });
    fireEvent.click(await screen.findByRole('button', { name: 'Geri al' }));
    const p = await screen.findByRole('dialog', { name: 'Verilen parça geri alınsın mı?' });
    expect(p.textContent).toContain('2 adet Deneme sac ORN-12 üzerinden alınır, yeniden ORN-11 artanı olur.');
    expect(yazmalar(istekler)).toEqual([]);
    fireEvent.click(within(p).getByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(yazmalar(istekler)).toEqual([['/stok/artan-devirleri/5/geri-al', {}]]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('artan ve verilen yoksa kart çıkmaz', async () => {
    kur({});
    expect(await screen.findByText('Sahipsiz statülü stok yok')).toBeTruthy();
    await waitFor(() => expect(screen.queryAllByText(/^(Bitmiş işten artan|Başka işe verilen) parça$/)).toEqual([]));
  });
});
