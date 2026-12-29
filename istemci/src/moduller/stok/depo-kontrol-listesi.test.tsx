import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { DepoSevkSatiri } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, ac, json, ornekGonderim, sunucuKur } from './test-ortak.tsx';

// 4935 (SVK-6 a): firmanın kapıdan aldığı malın kontrol listesi. Maddeler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const M = [{ id: 1, metin: 'Etiket yapıştırıldı' }, { id: 2, metin: 'Belge kondu' }];
const degistiReddi = () => json(409, { kod: 'CAKISMA', mesaj: 'Kontrol listesinin maddeleri değişti.', ayrinti: { neden: 'kontrol-listesi-degisti' } });

describe('Depo sevk: firma kapıdan alır', () => {
  const satir: DepoSevkSatiri = {
    kalemId: 31, is: 'cikis', kaynak: 'elle', uretimEmriId: null, emirNo: null, isEmriId: null, opNo: null, malzemeId: 921, malzemeAd: 'Deneme flanş', adet: '4.0000', kabulAdet: null,
    firmaId: 9, firmaAd: 'Örnek Firma B', tasima: 'firma', tetiklendi: '2026-10-28T09:00:00+03:00', erken: false, siparisSatirId: null,
  };
  const depo = (cevaplar: Parameters<typeof sunucuKur>[1], kaynak: DepoSevkSatiri['kaynak'] = 'elle') => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/depo-sevk': () => json(200, { satirlar: [{ ...satir, kaynak }] }), 'POST /stok/depo-sevk/31/cikis': () => json(200, { kalemId: 31, hareketIdler: [] }), ...cevaplar,
    });
    ac('/stok/depo-sevk');
    return () => istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde);
  };
  const cikisaBas = async (ad = 'Çıkışı yap') => fireEvent.click(await screen.findByRole('button', { name: ad }));

  it('liste çıkıştan önce sorulur ve çıkışla gider; vazgeçilirse çıkış yapılmaz', async () => {
    const cikislar = depo({ 'GET /sevkiyat/kontrol-maddeleri': () => json(200, { maddeler: M, firmaAd: 'Örnek Firma B' }) });
    await cikisaBas();
    expect(await screen.findByRole('dialog', { name: 'Kontrol listesi · Örnek Firma B' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: M[0]!.metin })).toBeNull());
    expect(cikislar()).toEqual([]);
    await cikisaBas();
    for (const m of M) fireEvent.click(await screen.findByRole('checkbox', { name: m.metin }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet, çıkışı yaz' }));
    await waitFor(() => expect(cikislar()).toEqual([{ kontrol: { isaretler: M.map((m) => ({ maddeId: m.id, isaretli: true })), not: null } }]));
  });

  it('maddeler değiştiyse yeni liste işaretler korunarak yeniden sorulur; miktar penceresi kapanmaz', async () => {
    let n = 0;
    const cikislar = depo({
      'GET /stok/depo-gonderim': () => json(200, ornekGonderim({ tasima: 'firma', maddeler: n === 0 ? M : [...M, { id: 3, metin: 'Araç temiz' }] })),
      'POST /stok/depo-gonderim': () => { n += 1; return n === 1 ? degistiReddi() : json(200, { kalemId: 31, hareketIdler: [] }); },
    }, 'fason');
    await cikisaBas('Gönder');
    fireEvent.change(await screen.findByRole('textbox', { name: /Gidecek adet/ }), { target: { value: '3' } });
    await screen.findByRole('radio', { name: 'Firma alır' });
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Fasona gönder' })).getByRole('button', { name: 'Gönder' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Belge kondu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Eksik listeyle çıkışı yaz' }));
    const yeni = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Araç temiz' });
    expect([yeni.checked, screen.getByRole<HTMLInputElement>('checkbox', { name: 'Belge kondu' }).checked]).toEqual([false, true]);
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: /Gidecek adet/, hidden: true }).value).toBe('3');
    fireEvent.click(screen.getByRole('button', { name: 'Eksik listeyle çıkışı yaz' }));
    await waitFor(() => expect(cikislar()).toHaveLength(2));
    expect(cikislar()[1]).toMatchObject({ adet: 3, kontrol: { isaretler: [{ maddeId: 1, isaretli: false }, { maddeId: 2, isaretli: true }, { maddeId: 3, isaretli: false }] } });
  });

  it('araçla giden kalemde ya da liste okunamazsa çıkış sorulmadan yazılır', async () => {
    for (const maddeler of [() => json(200, { maddeler: [] }), () => json(500, { kod: 'SUNUCU', mesaj: 'Olmadı' })]) {
      const cikislar = depo({ 'GET /sevkiyat/kontrol-maddeleri': maddeler });
      await cikisaBas();
      await waitFor(() => expect(cikislar()).toEqual([{}]));
      cleanup();
    }
  });
});
