import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { OKUYAN, json, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';

// 3855: Üretim sekmesi ürünün üretim emirlerini emir listesinin ucundan, kart no süzgeciyle okur; emirleri okuyan rotayı okumasa da görür.
const EMIRCI: Kullanici = { ...OKUYAN, id: 31, islemler: [...OKUYAN.islemler, 'sayfa.uretim-emirleri'] };
const ROTACI: Kullanici = { ...OKUYAN, id: 33, islemler: [...OKUYAN.islemler, 'sayfa.recete-rota'] };
const HEPSI: Kullanici = { ...OKUYAN, id: 32, islemler: [...OKUYAN.islemler, 'sayfa.uretim-emirleri', 'sayfa.recete-rota'] };

const emir = (id: number, emirNo: string, durum: string) => ({
  id, emirNo, urun: { id: 1, kod: 'HM-MET-C45-0001', ad: 'Örnek çubuk' }, adet: 40, oncelik: 2, baslangic: null, teslim: '2026-12-10', durum, arsiv: false,
  kaynakRotaRevizyonId: null, adimSayisi: 4, tamamAdim: 1, siradaki: null, aciklama: null, acilma: '2026-11-20T08:00:00.000Z', surum: 1,
});
const ROTA = { rotalar: [], revizyonlar: [] };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3855 malzeme sayfası: Üretim sekmesinde üretim emirleri', () => {
  test('emir okuyan Üretim sekmesini görür; açık emirler kart no ile okunur, rota ucu çağrılmaz', async () => {
    const istekler = sunucuKur(EMIRCI, { 'GET /adimli-emirler': () => json(200, { emirler: [emir(5, 'ORN-UE-0005', 'basladi')] }) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=uretim');
    const tablo = within(await screen.findByRole('table', { name: 'Üretim emirleri' }));
    expect(tablo.getByText('ORN-UE-0005')).toBeTruthy();
    expect(tablo.getByText('Başladı')).toBeTruthy();
    expect(tablo.getByText('1 / 4')).toBeTruthy();
    expect(istekler.filter((i) => i.yol.startsWith('/adimli-emirler')).map((i) => i.yol)).toEqual(['/adimli-emirler?malzemeNo=1']);
    expect(istekler.some((i) => i.yol.startsWith('/rota/'))).toBe(false);
    expect(screen.queryByRole('table', { name: 'Rotalar' })).toBeNull();
  });

  test('"Bitenler de" seçilince aynı uç kapsam=hepsi ile okunur; boş listede mesaj kapsama göredir', async () => {
    const istekler = sunucuKur(EMIRCI, {
      'GET /adimli-emirler': (_g, yol) => json(200, { emirler: yol?.includes('kapsam=hepsi') ? [emir(6, 'ORN-UE-0006', 'bitti')] : [] }),
    });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=uretim');
    expect(await screen.findByText('Bu ürünün açık üretim emri yok.')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bitenler de' }));
    expect(await screen.findByText('ORN-UE-0006')).toBeTruthy();
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/adimli-emirler?malzemeNo=1&kapsam=hepsi')).toBe(true); });
  });

  test('rota okuyan, emir okumayan Rotalar kartını görür; emir ucu çağrılmaz, emir kartı çizilmez', async () => {
    const istekler = sunucuKur(ROTACI, { 'GET /rota/urunler/1': () => json(200, ROTA) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=uretim');
    expect(await screen.findByText('Bu ürünün rotası yok.')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Üretim emirleri' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Bitenler de' })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/adimli-emirler'))).toBe(false);
  });

  test('rota ve emir okuyan iki kartı görür; emir ucu hata verirse rotalar yine çizilir', async () => {
    sunucuKur(HEPSI, {
      'GET /rota/urunler/1': () => json(200, ROTA),
      'GET /adimli-emirler': () => json(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' }),
    });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=uretim');
    expect(await screen.findByText('Bu ürünün rotası yok.')).toBeTruthy();
    expect(await screen.findByText('Bu işlem için yetkiniz yok.')).toBeTruthy();
  });
});
