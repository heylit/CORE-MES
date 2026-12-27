import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { BenzerParcalarCevabi } from '#paylasilan/sozlesme/proses-benzer.ts';
import type { OperasyonOnerileriCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
import type { OnRotaCevabi, OnRotaMaddeleriCevabi, OnRotaOzeti, OnRotaSecenekleriCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import type { SureOnerileriCevabi } from '#paylasilan/sozlesme/proses-sure-onerisi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { OnRotaTekTablo } from './OnRotaTekTablo.tsx';
import { acikFormSinavi, baskaYerSinavi, baskasiYazarkenKaydet, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

vi.mock('../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

// Biçim sunucunun cevaplarından (on-rota.test.ts, on-rota-madde.test.ts); örnek veri uydurmadır.
const OZET: OnRotaOzeti = {
  operasyon: 2, torna: 1, freze: 0, besEksen: 0, dis: { sayi: 1, islemler: ['Sertleştirme'] }, isilIslem: ['Sertleştirme'], yuzeyKaplama: [],
  yeniAparat: 0, yeniTakim: 0, yeniNc: null, olcumAleti: 0, bilinmiyor: 0, ayarDk: null, birimDk: null, sureEksik: 0, makineler: [], standartlar: [],
};
const ON_ROTA: OnRotaCevabi['onRota'] = {
  id: 10, tanim: 'ORN gövde', malzeme: null, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, seviye: 0, balonNo: null, miktar: null,
  teminTipi: 'uretim', sertifikalar: [], notlar: null, durum: 'taslak', surum: 2, guncelleme: '2026-11-30T05:00:00.000Z', guncelleyen: 'Örnek Mühendis',
  onay: null, onaylayan: null, ozet: OZET,
  operasyonlar: [
    { opNo: 10, sinif: 'torna', operasyonTipi: { id: 1, kod: 'TRN', ad: 'CNC torna' }, tanim: 'Kaba torna', disIslem: null, disTur: null, standart: null, istasyon: { id: 1, kod: 'ORN-TRN', ad: 'Torna' },
      makineler: [], aparat: 'mevcut', takim: 'mevcut', takimNotu: null, olcumAleti: null, ayarDk: '30', birimDk: '8', ncGerekir: true, onayliNc: null, onerilenAyarDk: '30.00', onerilenBirimDk: '7.50' },
    { opNo: 30, sinif: 'dis', operasyonTipi: { id: 2, kod: 'SRT', ad: 'Sertleştirme' }, tanim: 'Sertleştirme', disIslem: null, disTur: 'isil-islem', standart: null, istasyon: null,
      makineler: [], aparat: null, takim: null, takimNotu: null, olcumAleti: null, ayarDk: null, birimDk: null, ncGerekir: false, onayliNc: null, onerilenAyarDk: null, onerilenBirimDk: null },
  ],
};
const SECENEKLER: OnRotaSecenekleriCevabi = {
  istasyonlar: [{ id: 1, kod: 'ORN-TRN', ad: 'Torna' }], makineler: [],
  operasyonTipleri: [
    { id: 1, kod: 'TRN', ad: 'CNC torna', grup: 'TAL', varsayilanIstasyonId: 1 }, { id: 2, kod: 'SRT', ad: 'Sertleştirme', grup: 'ISL', varsayilanIstasyonId: null },
  ],
};
const madde = (maddeNo: number, ek: Partial<OnRotaMaddeleriCevabi['maddeler'][number]> = {}): OnRotaMaddeleriCevabi['maddeler'][number] => ({
  maddeNo, kritiklik: null, tur: null, aciklama: `ORN- madde ${String(maddeNo)}`, islemTuru: null, islem: null, adet: null, stokOlculeri: null, operasyon: null,
  ayarDk: null, islemDk: null, notlar: null, tezgah: null, standart: null, talimat: null, ...ek,
});
const MADDELER: OnRotaMaddeleriCevabi = {
  id: 10, surum: 2, durum: 'taslak',
  maddeler: [madde(1, { operasyon: '10', kritiklik: 1 }), madde(2, { operasyon: 'OP 30', kritiklik: 37 }), madde(3), madde(4, { operasyon: '40' })],
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
// 4405: benzer parçanın rotası; biçim benzer.test.ts cevabından. OP 40 eski Madde 4'ün OP'siyle aynı numaradır.
const BENZER: BenzerParcalarCevabi = {
  durum: 'tamam', rotaGorunur: true, kaynak: { malzeme: { id: 7, kod: 'ORN-PRC-1001', ad: null }, olcu: null },
  adaylar: [{
    malzeme: { id: 11, kod: 'ORN-PRC-11', ad: null }, benzerlik: 0.9, ayniModel: false, kaba: false, nedenler: [], olcu: { aMm: 120, bMm: 40, cMm: 40, donel: true },
    rota: { harf: 'A', adimSayisi: 2 }, olculenBirimDk: 5,
    operasyonlar: [
      { opNo: 10, operasyonTipi: { id: 1, kod: 'TRN', ad: 'CNC torna', grup: 'TAL', aktif: true }, tanim: 'ORN benzer torna', disarida: false, istasyonId: 1, makineIdleri: [], dusenMakine: 0, olculenBirimDk: 5 },
      { opNo: 40, operasyonTipi: { id: 2, kod: 'SRT', ad: 'Sertleştirme', grup: 'ISL', aktif: true }, tanim: 'ORN benzer sertleştirme', disarida: true, istasyonId: null, makineIdleri: [], dusenMakine: 0, olculenBirimDk: null },
    ],
  }],
};

// 4406: kurallardan öneri; biçim oneri.test.ts cevabından. TRN ön rotada var ("zaten var", seçili gelmez).
const ONERI: OperasyonOnerileriCevabi = {
  sekil: 'tamam', kuralSayisi: 2, degerlendirilmeyen: 0, bakilmayanlar: [],
  oneriler: [
    { kuralId: 1, sira: 10, tanim: 'CNC torna', neden: 'Parça tipi dönel', operasyonTipi: { id: 1, kod: 'TRN', ad: 'CNC torna', grup: 'TAL', varsayilanIstasyonId: 1 } },
    { kuralId: 2, sira: 20, tanim: 'ORN derin delme', neden: 'Kör delik Ø6: L/D 8,1 ≥ 5', operasyonTipi: { id: 1, kod: 'TRN', ad: 'CNC torna', grup: 'TAL', varsayilanIstasyonId: 1 } },
  ],
};

// 4407: süre önerisi; biçim sure-onerisi.test.ts cevabından. OP 10'un ayarı elle (30), birimi önerilir; OP 30 dış (sorulmaz).
const SURE: SureOnerileriCevabi = {
  benzer: 'tamam', adaySayisi: 1, tahmin: null,
  satirlar: [{ sira: 0, operasyonTipiId: 1, neden: null,
    ayar: { dk: 25, olcumAdedi: 5, azOlcum: false, kaynaklar: [{ malzeme: { id: 11, kod: 'ORN-PRC-11', ad: null }, benzerlik: 0.9, opNo: 10, olcumDk: 25, olcumAdedi: 5 }] },
    birim: { dk: 6.5, olcumAdedi: 5, azOlcum: false, kaynaklar: [{ malzeme: { id: 11, kod: 'ORN-PRC-11', ad: null }, benzerlik: 0.9, opNo: 10, olcumDk: 6.5, olcumAdedi: 5 }] } }],
};

// reddet: yol sonu -> durum (409 sürüm çakışması gibi).
function sunucuKur(maddeler: OnRotaMaddeleriCevabi = MADDELER, reddet: Record<string, number> = {}) {
  const istekler: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (istek?.method === 'POST') {
      istekler.push({ yol, govde: JSON.parse(String(istek.body)) });
      const red = Object.entries(reddet).find(([son]) => yol.endsWith(son));
      if (red !== undefined) return json(red[1], { kod: 'SURUM_CAKISMASI', mesaj: 'Kayıt arada değişti; sayfayı yenileyin.' });
      return json(200, { id: 10, surum: yol.endsWith('/maddeler/kaydet') ? 4 : 3 });
    }
    if (yol === '/proses/on-rotalar/10/maddeler') return json(200, maddeler);
    if (yol === '/proses/on-rota-secenekleri') return json(200, SECENEKLER);
    if (yol === '/proses/benzer-parcalar?malzemeNo=7') return json(200, BENZER);
    if (yol.startsWith('/proses/operasyon-onerileri')) return json(200, ONERI);
    if (yol.startsWith('/proses/sure-onerileri')) return json(200, SURE);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

function cizdir(r: OnRotaCevabi['onRota'] = ON_ROTA) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={istemci}><BildirimSaglayici><OnRotaTekTablo r={r} /></BildirimSaglayici></QueryClientProvider>);
}
const tablo = () => screen.findByRole('table', { name: 'Operasyonlar ve maddeler' });
const hucre = (satir: string, sutun: string) => screen.getByRole('button', { name: new RegExp(`^${satir} ${sutun}:`) });
// Satırlar ekrandaki sırayla; grup başlığı satırı "OP 10 · ..." ya da "Genel maddeler ..." diye başlar.
async function sira(): Promise<string[]> {
  const t = await tablo();
  return within(t).getAllByRole('row').slice(1).map((r) => {
    const no = within(r).queryByRole('button', { name: /^(OP \d+|Madde \d+) No:/ });
    if (no !== null) return no.getAttribute('aria-label')!.split(' No:')[0]!;
    return `[${/^(OP \d+|Genel)/.exec((r.textContent ?? '').trim())?.[1] ?? '?'}]`;
  });
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.mocked(csvIndir).mockClear(); });

describe('Ön rota tek tablo (4313 B, madde 6)', () => {
  it('gruplama: her operasyonun altında ona bağlı maddeler ("OP 30" yazısı da), tabloda olmayan OP ve boş OP Genel maddelerde, uyarılı', async () => {
    sunucuKur();
    cizdir();
    expect(await sira()).toEqual(['[OP 10]', 'OP 10', 'Madde 1', '[OP 30]', 'OP 30', 'Madde 2', '[Genel]', 'Madde 3', 'Madde 4']);
    const m4 = hucre('Madde 4', 'OP').closest('td')!;
    expect(within(m4).getByText('Operasyon tabloda yok')).toBeTruthy();
    expect(within(hucre('Madde 3', 'OP').closest('td')!).queryByText('Operasyon tabloda yok'), 'boş OP uyarı değil').toBeNull();
    expect(screen.getByRole('status').textContent).toContain('1 maddenin operasyonu tabloda yok');
  });

  it('maddenin OP hücresi değişince satır o operasyonun altına geçer; OP silinince maddesi Genel maddelere düşer', async () => {
    sunucuKur();
    cizdir();
    await tablo();
    fireEvent.click(hucre('Madde 3', 'OP'));
    const secim = screen.getByRole('combobox', { name: 'Madde 3 OP' });
    expect(within(secim).getAllByRole('option').map((o) => o.textContent)).toEqual(['—', 'OP 10', 'OP 30']);
    fireEvent.change(secim, { target: { value: 'OP 30' } });
    fireEvent.blur(secim);
    expect(await sira()).toEqual(['[OP 10]', 'OP 10', 'Madde 1', '[OP 30]', 'OP 30', 'Madde 2', 'Madde 3', '[Genel]', 'Madde 4']);
    fireEvent.click(screen.getByRole('button', { name: 'OP 10 satırını sil' }));
    expect(await sira()).toEqual(['[OP 30]', 'OP 30', 'Madde 2', 'Madde 3', '[Genel]', 'Madde 1', 'Madde 4']);
    expect(within(hucre('Madde 1', 'OP').closest('td')!).getByText('Operasyon tabloda yok')).toBeTruthy();
  });

  it('operasyon satırında OP ve kritiklik hücresi boş (kutu yok); madde satırında operasyon alanları boş', async () => {
    sunucuKur();
    cizdir();
    await tablo();
    expect(screen.queryByRole('button', { name: /^OP 10 (OP|Kritiklik):/ })).toBeNull();
    const t = await tablo();
    const basliklar = within(t).getAllByRole('columnheader').map((h) => h.textContent?.trim());
    const op10 = within(hucre('OP 10', 'No').closest('tr')!).getAllByRole('cell');
    expect(['OP', 'Kritiklik'].map((b) => op10[basliklar.indexOf(b)]?.textContent), 'boş hücre, gri kutu ve tire yok').toEqual(['', '']);
    const m1 = within(hucre('Madde 1', 'No').closest('tr')!).getAllByRole('cell');
    expect(['Tezgâh sınıfı', 'Aparat', 'Makineler'].map((b) => m1[basliklar.indexOf(b)]?.textContent)).toEqual(['', '', '']);
    expect(screen.queryByRole('button', { name: /^Madde 1 (Tezgâh sınıfı|Aparat|Takım|Ölçüm aleti|Makineler):/ })).toBeNull();
    expect(hucre('OP 10', 'Aparat')).toBeTruthy();
    expect(hucre('Madde 1', 'Kritiklik').textContent).toContain('1 · Kritik');
    expect(hucre('Madde 3', 'Kritiklik').textContent, 'boş kritiklik tire, sıfır değil').toBe('—');
    expect(within(hucre('Madde 2', 'Kritiklik').closest('td')!).getByText('eski serbest sayı')).toBeTruthy();
    fireEvent.click(hucre('Madde 2', 'Kritiklik'));
    const secim = screen.getByRole('combobox', { name: 'Madde 2 Kritiklik' });
    expect(within(secim).getAllByRole('option').map((o) => o.textContent), 'eski değer yalnız kendi satırında "(eski)" seçeneği').toEqual(['—', '1 · Kritik', '2 · Önemli', '3 · Standart', '37 (eski)']);
    expect((secim as HTMLSelectElement).value).toBe('37 (eski)');
  });

  it('eski kritiklik uyarısındaki "satırına git" o maddenin kritiklik seçimini açar (Arayüz D2 b2)', async () => {
    sunucuKur();
    cizdir();
    await tablo();
    expect(screen.queryByRole('combobox', { name: 'Madde 2 Kritiklik' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Madde 2 satırına git' }));
    const secim = await screen.findByRole('combobox', { name: 'Madde 2 Kritiklik' });
    expect((secim as HTMLSelectElement).value).toBe('37 (eski)');
  });

  it('tek Kaydet: önce operasyonlar, dönen sürümle maddeler; ikisi de yazılınca taslak kapanır', async () => {
    const istekler = sunucuKur();
    cizdir();
    await tablo();
    fireEvent.click(hucre('OP 10', 'Tanım / açıklama'));
    fireEvent.change(screen.getByRole('textbox', { name: 'OP 10 Tanım / açıklama' }), { target: { value: 'ORN kaba torna' } });
    fireEvent.blur(screen.getByRole('textbox', { name: 'OP 10 Tanım / açıklama' }));
    fireEvent.click(hucre('Madde 3', 'Kritiklik'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Madde 3 Kritiklik' }), { target: { value: '2 · Önemli' } });
    fireEvent.blur(screen.getByRole('combobox', { name: 'Madde 3 Kritiklik' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet (2 değişiklik)' }));
    expect(screen.queryByText(/hatalı hücre/)?.textContent ?? null).toBeNull();
    await waitFor(() => { expect(istekler).toHaveLength(2); });
    expect(istekler.map((x) => x.yol)).toEqual(['/proses/on-rotalar/10/kaydet', '/proses/on-rotalar/10/maddeler/kaydet']);
    expect((istekler[0]!.govde as { surum: number }).surum).toBe(2);
    // 4407 (Risk 2): operasyonlar her kayıtta yeniden yazılır; tablodan kayıt uygulanmış süre önerisini geri yollamazsa öneri silinir.
    const ops = (istekler[0]!.govde as { operasyonlar: { opNo: number; onerilenAyarDk: number | null; onerilenBirimDk: number | null }[] }).operasyonlar;
    expect(ops.map((x) => [x.opNo, x.onerilenAyarDk, x.onerilenBirimDk])).toEqual([[10, 30, 7.5], [30, null, null]]);
    const g = istekler[1]!.govde as { surum: number; maddeler: { maddeNo: number; kritiklik: number | null; operasyon: string | null }[] };
    expect(g.surum, 'ikinci uç ilkinin döndüğü sürümle').toBe(3);
    expect(g.maddeler.map((m) => [m.maddeNo, m.kritiklik, m.operasyon])).toEqual([[1, 1, '10'], [2, 37, 'OP 30'], [3, 2, null], [4, null, '40']]);
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Kaydet' })).toBeTruthy(); });
  });

  it('yalnız madde değişince yalnız maddeler ucu kayıtlı sürümle gider', async () => {
    const istekler = sunucuKur();
    cizdir();
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'Madde 4 satırını sil' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet (1 değişiklik)' }));
    await waitFor(() => { expect(istekler).toHaveLength(1); });
    expect(istekler[0]!.yol).toBe('/proses/on-rotalar/10/maddeler/kaydet');
    expect((istekler[0]!.govde as { surum: number }).surum).toBe(2);
  });

  it('ters sıra: ilk uç (operasyonlar) 409 ise maddeler ucu çağrılmaz, iki taslak da kalır', async () => {
    const istekler = sunucuKur(MADDELER, { '/10/kaydet': 409 });
    cizdir();
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'OP 30 satırını sil' }));
    fireEvent.click(screen.getByRole('button', { name: 'Madde 4 satırını sil' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet (2 değişiklik)' }));
    await waitFor(() => { expect(screen.getByText(/Kayıt arada değişti/)).toBeTruthy(); });
    expect(istekler.map((x) => x.yol), 'ilk uç 409: maddeler ucu çağrılmadı').toEqual(['/proses/on-rotalar/10/kaydet']);
    expect(screen.getByRole('button', { name: 'Kaydet (2 değişiklik)' })).toBeTruthy();
  });

  it('maddeler 409 ise uyarı: operasyonlar kayıtlı, maddeler ekranda kalır', async () => {
    const istekler = sunucuKur(MADDELER, { '/maddeler/kaydet': 409 });
    cizdir();
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'OP 30 satırını sil' }));
    fireEvent.click(screen.getByRole('button', { name: 'Madde 4 satırını sil' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet (2 değişiklik)' }));
    const uyari = await screen.findByText(/^Operasyonlar kaydedildi; maddeler kaydedilmedi/);
    expect(uyari.getAttribute('role')).toBe('alert');
    expect(istekler.map((x) => x.yol)).toEqual(['/proses/on-rotalar/10/kaydet', '/proses/on-rotalar/10/maddeler/kaydet']);
    expect(screen.queryByRole('button', { name: /^Madde 4 / }), 'silinen madde taslakta silinmiş kalır').toBeNull();
    expect(screen.getByRole('button', { name: 'Kaydet (1 değişiklik)' })).toBeTruthy();
  });

  it('hatalı hücre kaydı durdurur; geri al iki taslağı da siler, kayıtlı liste döner', async () => {
    const istekler = sunucuKur();
    cizdir();
    await tablo();
    fireEvent.click(hucre('Madde 1', 'Tanım / açıklama'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Madde 1 Tanım / açıklama' }), { target: { value: '' } });
    fireEvent.blur(screen.getByRole('textbox', { name: 'Madde 1 Tanım / açıklama' }));
    fireEvent.click(screen.getByRole('button', { name: /Yeni operasyon/ }));
    expect(screen.getByRole('alert').textContent).toContain('Madde 1 · Açıklama boş olamaz.');
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet \(/ }));
    expect(istekler).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Değişiklikleri geri al' }));
    expect(await sira()).toEqual(['[OP 10]', 'OP 10', 'Madde 1', '[OP 30]', 'OP 30', 'Madde 2', '[Genel]', 'Madde 3', 'Madde 4']);
    expect(hucre('Madde 1', 'Tanım / açıklama').textContent).toBe('ORN- madde 1');
    expect(screen.queryByText(/satırda hatalı hücre var/)).toBeNull();
  });

  it('yeni madde ve yeni operasyon girişleri; madde formda düzenlenir (telefon)', async () => {
    sunucuKur();
    cizdir();
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: /Yeni madde/ }));
    const yeni = await screen.findByRole('textbox', { name: 'Madde 5 Tanım / açıklama' });
    fireEvent.change(yeni, { target: { value: 'ORN- çapak alınacak' } });
    fireEvent.keyDown(yeni, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Madde 2 formda düzenle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Madde 2 düzenle' });
    const kritiklik = within(pencere).getByRole('combobox', { name: 'Kritiklik' });
    expect(within(kritiklik).getAllByRole('option').map((o) => o.textContent)).toEqual(['—', '1 · Kritik', '2 · Önemli', '3 · Standart', '37 (eski)']);
    fireEvent.change(kritiklik, { target: { value: '3' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Tamam' }));
    expect(hucre('Madde 2', 'Kritiklik').textContent).toContain('3 · Standart');
    fireEvent.click(screen.getByRole('button', { name: /Yeni operasyon/ }));
    const tip = await screen.findByRole('combobox', { name: 'OP 40 Tip / tür' });
    fireEvent.change(tip, { target: { value: 'CNC torna' } });
    fireEvent.blur(tip);
    expect(hucre('OP 40', 'İstasyon / tezgâh').textContent, 'tip hücresi formla aynı kuralla istasyonu doldurur (4313-8 m4)').toContain('Torna');
    expect(hucre('OP 40', 'Tip / tür').textContent).toContain('CNC torna');
    expect(screen.queryByText('Operasyon tabloda yok'), 'yeni OP 40 yetim maddeyi bağlar').toBeNull();
  });

  it("Excel'den yapıştır (madde 7): operasyon ve madde satırları birlikte; hatalı satır eklenmez; eklenen madde operasyonunun altına geçer", async () => {
    const istekler = sunucuKur();
    cizdir();
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: "Excel'den yapıştır" }));
    fireEvent.change(screen.getByRole('textbox', { name: "Excel'den kopyaladığınız satırlar" }), {
      target: { value: 'Satır türü\tNo\tOP\tKritiklik\tTip / tür\tTanım / açıklama\nOperasyon\t20\t\t\tCNC torna\tORN ince torna\nMadde\t\t20\tÖnemli\tÖlçü\tORN- çap\nMadde\t\t10\t37\t\tORN- liste dışı\nOperasyon\t40\t\t\tORN-YOK\tORN bilinmeyen' },
    });
    const pencere = screen.getByRole('dialog', { name: "Excel'den yapıştır" });
    const durum = within(pencere).getByRole('status');
    expect(durum.textContent).toContain('4 satır (2 operasyon, 2 madde)');
    expect(durum.textContent).toContain('2 satır hatalı, eklenmez');
    expect(within(pencere).getByText('Operasyon tipi listede yok: ORN-YOK')).toBeTruthy();
    expect(within(pencere).getByText(/^Kritiklik listede yok \(37\)/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: '2 satırı ekle' }));
    expect(await sira()).toEqual(['[OP 10]', 'OP 10', 'Madde 1', '[OP 30]', 'OP 30', 'Madde 2', '[OP 20]', 'OP 20', 'Madde 5', '[Genel]', 'Madde 3', 'Madde 4']);
    expect(hucre('Madde 5', 'Kritiklik').textContent).toContain('2 · Önemli');
    expect(screen.queryByRole('button', { name: /^OP 40 No:/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet (2 değişiklik)' }));
    await waitFor(() => { expect(istekler).toHaveLength(2); });
  });

  it("yeni satır girişinde Ctrl+V yapıştırma penceresini panodaki satırlarla açar", async () => {
    sunucuKur();
    cizdir();
    await tablo();
    fireEvent.paste(screen.getByRole('button', { name: /Yeni madde/ }), { clipboardData: { getData: () => 'Madde\tAçıklama\n9\tORN- panodan' } });
    expect((screen.getByRole('textbox', { name: "Excel'den kopyaladığınız satırlar" }) as HTMLTextAreaElement).value).toBe('Madde\tAçıklama\n9\tORN- panodan');
    expect(within(screen.getByRole('dialog', { name: "Excel'den yapıştır" })).getByRole('status').textContent).toContain('1 satır (0 operasyon, 1 madde)');
  });

  it("Excel'e indir: tek sayfa, satır türü önde, ekrandaki sırayla; seçmeli hücre adıyla, sorulmayan hücre boş", async () => {
    sunucuKur();
    cizdir();
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: "Excel'e indir" }));
    expect(csvIndir).toHaveBeenCalledTimes(1);
    const [ad, basliklar, satirlar] = vi.mocked(csvIndir).mock.lastCall!;
    expect(ad).toBe('ORN gövde operasyonlar ve maddeler');
    expect(basliklar.slice(0, 6)).toEqual(['Satır türü', 'No', 'OP', 'Kritiklik', 'Tip / tür', 'Tanım / açıklama']);
    expect(satirlar.map((x) => x.slice(0, 6))).toEqual([
      ['Operasyon', 10, null, null, 'CNC torna', 'Kaba torna'],
      ['Madde', 1, 'OP 10', '1 · Kritik', null, 'ORN- madde 1'],
      ['Operasyon', 30, null, null, 'Sertleştirme', 'Sertleştirme'],
      ['Madde', 2, 'OP 30', '37 (eski)', null, 'ORN- madde 2'],
      ['Madde', 3, null, null, null, 'ORN- madde 3'],
      ['Madde', 4, '40', null, null, 'ORN- madde 4'],
    ]);
    expect(satirlar[0]?.[basliklar.indexOf('Ayar (dk)')]).toBe(30);
  });

  it('boş veri: operasyon ve madde yoksa boş iletisi', async () => {
    sunucuKur({ ...MADDELER, maddeler: [] });
    cizdir({ ...ON_ROTA, operasyonlar: [] });
    expect(await screen.findByText('Operasyon ve madde yok. Aşağıdan ekleyin.')).toBeTruthy();
  });
  it('Benzer parçadan (4405): onayla operasyonlar değişir, maddeler OP numarasıyla bağlanır; kaydetmeden istek yok, geri al döner', async () => {
    const istekler = sunucuKur();
    cizdir({ ...ON_ROTA, malzeme: { id: 7, kod: 'ORN-PRC-1001', ad: null } });
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'Benzer parçadan' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-PRC-11 operasyonlarını al' }));
    expect(await screen.findByText(/Mevcut 2 operasyon, ORN-PRC-11 rotasının 2 adımıyla değişir/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Değiştir' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    // OP 30 yeni listede yok: Madde 2 Genel'e düşer; Madde 4'ün OP 40'ı artık var, ona bağlanır.
    expect(await sira()).toEqual(['[OP 10]', 'OP 10', 'Madde 1', '[OP 40]', 'OP 40', 'Madde 4', '[Genel]', 'Madde 2', 'Madde 3']);
    expect(hucre('OP 10', 'Tanım / açıklama').textContent).toBe('ORN benzer torna');
    expect(screen.getByRole('button', { name: /^Kaydet \(\d+ değişiklik\)$/ })).toBeTruthy();
    expect(istekler).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Değişiklikleri geri al' }));
    expect(await sira()).toEqual(['[OP 10]', 'OP 10', 'Madde 1', '[OP 30]', 'OP 30', 'Madde 2', '[Genel]', 'Madde 3', 'Madde 4']);
  });

  it('Benzer parçadan: parça kartı olmayan ön rotada pasif', async () => {
    sunucuKur();
    cizdir();
    await tablo();
    expect((screen.getByRole('button', { name: 'Benzer parçadan' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Kurallardan öner (4406): seçilenler sona eklenir ve değişti sayılır; kaydetmeden istek yok, geri al döner', async () => {
    const istekler = sunucuKur();
    cizdir();
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'Kurallardan öner' }));
    const p = within(await screen.findByRole('dialog', { name: 'Önerilen operasyonlar · ORN gövde' }));
    await p.findByText('Kör delik Ø6: L/D 8,1 ≥ 5');
    expect(p.getAllByText('Zaten var')).toHaveLength(2);
    fireEvent.click(p.getByRole('checkbox', { name: 'TRN · ORN derin delme ekle' }));
    fireEvent.click(p.getByRole('button', { name: '1 operasyonu ekle' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect((await sira()).filter((x) => x.startsWith('OP'))).toEqual(['OP 10', 'OP 30', 'OP 40']);
    expect(hucre('OP 40', 'Tanım / açıklama').textContent).toBe('ORN derin delme');
    expect(screen.getByRole('button', { name: /^Kaydet \(\d+ değişiklik\)$/ })).toBeTruthy();
    expect(istekler).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Değişiklikleri geri al' }));
    expect((await sira()).filter((x) => x.startsWith('OP'))).toEqual(['OP 10', 'OP 30']);
  });

  it('Süre öner (4407): kartsız ön rotada pasif, nedeni düğmenin yanında yazılı (dokunmatikte ipucu görünmez)', async () => {
    sunucuKur();
    cizdir();
    await tablo();
    expect((screen.getByRole('button', { name: 'Süre öner' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Parça kartı yok: benzer parça, süre ve takım önerisi kartın 3B modelinden bulunur.')).toBeTruthy();
  });

  it('Süre öner: elle ayar korunur, seçilen birim hücreye yazılır ve değişti sayılır; Kaydet önerilen değeri taşır; kaydetmeden istek yok', async () => {
    const istekler = sunucuKur();
    cizdir({ ...ON_ROTA, malzeme: { id: 7, kod: 'ORN-PRC-1001', ad: null } });
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'Süre öner' }));
    const p = within(await screen.findByRole('dialog', { name: 'Süre önerisi · ORN-PRC-1001' }));
    await p.findByText('Parça toplamı');
    expect((p.getByRole('checkbox', { name: 'OP 10 ayar 25 dk uygula' }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(p.getByRole('checkbox', { name: 'OP 10 birim 6,5 dk uygula' }));
    fireEvent.click(p.getByRole('button', { name: '1 süreyi uygula' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(hucre('OP 10', 'Birim \\(dk/ad\\)').textContent).toBe('6,5');
    expect(hucre('OP 10', 'Ayar \\(dk\\)').textContent).toBe('30');
    expect(istekler).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet \(\d+ değişiklik\)$/ }));
    await waitFor(() => { expect(istekler.length).toBeGreaterThan(0); });
    const ops = (istekler[0]!.govde as { operasyonlar: { opNo: number; birimDk: number | null; onerilenAyarDk: number | null; onerilenBirimDk: number | null }[] }).operasyonlar;
    expect(ops.map((o) => [o.opNo, o.birimDk, o.onerilenAyarDk, o.onerilenBirimDk])).toEqual([[10, 6.5, 30, 6.5], [30, null, null, null]]);
  });
});

// Sayfanın yaptığı gibi: ön rota sorgudan okunur, tabloya verilir. İki liste ayrı okunur, sürüm ortaktır.
function Okuyan() {
  const c = useQuery({ queryKey: anahtarlar.onRota(10), queryFn: () => api.get<OnRotaCevabi>('/proses/on-rotalar/10') });
  return c.data ? <OnRotaTekTablo r={c.data.onRota} /> : null;
}
const tekAc = async (yeniRota: OnRotaCevabi['onRota'], yeniMaddeler: OnRotaMaddeleriCevabi) => {
  sunucuKur();
  let degisti = false;
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    if (adres === '/api/proses/on-rotalar/10') return json(200, { onRota: degisti ? yeniRota : ON_ROTA });
    return asil(adres, istek);
  }));
  const d = cakismaSunucusu({ oku: (y) => y === '/proses/on-rotalar/10/maddeler', yeni: yeniMaddeler, yaz: /on-rotalar\/10\/(maddeler\/)?kaydet$/, yeniSurum: 3, cevap: () => ({ id: 10, surum: 4 }) });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><Okuyan /></BildirimSaglayici></QueryClientProvider>);
  await tablo();
  await screen.findByRole('button', { name: /^Madde 1 Tanım/ });
  return { ...d, baskasiYazar: () => { degisti = true; d.baskasiYazar(); }, get okunan() { return d.okunan; } };
};
const YENI_MADDELER: OnRotaMaddeleriCevabi = { ...MADDELER, surum: 3 };
const YENI_ROTA = { ...ON_ROTA, surum: 3 };
const tekHucre = (satir: string, sutun: string, deger: string) => {
  fireEvent.click(hucre(satir, sutun));
  const g = screen.getByRole('textbox');
  fireEvent.change(g, { target: { value: deger } });
  fireEvent.keyDown(g, { key: 'Enter' });
};
const tekKaydet = () => { fireEvent.click(screen.getByRole('button', { name: /^Kaydet \(/ })); };
acikFormSinavi('Tek tabloda madde', {
  ac: () => tekAc(YENI_ROTA, { ...YENI_MADDELER, maddeler: MADDELER.maddeler.map((m) => (m.maddeNo === 3 ? { ...m, aciklama: 'ORN- başkasının maddesi' } : m)) }),
  yaz: () => { tekHucre('Madde 1', 'Notlar', 'ORN benim notum'); }, kaydet: tekKaydet,
  gorur: () => { expect(hucre('Madde 3', 'Tanım / açıklama').textContent).toContain('ORN- başkasının maddesi'); },
});
acikFormSinavi('Tek tabloda operasyon', {
  ac: () => tekAc({ ...YENI_ROTA, operasyonlar: ON_ROTA.operasyonlar.map((o) => (o.opNo === 30 ? { ...o, standart: 'ORN başkasının standardı' } : o)) }, YENI_MADDELER),
  yaz: () => { tekHucre('OP 10', 'Ayar \\(dk\\)', '45'); }, kaydet: tekKaydet,
  gorur: () => { expect(hucre('OP 30', 'Standart').textContent).toContain('ORN başkasının standardı'); },
});
baskaYerSinavi('Tek tabloda madde', { ac: () => tekAc({ ...YENI_ROTA, operasyonlar: [ON_ROTA.operasyonlar[0]!] }, YENI_MADDELER), yaz: () => { tekHucre('Madde 1', 'Notlar', 'ORN benim notum'); }, kaydet: tekKaydet });

it('Tek tabloda iki liste birden yazılırken yalnız operasyonlar değişmişse eski sürüm gider; madde listesinin yeni sürümü onu örtmez', async () => {
  const d = await tekAc({ ...YENI_ROTA, operasyonlar: ON_ROTA.operasyonlar.map((o) => (o.opNo === 30 ? { ...o, standart: 'ORN başkasının standardı' } : o)) }, YENI_MADDELER);
  tekHucre('OP 10', 'Ayar \\(dk\\)', '45');
  tekHucre('Madde 1', 'Notlar', 'ORN benim notum');
  expect(await baskasiYazarkenKaydet('arkada yenilendi', d, tekKaydet)).toEqual([409]);
  expect(d.istekler[0]?.surum).toBe(ON_ROTA.surum);
});
