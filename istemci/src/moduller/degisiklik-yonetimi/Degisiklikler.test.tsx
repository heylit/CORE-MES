import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { DegisiklikListeCevabi, DegisiklikSatiri } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { YONETICI, ac, json, sunucuKur } from './test-ortak.tsx';

const satir = (o: Partial<DegisiklikSatiri> & Pick<DegisiklikSatiri, 'tur' | 'id' | 'no'>): DegisiklikSatiri => ({
  ecnNo: null, baslik: 'Başlık', sinif: 'D2', aciliyet: 'normal', durum: 'acik', durumAdi: 'Açıldı', asama: 3, durdu: false, malzemeler: [], ogeler: [],
  siradaki: null, yasIsGunu: 0, hedefIsGunu: 5, gecikti: false, gecerlilik: null, bekleyenKarar: 0, acilis: '2026-11-20', ...o,
});
const LISTE: DegisiklikListeCevabi = {
  satirlar: [
    satir({
      tur: 'emir', id: 9, no: 'ECO-0009', ecnNo: 'ECN-0009', baslik: 'Braket kalınlığı', durum: 'karar', durumAdi: 'Etki kararları', asama: 5,
      malzemeler: [{ malzemeId: 11, kod: 'DNM-11', ad: null }], ogeler: [{ tur: 'cizim', eski: 'C', yeni: 'D' }],
      siradaki: { adim: 'Etki kararlarını onayla (2)', islem: 'degisiklik-yonetimi.karar-ver', benim: true }, yasIsGunu: 4, hedefIsGunu: 3, gecikti: true,
      gecerlilik: { tur: 'seri', sonUrun: { malzemeId: 30, kod: 'DNM-30', ad: null }, ilkSeri: 34 },
    }),
    satir({
      tur: 'talep', id: 7, no: 'ECR-0007', baslik: 'Delik pahı', durum: 'ccb_bekliyor', durumAdi: 'Kurul kararı', asama: 2,
      malzemeler: [{ malzemeId: 12, kod: null, ad: null }], siradaki: { adim: 'Kurul imzası: Üretim', islem: 'degisiklik-yonetimi.ccb-uretim', benim: false },
      iz: { acan: { ad: 'Örnek Açan', zaman: '2026-11-20T08:00:00Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: '2026-11-21T08:00:00Z' } },
    }),
  ],
  toplam: 2, sayfa: 1, sayfaBoyu: 50, sayilar: { hepsi: 2, benim: 1, geciken: 1 },
};

const kur = () => sunucuKur(YONETICI, (yol) => {
  if (yol.startsWith('/degisiklik-yonetimi/degisiklikler')) return json(200, LISTE);
  if (yol.startsWith('/degisiklik-yonetimi/talepler/7')) return json(404, { kod: 'bulunamadi', mesaj: 'Yok' });
  return undefined;
});
const hucre = (s: HTMLElement, baslik: string) => within(s).getAllByRole('cell').find((h) => h.getAttribute('data-baslik') === baslik)?.textContent;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Değişiklikler (3908 tek liste)', () => {
  it('talep, emir ve ECN numarası tek tabloda; ne değiştiği ve aşaması yazar; açık olanlarla açılır', async () => {
    const cagrilar = kur();
    ac('/degisiklik-yonetimi/degisiklikler');
    const tablo = await screen.findByRole('table', { name: 'Değişiklikler' });
    const [emir, talep] = (await within(tablo).findAllByRole('row')).slice(1) as [HTMLElement, HTMLElement];
    expect(hucre(emir, 'Kayıt')).toBe('ECO-0009ECN-0009');
    expect(hucre(emir, 'Ne değişiyor')).toBe('Teknik resim C → D');
    expect(hucre(emir, 'Aşama')).toBe('Uygulama');
    expect(hucre(emir, 'Yürürlük')).toBe('DNM-30, seri 34 ve sonrası');
    expect(hucre(talep, 'Parça')).toBe('#12');
    expect(hucre(talep, 'Yürürlük')).toBe('—');
    expect(hucre(talep, 'Açan / düzenleyen')).toMatch(/Örnek Açan.*Örnek Düzenleyen/s);
    expect(hucre(emir, 'Açan / düzenleyen')).toBe('—');
    expect(cagrilar.find((c) => c.yol.startsWith('/degisiklik-yonetimi/degisiklikler'))?.yol).toMatch(/kapsam=acik/);
  });

  it('hızlı süzgeç sayıları gösterir ve "Benden bekleyen" sunucuya gider', async () => {
    const cagrilar = kur();
    ac('/degisiklik-yonetimi/degisiklikler');
    fireEvent.click(await screen.findByRole('button', { name: /Benden bekleyen \(1\)/ }));
    await waitFor(() => { expect(cagrilar.some((c) => /\/degisiklikler\?.*suzgec=benim/.test(c.yol))).toBe(true); });
  });

  it('satır seçilince yan panel açılır ve adrese yazılır; kayıt alınamazsa panel hatayı söyler', async () => {
    kur();
    ac('/degisiklik-yonetimi/degisiklikler');
    const tablo = await screen.findByRole('table', { name: 'Değişiklikler' });
    expect(within(tablo).getByRole('columnheader', { name: /Açan \/ düzenleyen/ })).toBeTruthy();
    fireEvent.click(within(tablo).getByText('ECR-0007'));
    const panel = await screen.findByRole('region', { name: 'ECR-0007 özeti' });
    // Panel açıkken liste dardır: açan ve düzenleyen sütunu çekilir.
    expect(screen.queryByRole('columnheader', { name: /Açan \/ düzenleyen/ })).toBeNull();
    expect(within(panel).getByText(/Sıradaki: Kurul imzası: Üretim/)).toBeTruthy();
    expect(within(panel).getByText(/Bu adım başka rolde/)).toBeTruthy();
    expect(await within(panel).findByText(/Yok|Talep alınamadı/)).toBeTruthy();
  });
});
