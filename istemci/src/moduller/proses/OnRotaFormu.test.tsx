import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { BenzerParcalarCevabi } from '#paylasilan/sozlesme/proses-benzer.ts';
import type { OperasyonOnerileriCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
import type { OnRotaCevabi, OnRotaListeCevabi, OnRotaSecenekleriCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import type { SureOnerileriCevabi } from '#paylasilan/sozlesme/proses-sure-onerisi.ts';
import type { TakimOnerileriCevabi } from '#paylasilan/sozlesme/proses-takim-onerisi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { OnRotaFormu } from './OnRotaFormu.tsx';

// 4313-8: tip seçilince boş istasyon tipin varsayılanıyla dolar; elle seçilen ezilmez (Risk m1-m3). Örnek veri uydurmadır.
const SECENEKLER: OnRotaSecenekleriCevabi = {
  istasyonlar: [{ id: 1, kod: 'ORN-IST-1', ad: 'Torna hücresi' }, { id: 2, kod: 'ORN-IST-2', ad: 'Freze hücresi' }],
  makineler: [{ id: 11, kod: 'ORN-T1', ad: 'Torna 1', istasyonId: 1 }, { id: 21, kod: 'ORN-F1', ad: 'Freze 1', istasyonId: 2 }],
  operasyonTipleri: [
    { id: 1, kod: 'TRN', ad: 'CNC torna', grup: 'TAL', varsayilanIstasyonId: 1 },
    { id: 2, kod: 'FRZ', ad: 'CNC freze', grup: 'TAL', varsayilanIstasyonId: 2 },
    { id: 3, kod: 'CPK', ad: 'Çapak alma', grup: 'TAL', varsayilanIstasyonId: null },
    { id: 4, kod: 'SRT', ad: 'Sertleştirme', grup: 'ISL', varsayilanIstasyonId: 1 },
    { id: 5, kod: 'ESK', ad: 'Eski hücre işi', grup: 'TAL', varsayilanIstasyonId: 99 },
  ],
};

// 4405: kartlı ön rota ve benzer parçanın rotası; biçim sunucu cevaplarından (on-rota.test.ts, benzer.test.ts).
const ON_ROTA: OnRotaCevabi['onRota'] = {
  id: 10, tanim: 'ORN gövde', malzeme: { id: 7, kod: 'ORN-PRC-1001', ad: null }, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, seviye: 0,
  balonNo: null, miktar: null, teminTipi: 'uretim', sertifikalar: [], notlar: null, durum: 'taslak', surum: 2, guncelleme: '2026-11-30T05:00:00.000Z',
  guncelleyen: 'Örnek Mühendis', onay: null, onaylayan: null,
  ozet: {
    operasyon: 1, torna: 1, freze: 0, besEksen: 0, dis: { sayi: 0, islemler: [] }, isilIslem: [], yuzeyKaplama: [], yeniAparat: 0, yeniTakim: 0, yeniNc: null,
    olcumAleti: 0, bilinmiyor: 0, ayarDk: '30', birimDk: '8', sureEksik: 0, makineler: [], standartlar: [],
  },
  operasyonlar: [
    { opNo: 10, sinif: 'torna', operasyonTipi: { id: 1, kod: 'TRN', ad: 'CNC torna' }, tanim: 'ORN eski torna', disIslem: null, disTur: null, standart: null,
      istasyon: { id: 1, kod: 'ORN-IST-1', ad: 'Torna hücresi' }, makineler: [], aparat: null, takim: null, takimNotu: null, olcumAleti: null, ayarDk: '30', birimDk: '8',
      ncGerekir: true, onayliNc: null, onerilenAyarDk: null, onerilenBirimDk: null },
  ],
};
const BENZER: BenzerParcalarCevabi = {
  durum: 'tamam', rotaGorunur: true, kaynak: { malzeme: { id: 7, kod: 'ORN-PRC-1001', ad: null }, olcu: null },
  adaylar: [{
    malzeme: { id: 11, kod: 'ORN-PRC-11', ad: null }, benzerlik: 0.9, ayniModel: false, kaba: false, nedenler: [], olcu: { aMm: 120, bMm: 40, cMm: 40, donel: true },
    rota: { harf: 'A', adimSayisi: 2 }, olculenBirimDk: 5,
    operasyonlar: [
      { opNo: 10, operasyonTipi: { id: 2, kod: 'FRZ', ad: 'CNC freze', grup: 'TAL', aktif: true }, tanim: 'ORN benzer freze', disarida: false, istasyonId: 2, makineIdleri: [21], dusenMakine: 0, olculenBirimDk: 5 },
      { opNo: 20, operasyonTipi: { id: 4, kod: 'SRT', ad: 'Sertleştirme', grup: 'ISL', aktif: true }, tanim: 'ORN benzer sertleştirme', disarida: true, istasyonId: null, makineIdleri: [], dusenMakine: 0, olculenBirimDk: null },
    ],
  }],
};

// 4406: kural önerisi; biçim sunucu cevabından (oneri.test.ts).
const ONERI: OperasyonOnerileriCevabi = {
  sekil: 'model-yok', kuralSayisi: 2, degerlendirilmeyen: 1, bakilmayanlar: [{ neden: 'sekil', sayi: 1 }],
  oneriler: [
    { kuralId: 1, sira: 10, tanim: 'CNC torna', neden: 'Şartname notunda "ORN"', operasyonTipi: { id: 1, kod: 'TRN', ad: 'CNC torna', grup: 'TAL', varsayilanIstasyonId: 1 } },
    { kuralId: 2, sira: 20, tanim: 'ORN sertleştirme', neden: 'Sertifika gereksinimi: FAI (AS9102)', operasyonTipi: { id: 4, kod: 'SRT', ad: 'Sertleştirme', grup: 'ISL', varsayilanIstasyonId: 1 } },
  ],
};

// 4407: süre önerisi; biçim sunucu cevabından (sure-onerisi.test.ts).
const SURE: SureOnerileriCevabi = {
  benzer: 'tamam', adaySayisi: 1, tahmin: null,
  satirlar: [{ sira: 0, operasyonTipiId: 1, neden: null, ayar: null,
    birim: { dk: 4.5, olcumAdedi: 5, azOlcum: false, kaynaklar: [{ malzeme: { id: 11, kod: 'ORN-PRC-11', ad: null }, benzerlik: 0.9, opNo: 10, olcumDk: 4.5, olcumAdedi: 5 }] } }],
};

// 4409: takım önerisi; biçim takim-onerisi.test.ts cevabından.
const TAKIM: TakimOnerileriCevabi = {
  sekil: 'tamam', olcusuzKart: 0,
  gereksinimler: [{ tur: 'matkap', capMm: 8, derinlikMm: 20, gecis: false, ldOrani: 2.5, disAdayi: null, adet: 1, gosterilmeyen: 0,
    takimlar: [{ kod: 'ORN-MTK-8', ad: 'ORN matkap', capMm: 8, farkMm: 0, raf: 2, grupYazili: true, bilenmisOlabilir: false, kesme: [] }] }],
};

const istenen: string[] = [];
const govdeler: unknown[] = [];
function cizdir(onRota: OnRotaCevabi['onRota'] | null = null, liste: OnRotaListeCevabi['onRotalar'] = []) {
  istenen.length = 0;
  govdeler.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    istenen.push(`${istek?.method ?? 'GET'} ${yol}`);
    if (istek?.method === 'POST') { govdeler.push(JSON.parse(String(istek.body))); return new Response(JSON.stringify({ id: 10, surum: 3 }), { status: 200 }); }
    if (yol.startsWith('/proses/takim-onerileri')) return new Response(JSON.stringify(TAKIM), { status: 200 });
    if (yol.startsWith('/proses/sure-onerileri')) return new Response(JSON.stringify(SURE), { status: 200 });
    if (yol.startsWith('/proses/operasyon-onerileri')) return new Response(JSON.stringify(ONERI), { status: 200 });
    if (yol === '/proses/on-rota-secenekleri') return new Response(JSON.stringify(SECENEKLER), { status: 200 });
    if (yol === '/proses/benzer-parcalar?malzemeNo=7') return new Response(JSON.stringify(BENZER), { status: 200 });
    return new Response(JSON.stringify({ kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }), { status: 404 });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici>
      <MemoryRouter><OnRotaFormu onRota={onRota} liste={liste} kapat={() => undefined} kaydedildi={() => undefined} /></MemoryRouter>
    </BildirimSaglayici></QueryClientProvider>,
  );
}
const op = async () => screen.findByRole('group', { name: 'OP 10' });
const tipSec = async (id: string) => { fireEvent.change(within(await op()).getByLabelText(/Operasyon tipi/), { target: { value: id } }); };
const istasyon = async () => (within(await op()).getByRole('combobox', { name: 'İstasyon' }) as HTMLSelectElement).value;
const makineler = async () => within(await op()).queryAllByRole('checkbox').map((k) => k.parentElement?.textContent ?? '');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Ön rota formu: tip seçilince istasyon (4313-8)', () => {
  it('boş istasyon tipin varsayılanıyla dolar ve makineler o istasyona süzülür; kendiliğinden dolan tip değişince yenilenir, varsayılansız tipte boşalır', async () => {
    cizdir();
    await tipSec('1');
    expect(await istasyon()).toBe('1');
    expect(await makineler()).toEqual(['ORN-T1 · Torna 1']);
    await tipSec('2');
    expect(await istasyon()).toBe('2');
    await tipSec('3');
    expect(await istasyon()).toBe('');
  });

  it('elle seçilen istasyon tip değişince korunur', async () => {
    cizdir();
    await tipSec('1');
    fireEvent.change(within(await op()).getByRole('combobox', { name: 'İstasyon' }), { target: { value: '2' } });
    await tipSec('1');
    expect(await istasyon()).toBe('2');
  });

  it('istasyon boş ama makine seçiliyse (Makineden) doldurulmaz', async () => {
    cizdir();
    fireEvent.click(within(await op()).getByRole('checkbox', { name: 'ORN-F1 · Freze 1' }));
    await tipSec('1');
    expect(await istasyon()).toBe('');
    expect((within(await op()).getByRole('checkbox', { name: 'ORN-F1 · Freze 1' }) as HTMLInputElement).checked).toBe(true);
  });

  it('dışarıda yapılan tipte istasyon sorulmaz; varsayılanı seçeneklerde olmayan tipte istasyon boş kalır', async () => {
    cizdir();
    await tipSec('4');
    expect(within(await op()).queryByRole('combobox', { name: 'İstasyon' })).toBeNull();
    expect((within(await op()).getByRole('combobox', { name: 'Yer' }) as HTMLSelectElement).value).toBe('dis');
    await tipSec('5');
    fireEvent.change(within(await op()).getByRole('combobox', { name: 'Yer' }), { target: { value: 'ic' } });
    expect(await istasyon()).toBe('');
  });
});

describe('Ön rota formu: benzer parçadan başla (4405)', () => {
  it('parça kartı yokken düğme pasif ve ipucu', async () => {
    cizdir();
    await op();
    expect((screen.getByRole('button', { name: 'Benzer parçadan başla' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Önce parça kartı seçin; benzerlik kartın 3B modelinden bulunur.')).toBeTruthy();
  });

  it('operasyon varken onay: Vazgeç değiştirmez; Değiştir operasyonları benzer rotayla değiştirir, istasyon gelir, dış adım dışarıda', async () => {
    cizdir(ON_ROTA);
    await op();
    fireEvent.click(screen.getByRole('button', { name: 'Benzer parçadan başla' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-PRC-11 operasyonlarını al' }));
    expect(await screen.findByText(/Mevcut 1 operasyon, ORN-PRC-11 rotasının 2 adımıyla değişir/)).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Operasyonlar değişsin mi?' })).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Benzer parçalar · ORN-PRC-1001' })).getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    expect(screen.queryByRole('group', { name: 'OP 20' })).toBeNull();
    expect(within(await op()).getByDisplayValue('ORN eski torna')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Benzer parçadan başla' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-PRC-11 operasyonlarını al' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştir' }));
    const op20 = await screen.findByRole('group', { name: 'OP 20' });
    expect(within(await op()).getByDisplayValue('ORN benzer freze')).toBeTruthy();
    expect(await istasyon()).toBe('2');
    expect((within(op20).getByRole('combobox', { name: 'Yer' }) as HTMLSelectElement).value).toBe('dis');
    expect(screen.queryByDisplayValue('ORN eski torna')).toBeNull();
    expect(screen.getByText('ORN-PRC-11 rotasından 2 operasyon alındı; süreleri girip kaydedin.')).toBeTruthy();
  });
});

describe('Ön rota formu: kurallardan öner (4406)', () => {
  it('kartsız yeni formda boş ilk satır önerilerle yer değiştirir; istasyon tipten gelir, istek yalnız okuma', async () => {
    cizdir();
    await op();
    fireEvent.click(screen.getByRole('button', { name: 'Kurallardan öner' }));
    const p = within(await screen.findByRole('dialog', { name: 'Önerilen operasyonlar · yeni parça' }));
    await p.findByText('Sertifika gereksinimi: FAI (AS9102)');
    expect(p.queryAllByText('Zaten var')).toHaveLength(0);
    fireEvent.click(p.getByRole('button', { name: '2 operasyonu ekle' }));
    const op20 = await screen.findByRole('group', { name: 'OP 20' });
    expect(within(await op()).getByDisplayValue('CNC torna')).toBeTruthy();
    expect(await istasyon()).toBe('1');
    expect(within(op20).getByDisplayValue('ORN sertleştirme')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'OP 30' })).toBeNull();
    expect(screen.getByText('2 operasyon eklendi. Süreleri girip kaydedin.')).toBeTruthy();
    expect(istenen.filter((x) => x.includes('operasyon-onerileri'))).toEqual(['GET /proses/operasyon-onerileri']);
    expect(istenen.every((x) => x.startsWith('GET '))).toBe(true);
  });

  it('kartlı formda var olan tip "Zaten var" ve seçili gelmez; yalnız seçilen sona eklenir, sorgu kartı taşır', async () => {
    cizdir(ON_ROTA);
    await op();
    fireEvent.click(screen.getByRole('button', { name: 'Kurallardan öner' }));
    const p = within(await screen.findByRole('dialog', { name: 'Önerilen operasyonlar · ORN-PRC-1001' }));
    await p.findByText('Zaten var');
    expect((p.getByRole('checkbox', { name: 'TRN · CNC torna ekle' }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(p.getByRole('button', { name: '1 operasyonu ekle' }));
    const op20 = await screen.findByRole('group', { name: 'OP 20' });
    expect(within(await op()).getByDisplayValue('ORN eski torna')).toBeTruthy();
    expect(within(op20).getByDisplayValue('ORN sertleştirme')).toBeTruthy();
    expect(istenen).toContain('GET /proses/operasyon-onerileri?malzemeNo=7');
  });
});

describe('Ön rota formu: süre öner (4407)', () => {
  const BOS_SURE: OnRotaCevabi['onRota'] = { ...ON_ROTA, operasyonlar: ON_ROTA.operasyonlar.map((o) => ({ ...o, birimDk: null })) };
  const pencere = async () => within(await screen.findByRole('dialog', { name: 'Süre önerisi · ORN-PRC-1001' }));

  it('kartsız formda düğme pasif', async () => {
    cizdir();
    await op();
    expect((screen.getByRole('button', { name: 'Süre öner' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('T6: uygula -> birim elle 5 -> kaydet gövdesinde birimDk 5, onerilenBirimDk öneri; elle ayar korunur', async () => {
    cizdir(BOS_SURE);
    await op();
    fireEvent.click(screen.getByRole('button', { name: 'Süre öner' }));
    const p = await pencere();
    await p.findByText('Parça toplamı');
    expect(istenen).toContain('GET /proses/sure-onerileri?malzemeNo=7&tip=1');
    fireEvent.click(p.getByRole('button', { name: '1 süreyi uygula' }));
    expect((within(await op()).getByLabelText(/Birim \(dk\/adet\)/) as HTMLInputElement).value).toBe('4,5');
    expect(screen.getByText('1 operasyonda 1 süre uygulandı; kaydetmeden yazılmaz.')).toBeTruthy();
    fireEvent.change(within(await op()).getByLabelText(/Birim \(dk\/adet\)/), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(govdeler).toHaveLength(1); });
    const g = govdeler[0] as { operasyonlar: { ayarDk: number | null; birimDk: number | null; onerilenAyarDk: number | null; onerilenBirimDk: number | null }[] };
    expect(g.operasyonlar.map((o) => [o.ayarDk, o.birimDk, o.onerilenAyarDk, o.onerilenBirimDk])).toEqual([[30, 5, null, 4.5]]);
  });

  it('T6: uygulamadan Kapat formu değiştirmez, kayıt isteği atılmaz', async () => {
    cizdir(BOS_SURE);
    await op();
    fireEvent.click(screen.getByRole('button', { name: 'Süre öner' }));
    const p = await pencere();
    await p.findByText('Parça toplamı');
    fireEvent.click(p.getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    expect(screen.queryByRole('dialog', { name: 'Süre önerisi · ORN-PRC-1001' })).toBeNull();
    expect((within(await op()).getByLabelText(/Birim \(dk\/adet\)/) as HTMLInputElement).value).toBe('');
    expect(istenen.some((x) => x.startsWith('POST '))).toBe(false);
  });
});

describe('Ön rota formu: takım öner (4409)', () => {
  it('seçilen takım formun takım durumuna ve notuna yazılır, Kaydet gövdesinde gider; kartsız formda düğme pasif', async () => {
    cizdir({ ...ON_ROTA, operasyonlar: ON_ROTA.operasyonlar.map((o) => ({ ...o, takim: null, takimNotu: null })) });
    await op();
    fireEvent.click(screen.getByRole('button', { name: 'Takım öner' }));
    const p = within(await screen.findByRole('dialog', { name: 'Takım önerisi · ORN-PRC-1001' }));
    fireEvent.click(await p.findByRole('checkbox', { name: 'ORN-MTK-8 · Ø8 seç' }));
    fireEvent.click(p.getByRole('button', { name: 'Takım notuna yaz' }));
    expect(screen.getByText('OP 10 takım notu yazıldı; kaydetmeden saklanmaz.')).toBeTruthy();
    expect(govdeler).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(govdeler).toHaveLength(1); });
    expect(govdeler[0]).toMatchObject({ operasyonlar: [{ opNo: 10, takim: 'mevcut', takimNotu: 'ORN-MTK-8 Ø8' }] });
    cleanup();
    cizdir();
    await op();
    expect((screen.getByRole('button', { name: 'Takım öner' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Ön rota formu: aynı parçanın açık ön rotası (4967)', () => {
  const satir = (id: number, malzemeId: number, durum: 'taslak' | 'onayli' | 'aktarildi') =>
    ({ ...ON_ROTA, id, tanim: `ORN kayıt ${String(id)}`, malzeme: { id: malzemeId, kod: 'ORN-PRC-1001', ad: null }, durum });
  it('aktarılmamış öteki kayıtlar bağlantıyla uyarılır; kendisi, aktarılan ve başka parça sayılmaz; kayıt engellenmez', async () => {
    cizdir(ON_ROTA, [satir(10, 7, 'taslak'), satir(11, 7, 'onayli'), satir(12, 7, 'aktarildi'), satir(13, 8, 'taslak')]);
    await op();
    const uyari = within(screen.getByRole('status'));
    expect(uyari.getAllByRole('link').map((x) => [x.textContent, x.getAttribute('href')])).toEqual([['ORN kayıt 11 (onaylı)', '/proses/on-rota?id=11']]);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(govdeler).toHaveLength(1); });
  });
  it('öteki açık kayıt yoksa uyarı yok', async () => {
    cizdir(ON_ROTA, [satir(10, 7, 'taslak'), satir(12, 7, 'aktarildi')]);
    await op();
    expect(screen.queryByText(/aktarılmamış/)).toBeNull();
  });
});
