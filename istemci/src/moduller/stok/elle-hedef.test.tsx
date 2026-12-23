import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { BakiyeSatiri, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { KonumSecici } from './KonumSecici.tsx';
import { TasimaFormu } from './MalzemeAyrinti.tsx';
import { DEPOCU, ac, acEkran, json, sunucuKur } from './test-ortak.tsx';

// 4731 D3: elle hedef seçilen yer listeleri fason konumunu önermez. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const BAKIYE: BakiyeSatiri = { id: 13, malzemeId: 901, malzemeAd: 'ORN parça', konumId: 9, konumKod: 'ORN-A-01', partiId: 4, partiEtiketi: null, miktar: '2.000', ilkGiris: '2026-12-05T08:00:00+03:00', ambalaj: null, statuId: null };
const aramalar = (istekler: { yol: string }[]) => istekler.filter((i) => i.yol.startsWith('/stok/ara?')).map((i) => i.yol);
const ARA = { 'GET /stok/ara': () => json(200, { sonuclar: [{ tur: 'konum', konumId: 21, kod: 'ORN-B-01', ad: null, satirSayisi: 0 }] }) };

describe('elle hedef seçimi', () => {
  it('Taşı formu fason konumunu listelemez', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/konumlar': () => json(200, { satirlar: [{ id: 21, kod: 'ORN-B-01', ad: null, tur: 'raf_gozu' }, { id: 22, kod: 'ORN-FSN-1', ad: 'ORN Kaplama', tur: 'fason' }], toplam: 2, sayfa: 1, sayfaBoyu: 200 }) });
    acEkran(<TasimaFormu b={BAKIYE} kapat={() => {}} />);
    const hedef = await screen.findByRole('combobox', { name: /Hedef konum/ });
    await waitFor(() => expect(within(hedef).getAllByRole('option').map((s) => s.textContent)).toEqual(['Seçin', 'ORN-B-01']));
  });

  it('sepette ortak ve satır hedefi araması fason konumsuz istenir', async () => {
    const satir = { id: 7, malzemeId: 901, malzemeAd: 'ORN parça', malzemeKod: 'ORN-1', kaynakKonumId: null, kaynakKonumKod: null, partiId: null, partiEtiketi: null, miktar: '5', mevcut: '9', eklenme: '2026-12-07T10:00:00+03:00' };
    const istekler = sunucuKur(DEPOCU, { ...ARA, 'GET /stok/sepet': () => json(200, { satirlar: [satir] }), 'GET /stok/fisler': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 8 }) });
    ac('/stok/sepet');
    for (const [alan, yazi] of [[/Hepsi nereye/, 'OR'], [/Nereye ORN parça/, 'ORN']] as const) fireEvent.change(await screen.findByRole('combobox', { name: alan }), { target: { value: yazi } });
    await waitFor(() => expect(aramalar(istekler).sort()).toEqual(['/stok/ara?q=OR&elleHedef=1', '/stok/ara?q=ORN&elleHedef=1']));
  });

  it('hazırlık listesinin konum hedefi fason konumsuz aranır; hedef olmayan seçicide arama eskisi gibidir', async () => {
    const kutu: Partial<TeslimKutusuCevabi> = { hedefIstasyonlar: [] };
    const istekler = sunucuKur({ ...DEPOCU, islemler: [...DEPOCU.islemler, 'stok.istek'] }, { ...ARA, 'GET /stok/teslim-kutusu': () => json(200, kutu), 'GET /stok/toplamalar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }) });
    ac('/stok?pencere=istekler');
    fireEvent.click(await screen.findByRole('button', { name: 'İsteksiz liste' }));
    const pencere = await screen.findByRole('dialog', { name: 'İsteksiz liste' });
    fireEvent.click(within(pencere).getByRole('button', { name: /Konuma/ }));
    fireEvent.change(within(pencere).getByRole('combobox', { name: /Konum/ }), { target: { value: 'ORN' } });
    await waitFor(() => expect(aramalar(istekler)).toEqual(['/stok/ara?q=ORN&elleHedef=1']));
    cleanup();
    acEkran(<KonumSecici etiket="Nereden" deger={null} degistir={() => {}} />);
    fireEvent.change(screen.getByRole('combobox', { name: /Nereden/ }), { target: { value: 'ORN' } });
    await waitFor(() => expect(aramalar(istekler)[1]).toBe('/stok/ara?q=ORN'));
  });
});
