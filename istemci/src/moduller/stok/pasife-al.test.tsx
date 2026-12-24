import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KonumAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { MUDUR, OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 139 a: ekransız `POST /stok/konumlar/:id/pasif-yap` konum ayrıntısına bağlandı. Raf, Fabrika Haritası'nın yerleşim kaydında kalkar.
describe('Konumu pasife alma (139 a)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  const konum = (o: Partial<KonumAyrintiCevabi['konum']>, pasif: KonumAyrintiCevabi['pasif'] = { engel: null, uyari: null }): KonumAyrintiCevabi => ({
    konum: { id: 41, kod: 'FSN-02', tur: 'fason', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 0, haritaGozId: null, haritaAlanId: null, surum: 5, ...o },
    raf: null, bakiyeler: [], haritaYeri: null, zemin: null, pasif, sonHareketId: 90,
  });

  it('elle konum onayla pasife alınır; gövde okunan sürümü taşır, vazgeçince istek gitmez', async () => {
    const istekler = sunucuKur(MUDUR, { 'GET /stok/konumlar/41': () => json(200, konum({})), 'POST /stok/konumlar/41/pasif-yap': () => json(200, { konum: konum({ aktif: false, surum: 6 }).konum }) });
    ac('/stok/konumlar/41');
    fireEvent.click(await screen.findByRole('button', { name: /Pasife al/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Vazgeç/ }));
    expect(istekler.some((i) => i.yol === '/stok/konumlar/41/pasif-yap')).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: /Pasife al/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Pasife al' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/konumlar/41/pasif-yap')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/konumlar/41/pasif-yap')!.govde).toEqual({ surum: 5 });
  });

  // 4684: hangi konumun kapanacağını sunucu söyler; ekran tür listesi tutmaz.
  it('elle türü değişmeyen karantinada düğme açık, onay penceresi geri açılamayacağını yazar', async () => {
    sunucuKur(MUDUR, { 'GET /stok/konumlar/41': () => json(200, konum({ kod: 'ALAN-8', tur: 'karantina' })) });
    ac('/stok/konumlar/41');
    fireEvent.click(await screen.findByRole('button', { name: /Pasife al/ }));
    expect(within(await screen.findByRole('dialog')).getByText(/ekrandan yeniden açılamaz/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Türü değiştir/ })).toBeNull();
  });

  it('engel varken düğme kapalıdır ve neden yazılıdır', async () => {
    sunucuKur(MUDUR, { 'GET /stok/konumlar/41': () => json(200, konum({ tur: 'karantina' }, { engel: 'Konumda stok var; önce taşıyın.', uyari: null })) });
    ac('/stok/konumlar/41');
    const dugme = await screen.findByRole('button', { name: /Pasife al/ });
    expect(dugme.hasAttribute('disabled')).toBe(true);
    expect(document.getElementById(dugme.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Pasife alınamaz: Konumda stok var; önce taşıyın.');
  });

  it('uyarı onay penceresinde görünür ve onay gövdeye yazılır', async () => {
    const istekler = sunucuKur(MUDUR, {
      'GET /stok/konumlar/41': () => json(200, konum({ tur: 'karantina' }, { engel: null, uyari: 'Başka açık karantina konumu yok.' })),
      'POST /stok/konumlar/41/pasif-yap': () => json(200, { konum: konum({ aktif: false, surum: 6 }).konum }),
    });
    ac('/stok/konumlar/41');
    fireEvent.click(await screen.findByRole('button', { name: /Pasife al/ }));
    const pencere = within(await screen.findByRole('dialog'));
    expect(pencere.getByText('Başka açık karantina konumu yok.')).toBeTruthy();
    fireEvent.click(pencere.getByRole('button', { name: 'Pasife al' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/konumlar/41/pasif-yap')?.govde).toEqual({ surum: 5, uyariOnay: true }));
  });

  it('sunucu kapatılamaz dediğinde ve tanım yetkisi olmayanda düğme ve neden yok', async () => {
    const yok = async (k: KonumAyrintiCevabi, kisi = MUDUR) => {
      sunucuKur(kisi, { 'GET /stok/konumlar/41': () => json(200, k) });
      ac('/stok/konumlar/41');
      await screen.findByRole('heading', { name: k.konum.kod });
      expect(screen.queryByRole('button', { name: /Pasife al/ })).toBeNull();
      expect(screen.queryByText(/Pasife alınamaz/)).toBeNull();
      cleanup();
    };
    await yok({ ...konum({ tur: 'karantina', haritaAlanId: 4 }, null), haritaYeri: 'Karantina' });
    await yok(konum({}), OKUYUCU);
    await yok(konum({}, { engel: 'Konumda stok var; önce taşıyın.', uyari: null }), OKUYUCU);
  });

  it('pasif konum başlıkta "Pasif" rozetiyle görünür', async () => {
    sunucuKur(MUDUR, { 'GET /stok/konumlar/41': () => json(200, konum({ aktif: false }, null)) });
    ac('/stok/konumlar/41');
    expect(await screen.findByText('Pasif')).toBeTruthy();
  });
});
