import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { PpapDosyaCevabi, PpapOgesi } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { MUAYENECI, MUHENDIS, OKUYAN, kmAc, type TestKullanicisi } from '../test-ortak.tsx';

// PPAP klasörü (3975-1): liste, ayraçlar gereğe göre gruplu, öğe ayrıntısı ve işaret; PSW yalnız onaylayanda seçilir. Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const oge = (n: number, ek: Partial<PpapOgesi> = {}): PpapOgesi => ({
  oge: n, ad: `ORN- öğe ${String(n)}`, gerek: n === 15 || n === 16 ? 'sakla' : 'gonder', kaynak: 'elle', durum: null, ozet: null, yol: null,
  elleDurum: null, musteriGeregi: null, aciklama: null, guncelleyenAd: null, guncelleme: null, ...ek,
});
const DOSYA: PpapDosyaCevabi = {
  dosya: {
    id: 7, resimId: 3, malzemeNo: 40, parcaKodu: 'ORN-001', parcaAdi: 'ORN- Flanş', revizyon: 'B', seviye: 3, neden: 'yeni-parca', pswDurumu: 'hazirlaniyor',
    acilis: '2026-11-30T07:30:00.000Z', aciklama: null, acanAd: 'Deneme Mühendis', surum: 4, kapali: false, gonderilecek: 16, hazir: 1,
  },
  ogeler: Array.from({ length: 18 }, (_, i) => {
    const n = i + 1;
    if (n === 1) return oge(1, { ad: 'Tasarım kaydı (balonlu resim)', kaynak: 'resim', durum: 'tamam', ozet: 'Rev B, 42 balon' });
    if (n === 8) return oge(8, { ad: 'Ölçüm sistemi analizi (MSA)', kaynak: 'msa', durum: 'eksik', ozet: '3 çalışma, 1 yetersiz' });
    return oge(n);
  }),
};
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });

function ac(k: TestKullanicisi, dosya: PpapDosyaCevabi = DOSYA, gorunum = 'ppap') {
  const yazmalar: { yol: string; govde: unknown }[] = [];
  const s = kmAc(gorunum, k, {}, { uc: (yontem, yol, govde) => {
    if (!yol.startsWith('/kalite-merkezi/ppap')) return null;
    if (yontem === 'GET') return yol === '/kalite-merkezi/ppap' ? json({ dosyalar: [{ ...dosya.dosya }] }) : yol === '/kalite-merkezi/ppap/7' ? json(dosya) : null;
    yazmalar.push({ yol, govde });
    return json(dosya);
  } });
  return { ...s, yazmalar };
}
const klasoruAc = async () => { fireEvent.click(await screen.findByText('PPAP-7')); return screen.findByRole('navigation', { name: 'PPAP öğeleri' }); };

describe('PPAP dosyaları', () => {
  test('liste dosyayı gösterir; dosya açmak yazma yetkisinde', async () => {
    ac(OKUYAN);
    expect(await screen.findByText('PPAP-7')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /PPAP dosyası aç/ })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    ac(MUAYENECI);
    expect(await screen.findByRole('button', { name: /PPAP dosyası aç/ })).toBeTruthy();
  });

  test('klasör: ayraçlar gereğe göre gruplu, öğe seçilince kanıtı görünür; seviye düğmesi sürümle yazar', async () => {
    const { yazmalar } = ac(MUAYENECI);
    const nav = await klasoruAc();
    expect(within(nav).getByText('Gönderilecek (seviye 3)')).toBeTruthy();
    expect(within(nav).getByText('Atölyede saklanacak')).toBeTruthy();
    fireEvent.click(within(nav).getByText('Ölçüm sistemi analizi (MSA)'));
    expect(await screen.findByRole('heading', { name: '8. Ölçüm sistemi analizi (MSA)' })).toBeTruthy();
    expect(screen.getByText('3 çalışma, 1 yetersiz')).toBeTruthy();
    // Kaynaklı öğede elle yalnız "gerekmez".
    const isaret = screen.getByLabelText('İşaret');
    expect(within(isaret).getAllByRole('option').map((o) => o.textContent)).toEqual(['Kaynaktan oku', 'Gerekmez']);
    fireEvent.click(within(screen.getByRole('group', { name: 'Sunum seviyesi' })).getByRole('button', { name: '2' }));
    await waitFor(() => expect(yazmalar).toContainEqual({ yol: '/kalite-merkezi/ppap/7/seviye', govde: { seviye: 2, surum: 4 } }));
  });

  test('kaynağı olmayan öğe elle işaretlenir; PSW yalnız onaylayanda seçilir', async () => {
    const { yazmalar } = ac(MUHENDIS);
    const nav = await klasoruAc();
    fireEvent.click(within(nav).getByText('ORN- öğe 3'));
    await screen.findByRole('heading', { name: '3. ORN- öğe 3' });
    fireEvent.change(screen.getByLabelText('İşaret'), { target: { value: 'tamam' } });
    fireEvent.change(screen.getByLabelText('Açıklama ve kanıt'), { target: { value: 'ORN- onay yazısı' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar).toContainEqual({
      yol: '/kalite-merkezi/ppap/7/ogeler/3', govde: { durum: 'tamam', musteriGeregi: null, aciklama: 'ORN- onay yazısı', surum: 4 },
    }));
    expect(screen.getByLabelText('PSW durumu')).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    ac(MUAYENECI);
    await klasoruAc();
    expect(screen.queryByLabelText('PSW durumu')).toBeNull();
    expect(screen.getByText('Hazırlanıyor')).toBeTruthy();
  });

  test('3975-2 gönderilen dosyada seviye ve öğe yazılmaz, düğmeler pasif ve not görünür; PSW geri alınabilir; PFMEA kaynağı adıyla', async () => {
    const gonderilen: PpapDosyaCevabi = {
      dosya: { ...DOSYA.dosya, pswDurumu: 'gonderildi' },
      ogeler: DOSYA.ogeler.map((o) => (o.oge === 6 ? { ...o, ad: 'PFMEA', kaynak: 'pfmea', durum: 'tamam', ozet: 'Yayın 2', yol: '/proses/pfmea?malzemeNo=40' } : o)),
    };
    const { yazmalar } = ac(MUHENDIS, gonderilen);
    const nav = await klasoruAc();
    expect(screen.getByText(/Dosya gönderildi: seviye ve öğeler gönderilen hâliyle kalır/)).toBeTruthy();
    const seviyeler = within(screen.getByRole('group', { name: 'Sunum seviyesi' })).getAllByRole('button');
    expect(seviyeler.every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    fireEvent.click(within(nav).getByText('PFMEA'));
    await screen.findByRole('heading', { name: '6. PFMEA' });
    expect(screen.getByText('PFMEA yayını')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Kaynağı aç' }).getAttribute('href')).toBe('/proses/pfmea?malzemeNo=40');
    expect(screen.queryByLabelText('İşaret')).toBeNull();
    fireEvent.change(screen.getByLabelText('PSW durumu'), { target: { value: 'hazirlaniyor' } });
    await waitFor(() => expect(yazmalar).toContainEqual({ yol: '/kalite-merkezi/ppap/7/psw', govde: { durum: 'hazirlaniyor', surum: 4 } }));
  });

  test('3975-2 adresten ?yeni=1 ile gelen yazan için dosya açma penceresi açılır; okuyan için açılmaz', async () => {
    ac(MUAYENECI, DOSYA, 'ppap?yeni=1');
    expect(await screen.findByRole('dialog', { name: 'PPAP dosyası aç' })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    ac(OKUYAN, DOSYA, 'ppap?yeni=1');
    expect(await screen.findByText('PPAP-7')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'PPAP dosyası aç' })).toBeNull();
  });
});
