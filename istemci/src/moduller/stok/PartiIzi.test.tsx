import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { PartiIziCevabi, RefakatPartisi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { DEPOCU, json, sunucuKur } from './test-ortak.tsx';
import { PartiIziPenceresi } from './PartiIzi.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const KART: RefakatPartisi = {
  id: 31, qr: 'RP:31', etiket: 'UE-000120-P1', uretimEmriId: 120, emirNo: 'UE-000120', sira: 1,
  malzemeId: 901, malzemeKod: 'HM-001', malzemeAd: 'Deneme sac', birim: 'kg',
  partiId: 12, lotNo: 'LT-000012', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, lotaBaglanmaZamani: null,
  verilen: '10', adet: null, durum: 'acik', surum: 1, kayitZamani: '2026-10-20T08:00:00+03:00', ust: null, birlestigi: null, birlesmeZamani: null,
};
const IZ = {
  parti: { id: 12, malzemeId: 901, malzemeAd: 'Deneme sac', lotNo: 'LT-000012', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, uretimEmriId: null, kayitZamani: '2026-10-20T08:00:00+03:00', eldeki: '0' },
  hareketler: [], emirler: [120, 121], sevkler: [
    { emirId: 120, isId: 9, kalemId: 61, gun: '2026-10-22', adet: '2', durum: 'yolda', firmaId: 4, firmaAdi: 'Deneme Alıcı' },
    { emirId: 120, isId: null, kalemId: 62, gun: '2026-10-23', adet: '3', durum: 'tamamlandi', firmaId: 4, firmaAdi: 'Deneme Alıcı' },
  ],
  kartlar: [
    KART,
    { ...KART, id: 32, qr: 'RP:32', etiket: 'UE-000121-P1', uretimEmriId: 121, emirNo: 'UE-000121', partiId: null, lotNo: null, verilen: '0', birlestigi: { id: 33, etiket: 'UE-000121-P2' } },
  ],
  ciktilar: [{ partiId: 40, lotNo: 'UP-000040', refakatPartisiId: 31, malzemeId: 950, malzemeKod: 'MM-001', malzemeAd: 'Deneme mamul', birim: 'adet', eldeki: '1' }],
  sevkCikislari: [{
    hareketId: 70, zaman: '2026-10-22T10:00:00+03:00', partiId: 40, lotNo: 'UP-000040', malzemeId: 950, malzemeKod: 'MM-001', malzemeAd: 'Deneme mamul', birim: 'adet',
    miktar: '2', emirId: 120, emirNo: 'UE-000120', aciklama: null,
  }],
  yapildigi: null, emirCiktilari: [], emirCiktilariKesildi: false, emirNolari: [{ id: 120, emirNo: 'UE-000120' }, { id: 121, emirNo: null }],
} satisfies PartiIziCevabi;

const PLANCI: typeof DEPOCU = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'sayfa.uretim-emirleri'] };

function goster(partiId = 12, lotNo = 'LT-000012') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici><MemoryRouter><PartiIziPenceresi partiId={partiId} lotNo={lotNo} kapat={() => undefined} /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}

describe('Lot izi (refakat kartı Dal 9)', () => {
  it('lotun kartlarını, kartlarla üretilen partileri eldekiyle ve sevk çıkışlarını tek pencerede gösterir', async () => {
    sunucuKur(PLANCI, { 'GET /stok/partiler/12/iz': () => json(200, IZ) });
    goster();
    const pencere = await screen.findByRole('dialog', { name: 'LT-000012 izi' });
    const kartlar = within(await within(pencere).findByRole('table', { name: 'Refakat kartları' }));
    const kartSatiri = (await kartlar.findByText('UE-000120-P1')).closest('tr')!;
    expect(within(kartSatiri).getByRole('link', { name: 'UE-000120' }).getAttribute('href')).toBe('/uretim-emirleri/120');
    expect(within(kartSatiri).getByText('10 kg')).toBeTruthy();
    expect(within(kartSatiri).getByText('Açık')).toBeTruthy();
    expect(within(kartlar.getByText('UE-000121-P1').closest('tr')!).getByText('UE-000121-P2 kartına birleşti')).toBeTruthy();
    const cikti = within(within(pencere).getByRole('table', { name: 'Üretilen partiler' })).getByRole('link', { name: 'UP-000040' }).closest('tr')!;
    expect(within(cikti).getByRole('link', { name: 'UP-000040' }).getAttribute('href')).toBe('/stok?bolum=yapilanlar&partiId=40');
    expect(within(cikti).getByText('1 adet')).toBeTruthy();
    expect(within(cikti).getByText('UE-000120-P1')).toBeTruthy();
    const sevk = within(within(pencere).getByRole('table', { name: 'Sevk çıkışları' })).getByText('UP-000040').closest('tr')!;
    expect(within(sevk).getByText('2 adet')).toBeTruthy();
    expect(within(sevk).getByText('UE-000120')).toBeTruthy();
  });
  it('firmanın depodan aldığı ürün iş numarası yerine "Firma aldı" yazar ve teslim edilmiştir (4720)', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/partiler/12/iz': () => json(200, IZ) });
    goster();
    const pencere = await screen.findByRole('dialog', { name: 'LT-000012 izi' });
    const sevkler = within(await within(pencere).findByRole('table', { name: 'Sevkler' }));
    expect((await sevkler.findByText('#9')).closest('tr')!.textContent).toContain('Yolda');
    const satir = sevkler.getByText('Firma aldı').closest('tr')!.textContent;
    expect(satir).toContain('Teslim edildi');
    expect(satir).toContain('Deneme Alıcı');
  });
  it('kartsız lotta kart, üretim ve sevk çıkışı uydurmaz; boş olduğunu söyler', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/partiler/12/iz': () => json(200, { ...IZ, emirler: [], kartlar: [], ciktilar: [], sevkCikislari: [] } satisfies PartiIziCevabi) });
    goster();
    const pencere = await screen.findByRole('dialog', { name: 'LT-000012 izi' });
    expect(await within(pencere).findByText('Bu lotla açılmış refakat kartı yok.')).toBeTruthy();
    expect(within(pencere).getByText('Bu lottan üretilmiş parti yok.')).toBeTruthy();
    expect(within(pencere).getByText('Bu lotun kartlarıyla üretilen partilerden sevk çıkışı yok.')).toBeTruthy();
  });
  it('4892: iadenin lotu sevk edildiği lota, o lot da dönen iadelere bağlanır; iade yoksa bölüm çizilmez', async () => {
    const iade = { partiId: 60, lotNo: 'LT-000060', malKabulId: 5, malKabulNo: 'MK-000005', zaman: '2026-11-21T10:00:00+03:00', miktar: '2' };
    sunucuKur(DEPOCU, { 'GET /stok/partiler/12/iz': () => json(200, { ...IZ, iadeninLotu: null, iadeler: [iade] } satisfies PartiIziCevabi) });
    goster();
    const donen = await screen.findByRole('table', { name: 'Dönen iadeler' });
    expect(within(donen).getByRole('link', { name: 'LT-000060' }).getAttribute('href')).toBe('/stok?bolum=yapilanlar&partiId=60');
    expect(within(donen).getByRole('link', { name: 'MK-000005' }).getAttribute('href')).toBe('/stok/mal-kabul/5');
    expect(screen.queryByRole('table', { name: 'Sevk edildiği lot' })).toBeNull();
    cleanup();
    sunucuKur(DEPOCU, { 'GET /stok/partiler/12/iz': () => json(200, { ...IZ, iadeninLotu: { ...iade, partiId: 40, lotNo: 'UP-000040' }, iadeler: [] } satisfies PartiIziCevabi) });
    goster();
    expect(within(await screen.findByRole('table', { name: 'Sevk edildiği lot' })).getByRole('link', { name: 'UP-000040' })).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Dönen iadeler' })).toBeNull();
  });
  it('4927: alınan lotta künye yazar; emirler numarasıyla görünür, emri açamayan kişide bağlantı değildir', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/partiler/12/iz': () => json(200, { ...IZ, parti: { ...IZ.parti, dokumNo: 'DK-9', tedarikciPartiNo: 'TP-9', sertifikaNo: 'S-9' } } satisfies PartiIziCevabi) });
    goster();
    const pencere = await screen.findByRole('dialog', { name: 'LT-000012 izi' });
    expect((await within(pencere).findByText('DK-9')).closest('div')?.textContent).toBe('Döküm noDK-9');
    expect(within(pencere).getByText('TP-9')).toBeTruthy();
    expect(within(pencere).queryByText('Yapıldığı malzeme')).toBeNull();
    // Numarası olmayan eski emir kimliğiyle kalır.
    expect(within(pencere).getAllByText(/^UE-000120$/).length).toBeGreaterThan(1);
    expect(within(pencere).getByText(/#121$/)).toBeTruthy();
    expect(within(pencere).queryByRole('link', { name: /^UE-|^#/ })).toBeNull();
  });
  it('4927: üretilen partide yapıldığı malzeme önce gelir; lota basınca o lotun izine geçer ve geri döner', async () => {
    const satir = {
      partiId: 12, lotNo: 'LT-000012', malzemeId: 901, malzemeKod: 'HM-001', malzemeAd: 'Deneme sac', birim: 'kg', tedarikciPartiNo: 'TP-9', dokumNo: 'DK-9', sertifikaNo: 'S-9',
      miktar: null, emirId: 120, emirNo: 'UE-000120', kaynak: 'emir' as const, kart: true,
    };
    const urun: PartiIziCevabi = {
      ...IZ, parti: { ...IZ.parti, id: 40, lotNo: 'UP-000040', uretimEmriId: 120 },
      yapildigi: [satir, { ...satir, partiId: 13, lotNo: 'LT-000013', miktar: '4', kaynak: 'ust', emirNo: 'UE-000119', emirId: 119, kart: false },
        { ...satir, partiId: null, lotNo: null, dokumNo: null, tedarikciPartiNo: null, sertifikaNo: null, miktar: '1', kart: false }],
    };
    sunucuKur(DEPOCU, { 'GET /stok/partiler/40/iz': () => json(200, urun), 'GET /stok/partiler/12/iz': () => json(200, IZ) });
    goster(40, 'UP-000040');
    const tablo = within(await screen.findByRole('table', { name: 'Yapıldığı malzeme' }));
    const kart = tablo.getByRole('button', { name: 'LT-000012' }).closest('tr')!.textContent;
    for (const x of ['DK-9', 'TP-9', 'S-9', 'Henüz düşülmedi', 'Bu partinin kartı']) expect(kart).toContain(x);
    const ust = tablo.getByRole('button', { name: 'LT-000013' }).closest('tr')!.textContent;
    expect(ust).toContain('4 kg');
    expect(ust).toContain('Üst emir UE-000119');
    expect(tablo.getByText('Lotsuz').closest('tr')!.textContent).toContain('1 kg');
    fireEvent.click(tablo.getByRole('button', { name: 'LT-000012' }));
    const lot = await screen.findByRole('dialog', { name: 'LT-000012 izi' });
    fireEvent.click(within(lot).getByRole('button', { name: 'UP-000040 izine dön' }));
    expect(await screen.findByRole('dialog', { name: 'UP-000040 izi' })).toBeTruthy();
  });
  it('4927: emre düşülmüş malzeme yoksa uydurmaz; kartı bilinmeyen çıktı emriyle ve notuyla gelir', async () => {
    const cikti = { partiId: 50, lotNo: 'UP-000050', malzemeId: 950, malzemeKod: 'MM-001', malzemeAd: 'Deneme mamul', birim: 'adet', eldeki: '3', emirId: 121, emirNo: 'UE-000121' };
    sunucuKur(DEPOCU, { 'GET /stok/partiler/12/iz': () => json(200, { ...IZ, yapildigi: [], emirCiktilari: [cikti], emirCiktilariKesildi: true } satisfies PartiIziCevabi) });
    goster();
    expect(await screen.findByText('Bu emre düşülmüş malzeme yok.')).toBeTruthy();
    const tablo = within(screen.getByRole('table', { name: 'Üretilen partiler' }));
    expect(tablo.getByRole('link', { name: 'UP-000050' }).closest('tr')!.textContent).toContain('UE-000121');
    expect(tablo.getByRole('link', { name: 'UP-000040' }).closest('tr')!.textContent).toContain('UE-000120');
    expect(screen.getByText(/lotun düşüldüğü emirden çıkmıştır.*En yeni 1 parti gösteriliyor/)).toBeTruthy();
  });
});
