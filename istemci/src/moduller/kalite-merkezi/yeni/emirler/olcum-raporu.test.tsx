import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmFaiCevabi, KmOlcumRaporuCevabi, KmRaporSatiri, KmUygunlukCevabi } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { MUAYENECI, OKUYAN, kmAc, type TestKullanicisi } from '../test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const satir = (no: number, ek: Partial<KmRaporSatiri> = {}): KmRaporSatiri => ({
  balonId: 100 + no, no, resim: 'Mil resmi', revizyon: 'B', nominal: `Ø${String(no * 10)}`, alt: '9.95', ust: '10.05', kritik: false, kaldirildi: false, adet: 1, enAz: '10.01', enCok: '10.01', oncekiDisi: 0,
  son: { deger: '10.01', nitel: null, uygun: true, kisi: 'Deneme Operatör', zaman: '2026-12-04T06:40:00.000Z', alet: 'ORN-KMP-03' }, ...ek,
});
const BELGE = { id: 5, no: 'OR-2026-0005', kisi: 'Deneme Kaliteci', zaman: '2026-12-05T06:40:00.000Z', neden: null, bekleyen: [] };
const cevap = (ek: Partial<KmOlcumRaporuCevabi> = {}, satirlar = [satir(1, { adet: 3, enAz: '9.99', enCok: '10.2', oncekiDisi: 1 }), satir(2, { son: null, adet: 0, enAz: null, enCok: null })]): KmOlcumRaporuCevabi => ({
  rapor: { emirNo: 'UE-1', emirAdedi: 10, parcaNo: 'P-1', parcaAd: 'Deneme Mil', satirlar, olculmemis: 1, sinirDisi: 0, oncekiDisi: satirlar.filter((s) => s.oncekiDisi > 0).length, yanlisYazim: 1 },
  bekleyen: [], kip: 'sor', damga: 'd1', ayriKollar: [], ustEmir: null, belgeler: [], ...ek,
});
const EMIRLER = [
  { kimlik: 'ue-1', no: 'UE-1', tip: 'İş emri' as const, acik: true, malzemeNo: null, parcaNo: 'P-1', parcaAdi: 'Deneme Mil', miktar: 10, termin: null, firmaId: null, firmaAd: null },
  { kimlik: 'sa-3', no: 'SP-3', tip: 'Satınalma siparişi' as const, acik: true, malzemeNo: null, parcaNo: null, parcaAdi: null, miktar: null, termin: null, firmaId: 7, firmaAd: 'Deneme Tedarik' },
];

async function ac(ilk: KmOlcumRaporuCevabi, k: TestKullanicisi = MUAYENECI, yazim?: () => Response) {
  let rapor = ilk;
  const giden: unknown[] = [];
  kmAc('is-emirleri', k, {}, { emirler: EMIRLER, uc: (yontem, yol, govde) => {
    if (yol !== '/kalite-merkezi/belge-kaydi/olcum-raporu/1') return null;
    if (yontem === 'GET') return new Response(JSON.stringify(rapor), { status: 200 });
    giden.push(govde);
    if (yazim) return yazim();
    rapor = { ...rapor, belgeler: [BELGE, ...rapor.belgeler] };
    return new Response(JSON.stringify({ belge: BELGE }), { status: 200 });
  } });
  fireEvent.click(await screen.findByText('UE-1'));
  fireEvent.click(await screen.findByRole('button', { name: 'Ölçüm raporu' }));
  const panel = await screen.findByRole('dialog', { name: 'Ölçüm raporu · UE-1' });
  return { panel, giden, degis: (r: KmOlcumRaporuCevabi) => { rapor = r; } };
}
const dugme = (panel: HTMLElement) => within(panel).findByRole<HTMLButtonElement>('button', { name: 'Raporu çıkar' });

describe('Ölçüm raporu (4877 D4a)', () => {
  it('ölçülen, aralık ve ölçülmeyen balon görünür; rapor görülen hâlin damgasıyla çıkar ve saklanan dosyaya bağlanır', async () => {
    const { panel, giden } = await ac(cevap());
    const tablo = await within(panel).findByRole('table', { name: 'Rapordaki ölçüler' });
    expect(within(tablo).getByText('10,01')).toBeTruthy();
    expect(within(tablo).getByText('3 ölçüm: 9,99 – 10,2')).toBeTruthy();
    expect(within(tablo).getByText('Ölçülmedi')).toBeTruthy();
    expect(within(tablo).getByText('Önceki 1 ölçüm sınır dışı')).toBeTruthy();
    expect(within(panel).getAllByText('Mil resmi, Rev B')).toHaveLength(1);
    expect(within(panel).queryByRole('textbox')).toBeNull();
    const d = await dugme(panel);
    fireEvent.click(d); fireEvent.click(d);
    const cikan = await within(panel).findByRole('table', { name: 'Çıkmış raporlar' });
    expect(cikan.compareDocumentPosition(within(panel).getByRole('table', { name: 'Rapordaki ölçüler' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(cikan).getByRole('link', { name: BELGE.no }).getAttribute('href')).toBe('/api/kalite-merkezi/belge-kaydi/5/pdf');
    expect(within(panel).getByText('Rapor çıktı')).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Raporu çıkar' })).toBeNull();
    expect(giden).toEqual([{ damga: 'd1' }]);
  });

  it('karar bekleyen varken neden istenir ve gönderilir; Durdurur kipinde düğme kapalı, Uyarır kipinde neden sorulmaz', async () => {
    const bekleyen = ['Op 20: 2 parça kalite kararı bekliyor'];
    const sor = await ac(cevap({ bekleyen }));
    expect(await within(sor.panel).findByText(bekleyen[0]!)).toBeTruthy();
    expect((await dugme(sor.panel)).disabled).toBe(true);
    fireEvent.change(within(sor.panel).getByRole('textbox', { name: /Çıkarma nedeni/ }), { target: { value: ' Müşteri istedi ' } });
    fireEvent.click(await dugme(sor.panel));
    await waitFor(() => { expect(sor.giden).toEqual([{ damga: 'd1', neden: 'Müşteri istedi' }]); });
    cleanup();
    const dur = await ac(cevap({ bekleyen, kip: 'durdur' }));
    expect((await dugme(dur.panel)).disabled).toBe(true);
    expect(within(dur.panel).queryByRole('textbox')).toBeNull();
    expect(within(dur.panel).getByText('Karar bekleyenler bitmeden belge çıkarılamaz.')).toBeTruthy();
    cleanup();
    const gec = await ac(cevap({ bekleyen, kip: 'gec' }));
    expect((await dugme(gec.panel)).disabled).toBe(false);
    expect(within(gec.panel).queryByRole('textbox')).toBeNull();
  });

  it('arada ölçüm değiştiyse sunucunun iletisi görünür, rapor yeniden okunur ve yazılan neden kalır', async () => {
    const a = await ac(cevap({ bekleyen: ['1 numune karar bekliyor'] }), MUAYENECI, () => {
      a.degis(cevap({ damga: 'd2', bekleyen: ['2 numune karar bekliyor'] }));
      return new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'Rapor yenilendi' }), { status: 409 });
    });
    fireEvent.change(await within(a.panel).findByRole('textbox', { name: /Çıkarma nedeni/ }), { target: { value: 'Neden' } });
    fireEvent.click(await dugme(a.panel));
    expect(await within(a.panel).findByText('Rapor yenilendi')).toBeTruthy();
    expect(await within(a.panel).findByText('2 numune karar bekliyor')).toBeTruthy();
    expect(within(a.panel).getByRole<HTMLTextAreaElement>('textbox').value).toBe('Neden');
  });

  it('ölçüm yokken düğme kapalı; resim yokken yol gösterilir; okuyan çıkaramaz; satın alma siparişinde düğme yok', async () => {
    const bos = await ac(cevap({}, [satir(1, { son: null, adet: 0 })]));
    expect((await dugme(bos.panel)).disabled).toBe(true);
    cleanup();
    const resimsiz = await ac(cevap({}, []));
    expect(await within(resimsiz.panel).findByText(/balonlanmış resmi yok/)).toBeTruthy();
    expect(within(resimsiz.panel).queryByRole('button', { name: 'Raporu çıkar' })).toBeNull();
    cleanup();
    const okuyan = await ac(cevap({ belgeler: [BELGE] }), OKUYAN);
    expect(await within(okuyan.panel).findByRole('link', { name: BELGE.no })).toBeTruthy();
    expect(within(okuyan.panel).queryByRole('button', { name: 'Raporu çıkar' })).toBeNull();
    cleanup();
    kmAc('is-emirleri', MUAYENECI, {}, { emirler: EMIRLER });
    fireEvent.click(await screen.findByText('SP-3'));
    expect(await screen.findByRole('button', { name: 'Uygunsuzluk bildir' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ölçüm raporu' })).toBeNull();
  });

  it('resimden kaldırılmış ölçü ve ayrı raporlanan kol söylenir; yoksa satırları çıkmaz', async () => {
    const { panel } = await ac(cevap({ ayriKollar: ['UE-1-2', 'UE-1-3'], ustEmir: 'UE-0' }, [satir(1, { kaldirildi: true }), satir(2)]));
    expect(await within(panel).findByText('UE-1-2, UE-1-3')).toBeTruthy();
    expect(within(panel).getByText('UE-0 raporunda')).toBeTruthy();
    expect(within(panel).getAllByText('Resimden kaldırıldı')).toHaveLength(1);
    cleanup();
    const bos = await ac(cevap());
    await within(bos.panel).findByRole('table', { name: 'Rapordaki ölçüler' });
    expect(within(bos.panel).queryByText('Ayrı raporlanan kollar')).toBeNull();
  });
});

describe('İlk parça raporu, FAI (4877 D4a)', () => {
  const fai = (ek: Partial<KmFaiCevabi> = {}, son = true): KmFaiCevabi => ({
    icerik: {
      rapor: { ...cevap({}, [satir(1), satir(2, { son: null, adet: 0 })].map((s) => (son ? s : { ...s, son: null }))).rapor, yanlisYazim: 0 },
      kurum: 'ORN', musteri: null, siparisNo: 'SP-9', lotlar: [], lotsuzMalzeme: 0, ncrler: ['NCR-1'], belgeler: [{ tur: 'Test raporu', no: 'TR-1', gecerlilik: null, parcadan: true }],
      malzemeler: [{ kod: 'H-1', ad: 'Çubuk', lotNo: 'L-1', partiNo: null, dokumNo: 'D-1', sertifikaNo: 'SRT-1', belgeler: [] }], ozelProsesler: [{ opNo: 40, ad: 'Kaplama', firma: 'Deneme Kaplama', siparisNo: 'FS-1' }],
      eksikler: ['Form 1: üretim lotu yok'],
    },
    bekleyen: [], kip: 'sor', damga: 'f1', belgeler: [], ...ek,
  });
  async function acFai(v: KmFaiCevabi, k: TestKullanicisi = MUAYENECI, NEDENLI: Record<string, KmFaiCevabi> = {}) {
    const giden: unknown[] = [];
    kmAc('is-emirleri', k, {}, { emirler: EMIRLER, uc: (yontem, yol, govde) => {
      const [on, soru = ''] = yol.split('?');
      if (on !== '/kalite-merkezi/belge-kaydi/fai/1') return null;
      if (yontem === 'GET') return new Response(JSON.stringify(NEDENLI[soru] ?? v), { status: 200 });
      giden.push(govde);
      return new Response(JSON.stringify({ belge: BELGE }), { status: 200 });
    } });
    fireEvent.click(await screen.findByText('UE-1'));
    fireEvent.click(await screen.findByRole('button', { name: 'İlk parça raporu' }));
    return { panel: await screen.findByRole('dialog', { name: 'İlk parça raporu (FAI) · UE-1' }), giden };
  }

  it('eksikler sayılır; neden seçilmeden çıkmaz, seçilen neden ve kapsam görülen hâlin damgasıyla gider', async () => {
    const { panel, giden } = await acFai(fai());
    const d = await dugme(panel);
    expect(within(panel).getByText('Formlarda 1 eksik ya da uygunsuzluk var; Form 1\'e "FAI tamamlanmadı" yazılır')).toBeTruthy();
    expect(within(panel).getByText('Form 1: üretim lotu yok')).toBeTruthy();
    const f2 = within(panel).getByRole('table', { name: 'Form 2' });
    for (const m of ['H-1 Çubuk', 'L-1, Döküm D-1', 'Op 40 Kaplama', 'Deneme Kaplama, FS-1', 'TR-1']) expect(within(f2).getByText(m)).toBeTruthy();
    expect(d.disabled).toBe(true);
    expect(within(panel).getByText('İlk parça muayenesinin nedenini seçin.')).toBeTruthy();
    fireEvent.change(within(panel).getByLabelText(/Muayene nedeni/), { target: { value: 'tasarim' } });
    fireEvent.change(within(panel).getByLabelText('Kapsam'), { target: { value: 'kismi' } });
    expect(within(panel).getByText('Formlarda 1 eksik ya da uygunsuzluk var')).toBeTruthy();
    await waitFor(() => { expect(d.disabled).toBe(false); });
    fireEvent.click(d);
    await within(panel).findByText('Rapor çıktı');
    expect(giden).toEqual([{ damga: 'f1', faiNedeni: 'tasarim', kapsam: 'kismi' }]);
    expect(within(panel).queryByLabelText('Kapsam')).toBeNull();
  });

  it('neden seçilince o nedenin içeriği okunur; son onayda ölçü yoksa çıkmaz ama neden geri değiştirilebilir', async () => {
    const { panel, giden } = await acFai(fai(), MUAYENECI, { 'faiNedeni=takim': fai({ damga: 'f-takim' }, false), 'faiNedeni=proses': fai({ damga: 'f-proses' }) });
    const d = await dugme(panel);
    const sec = (v: string) => { fireEvent.change(within(panel).getByLabelText(/Muayene nedeni/), { target: { value: v } }); };
    sec('takim');
    await within(panel).findByText('Onaylanmış ilk parçanın ölçümü yok; rapor çıkarılamaz.');
    expect(d.disabled).toBe(true);
    sec('proses');
    await waitFor(() => { expect(d.disabled).toBe(false); });
    fireEvent.click(d);
    await waitFor(() => { expect(giden).toEqual([{ damga: 'f-proses', faiNedeni: 'proses', kapsam: 'tam' }]); });
  });

  it('onaylı ilk parça ölçümü yoksa ve yetkisi olmayana seçim gösterilmez, düğme çıkarmaz', async () => {
    const { panel } = await acFai(fai({}, false));
    expect((await dugme(panel)).disabled).toBe(true);
    expect(within(panel).getByText('Onaylanmış ilk parçanın ölçümü yok; rapor çıkarılamaz.')).toBeTruthy();
    expect(within(panel).queryByLabelText('Kapsam')).toBeNull();
    cleanup();
    const okur = await acFai(fai(), OKUYAN);
    await within(okur.panel).findByRole('table', { name: 'Form 3' });
    expect(within(okur.panel).queryByLabelText('Kapsam')).toBeNull();
    expect(within(okur.panel).queryByRole('button', { name: 'Raporu çıkar' })).toBeNull();
  });
});

describe('Uygunluk belgesi (4877 D4a)', () => {
  const sevk = (kalemId: number, ek: object = {}) => ({ kalemId, tarih: '2026-12-10', adet: '4', musteri: 'Deneme Müşteri', siparisNo: 'SP-9', irsaliyeNo: `IRS-${String(kalemId)}`, ...ek });
  const belge = (sevkler = [sevk(1), sevk(2, { irsaliyeNo: null })]): KmUygunlukCevabi => ({
    icerik: { emirNo: 'UE-1', parcaNo: 'P-1', parcaAd: 'Deneme Mil', revizyon: 'B', kurum: 'ORN', lotlar: ['L-1'], sevkler, sapmalar: ['NCR-1: Tamir'], raporlar: ['OR-1'], eksikler: [] },
    bekleyen: [], kip: 'sor', damga: 'u1', belgeler: [],
  });
  async function acUygunluk(ilk: KmUygunlukCevabi, yazim?: () => Response) {
    let v = ilk;
    const giden: unknown[] = [];
    kmAc('is-emirleri', MUAYENECI, {}, { emirler: EMIRLER, uc: (yontem, yol, govde) => {
      if (yol !== '/kalite-merkezi/belge-kaydi/uygunluk/1') return null;
      if (yontem === 'GET') return new Response(JSON.stringify(v), { status: 200 });
      giden.push(govde);
      if (yazim) return yazim();
      return new Response(JSON.stringify({ belge: BELGE }), { status: 200 });
    } });
    fireEvent.click(await screen.findByText('UE-1'));
    fireEvent.click(await screen.findByRole('button', { name: 'Uygunluk belgesi' }));
    const panel = await screen.findByRole('dialog', { name: 'Uygunluk belgesi · UE-1' });
    return { panel, giden, degis: (y: KmUygunlukCevabi) => { v = y; }, d: await within(panel).findByRole<HTMLButtonElement>('button', { name: 'Belgeyi çıkar' }) };
  }

  it('sevk seçilip beyan onaylanmadan çıkmaz; irsaliyesiz sevk eksik sayılır; sapma beyanda yazar', async () => {
    const { panel, giden, d } = await acUygunluk(belge());
    expect(within(panel).getByText('Belgenin çıkacağı sevki seçin.')).toBeTruthy();
    expect(within(panel).getByText('Onaylı sapma: NCR-1: Tamir.')).toBeTruthy();
    fireEvent.change(within(panel).getByLabelText(/Sevk/), { target: { value: '2' } });
    expect(within(panel).getByText('Sevkin irsaliye numarası yok')).toBeTruthy();
    expect(within(panel).getByText('Beyanı okuyup onaylayın.')).toBeTruthy();
    expect(d.disabled).toBe(true);
    fireEvent.click(within(panel).getByRole('checkbox'));
    await waitFor(() => { expect(d.disabled).toBe(false); });
    fireEvent.click(d);
    await within(panel).findByText('Belge çıktı');
    expect(giden).toEqual([{ damga: 'u1', kalemId: 2, beyan: true }]);
  });

  it('beyan onayı görülen sevke ve metne bağlıdır: sevk değişince ve 409 sonrası sapma yenilenince kutu boşalır, düğme kapanır', async () => {
    const { panel, degis, d } = await acUygunluk(belge(), () => new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'Kayıt değişti.' }), { status: 409 }));
    const kutu = () => within(panel).getByRole<HTMLInputElement>('checkbox');
    const sec = (v: string) => { fireEvent.change(within(panel).getByLabelText(/^Sevk/), { target: { value: v } }); };
    sec('1');
    fireEvent.click(kutu());
    await waitFor(() => { expect(d.disabled).toBe(false); });
    sec('2');
    expect([kutu().checked, d.disabled]).toEqual([false, true]);
    fireEvent.click(kutu());
    await waitFor(() => { expect(d.disabled).toBe(false); });
    const yeni = belge();
    degis({ ...yeni, damga: 'u2', icerik: { ...yeni.icerik, sapmalar: ['NCR-1: Tamir', 'NCR-2: Olduğu gibi kullan'] } });
    fireEvent.click(d);
    await within(panel).findByText('Onaylı sapma: NCR-1: Tamir; NCR-2: Olduğu gibi kullan.');
    expect([kutu().checked, d.disabled]).toEqual([false, true]);
    expect(within(panel).getByText('Kayıt değişti.')).toBeTruthy();
  });

  it('çıkmış belge hangi sevke ait olduğunu söyler; o sevk seçilince belgesi olduğu yazar', async () => {
    const { panel } = await acUygunluk({ ...belge(), belgeler: [sevk(1), sevk(2, { adet: '6' }), sevk(9)].map((s, i) => ({ ...BELGE, id: i + 1, no: `UB-${String(i + 1)}`, sevk: s })) });
    const satirlar = within(await within(panel).findByRole('table', { name: 'Çıkmış belgeler' })).getAllByRole('row').slice(1).map((r) => r.textContent ?? '');
    const uyari = (m: string) => satirlar.map((r) => r.includes(m));
    expect([uyari('4 adet, IRS-1'), uyari('Sevk değişti, yeniden çıkarın'), uyari('Sevk iptal edildi')]).toEqual([[true, false, false], [false, true, false], [false, false, true]]);
    const sec = (v: string) => { fireEvent.change(within(panel).getByLabelText(/^Sevk/), { target: { value: v } }); };
    expect(within(panel).queryByText(/Bu sevkin belgesi çıkmış/)).toBeNull();
    sec('1');
    expect(within(panel).getByText('Bu sevkin belgesi çıkmış: UB-1. Yenisi ayrı numara alır.')).toBeTruthy();
  });

  it('tek sevk kendiliğinden seçilir; sevk yoksa neden çıkmadığı yazar', async () => {
    const tek = await acUygunluk(belge([sevk(7)]));
    fireEvent.click(within(tek.panel).getByRole('checkbox'));
    await waitFor(() => { expect(tek.d.disabled).toBe(false); });
    fireEvent.click(tek.d);
    await waitFor(() => { expect(tek.giden).toEqual([{ damga: 'u1', kalemId: 7, beyan: true }]); });
    cleanup();
    const yok = await acUygunluk(belge([]));
    expect(yok.d.disabled).toBe(true);
    expect(within(yok.panel).getByText('Bu emrin sevk kaydı yok; belge sevkiyat işi açılınca çıkar.')).toBeTruthy();
    expect(within(yok.panel).queryByRole('checkbox')).toBeNull();
  });
});
