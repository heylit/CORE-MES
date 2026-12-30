import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KararEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import { cihazYazicisiKaydet } from '../../../etiket-merkezi/disari.ts';
import { surumluSunucu } from '../surumlu-sunucu-test-ortak.ts';
import { kmAc, MUHENDIS, type TestKullanicisi } from '../test-ortak.tsx';

// Uygunsuzluğun parçasının etiketi (5678): listede ve kapanışta. Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const ETIKETCI: TestKullanicisi = { ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, 'sayfa.etiket-merkezi', 'etiket-merkezi.bas'] } };
const NCR = { _id: 'n1', no: 'NCR-2026-0001', tarih: '2026-10-01', durum: 'MRB değerlendirmesinde', parcaNo: 'ORN-P1', hataTipi: 'Boyutsal', ciddiyet: 'Minör', miktar: 4, mrb: 'Hurda', mrbGerekce: 'ORN neden' };
const etiket = (id: number, tur: KararEtiketi['tur'] = 'kalite-durum'): KararEtiketi => ({ tur, id, ad: `ORN-L${String(id)} KAR` });
const json = (g: unknown) => new Response(JSON.stringify(g));

function ac(adres: string, kim: TestKullanicisi, liste: KararEtiketi[], yazilan: KararEtiketi[] = []) {
  const s = surumluSunucu({ ncr: [NCR, { ...NCR, _id: 'n2', no: 'NCR-2026-0002' }] });
  const baskilar: unknown[] = [];
  const e = kmAc(adres, kim, {}, {
    uc: (yontem, yol, govde) => {
      if (yol === '/kalite-merkezi/uygunsuzluk-etiketleri') return json({ kayitlar: [{ kimlik: 'n1', etiketler: liste }] });
      if (yol.endsWith('/bas')) { baskilar.push((govde as { kayit: unknown }).kayit); return json({ gonderildi: true }); }
      const cevap = s.uc(yontem, yol, govde);
      return /\/kayitlar\/ncr\/[^/]+\/(yaz|onayla)$/.test(yol) && cevap instanceof Response ? cevap.json().then((c: object) => json({ ...c, etiketler: yazilan })) : cevap;
    },
  });
  return { ...e, baskilar };
}
const yaziciSec = () => { cihazYazicisiKaydet('kalite-durum', { yaziciId: 3, yaziciAd: 'ORN-YAZICI-1', sablonAnahtar: 'malzeme-durum-100x50', sablonAd: 'Kalite' }); };
const satir = async (no: string) => within((await screen.findByText(no)).closest('tr')!);

describe('Uygunsuzluğun etiketi (5678)', () => {
  it('parçası duran kaydın satırında tür başına tek düğme bütün etiketlerini açar; parçası olmayan satırda düğme yoktur', async () => {
    ac('uygunsuzluklar', ETIKETCI, [etiket(4), etiket(5), etiket(9, 'hatali-parca')]);
    await waitFor(async () => { expect((await satir('NCR-2026-0001')).getAllByRole('link')).toHaveLength(2); });
    expect((await satir('NCR-2026-0001')).getAllByRole('link').map((x) => x.getAttribute('href'))).toEqual(['/etiket-merkezi?tur=kalite-durum&id=4,5', '/etiket-merkezi?tur=hatali-parca&id=9']);
    expect((await satir('NCR-2026-0002')).queryByRole('link')).toBeNull();
  });

  it('Etiket Merkezi izni olmayan kişide sütun yoktur, etiketler sorulmaz', async () => {
    const s = ac('uygunsuzluklar', MUHENDIS, [etiket(4)]);
    await satir('NCR-2026-0001');
    expect(screen.queryByRole('columnheader', { name: /İşlem/ })).toBeNull();
    expect(s.fetch.mock.calls.some(([a]) => a.includes('uygunsuzluk-etiketleri'))).toBe(false);
  });

  it('kapanışta parçanın yeni etiketi kendiliğinden, bir kez basılır', async () => {
    yaziciSec();
    const s = ac('uygunsuzluklar?ac=n1', ETIKETCI, [], [etiket(4)]);
    fireEvent.click(within(await screen.findByRole('region', { name: 'Kapanış' })).getByRole('button', { name: 'Uygunsuzluğu kapat' }));
    expect(await screen.findByText('Etiket basıldı, eskisinin üstüne yapıştırın: ORN-L4 KAR')).toBeTruthy();
    expect(s.baskilar).toEqual([{ tur: 'kalite-durum', idler: [4] }]);
  });

  it('uygunsuzluk bildirilince ayrılan parçanın etiketi kendiliğinden, bir kez basılır', async () => {
    yaziciSec();
    const s = ac('uygunsuzluklar?yeni=1', ETIKETCI, [], [etiket(4)]);
    const form = within(await screen.findByRole('dialog', { name: 'Uygunsuzluk bildir' }));
    for (const [alan, value] of [[/^Parça no/, 'ORN-P1'], [/^Hata tipi/, 'Montaj'], [/^Ne gördünüz/, 'ORN eksik vida']] as const) fireEvent.change(form.getByLabelText(alan), { target: { value } });
    fireEvent.click(form.getByRole('button', { name: 'Bildir' }));
    expect(await screen.findByText('Etiket basıldı, eskisinin üstüne yapıştırın: ORN-L4 KAR')).toBeTruthy();
    expect(s.baskilar).toEqual([{ tur: 'kalite-durum', idler: [4] }]);
  });

  it('kayıt düzenlenince ayrılan parçanın etiketi kendiliğinden, bir kez basılır', async () => {
    yaziciSec();
    const s = ac('uygunsuzluklar?ac=n1', ETIKETCI, [], [etiket(4)]);
    fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
    const form = within(await screen.findByRole('dialog', { name: 'NCR-2026-0001 düzenle' }));
    fireEvent.change(form.getByLabelText(/^Uygunsuzluk tanımı/), { target: { value: 'ORN eksik vida' } });
    fireEvent.click(form.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Etiket basıldı, eskisinin üstüne yapıştırın: ORN-L4 KAR')).toBeTruthy();
    expect(s.baskilar).toEqual([{ tur: 'kalite-durum', idler: [4] }]);
  });
});
