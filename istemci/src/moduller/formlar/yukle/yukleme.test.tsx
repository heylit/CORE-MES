// @vitest-environment jsdom
// 5680: yükleme tablosunun kaydetme akışı. Karar sunucudadır; burada ne gönderildiği ve cevaptan sonra tabloda ne kaldığı sınanır.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { YonetimBelgesiAyrintisi, YonetimBelgesiSatiri } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import type * as sabitler from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { dosyalariBirak } from './dosya-al.ts';
import { YuklemeSayfasi } from './YuklemeSayfasi.tsx';

const yetki = vi.hoisted(() => ({ liste: [] as string[] }));
vi.mock('../../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => yetki.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => yetki.liste.includes(i)) }),
}));
// Sınır burada küçüktür: 300 satırı çizmek denemeyi makinenin yüküne bağlardı. Asıl sayıyı aynı deneme ayrıca okur.
const SINIR = 12;
type Sabitler = typeof sabitler;
vi.mock('#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts', async (asil) => ({ ...await asil<Sabitler>(), YONETIM_YUKLEME_SATIRI: 12 }));
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const belge = (id: number, ek: Partial<YonetimBelgesiSatiri> = {}): YonetimBelgesiSatiri => ({
  id, numara: `ORN.KAL.FR.10${String(id)}`, ad: `ORN-Kayıt ${String(id)}`, tur: 'form', bolumId: 1, bolum: 'ORN-Kalite', durum: 'yayinda', kisitli: false, revNo: '02', revTarihi: '2026-03-05', yayimlandi: '2026-03-05T09:00:00+03:00',
  gozdenGecirme: null, gozdenGecirmeGecti: false, acik: null, surum: 1, dosya: { surumId: 50, tur: 'docx', es: null }, kagittan: false, sistemFormu: null, ozetler: { yayimlanmis: [], acik: [] }, ...ek,
});
const SECENEKLER = { bolumler: [{ id: 1, kod: 'KAL', ad: 'ORN-Kalite' }], roller: [{ id: 5, ad: 'ORN-Müdür', hepGorur: true }, { id: 6, ad: 'ORN-Operatör', hepGorur: false }] };
const dosya = (ad: string) => {
  const icerik = new TextEncoder().encode(ad);
  const d = new File([icerik], ad);
  Object.defineProperty(d, 'arrayBuffer', { value: () => Promise.resolve(icerik.buffer) });
  return { ad, veri: d as Blob, klasorler: [] as string[] };
};
const formDosyasi = (i: number, rev = ' Rev00') => dosya(`ORN.KAL.FR.${String(i).padStart(3, '0')} Ad ${String(i)}${rev}.docx`);

let istekler: { adres: string; govde: Record<string, unknown>; kimlik: string | undefined }[] = [];
type Cevap = (adres: string, govde: Record<string, unknown>) => Response | Promise<Response> | undefined;
function kur(adres: string, kayitlar: readonly YonetimBelgesiSatiri[], ozel: Cevap = () => undefined, profil: Kullanici['cihazProfili'] = 'tam') {
  istekler = [];
  vi.stubGlobal('fetch', vi.fn(async (tam: string, secenek?: RequestInit) => {
    const yol = tam.replace(/^.*\/api/, '');
    const govde = typeof secenek?.body === 'string' ? JSON.parse(secenek.body) as Record<string, unknown> : {};
    if (secenek?.method === 'POST' && !yol.startsWith('/dosyalar')) istekler.push({ adres: yol, govde, kimlik: (secenek.headers as Record<string, string>)[ISTEK_KIMLIGI_BASLIGI] });
    const o = await ozel(yol, govde);
    if (o !== undefined) return o;
    if (yol === '/yonetim-belgeleri') return json(200, { belgeler: kayitlar, yetki: { hazirlar: true, yayimlar: false }, yayimlayanVar: true, geriCevrilenKodlar: [] });
    if (yol === '/yonetim-belgeleri/secenekler') return json(200, SECENEKLER);
    if (yol === '/yonetim-belgeleri/yukle') return json(200, { durum: 'yururlukte', id: 9, not: null });
    if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  const Yer = () => { const y = useLocation(); return <output data-testid="yer">{y.pathname + y.search}</output>; };
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(['oturum'], { id: 1, ad: 'ORN-Kişi', islemler: [], cihazProfili: profil });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}>
      <Yer /><Routes><Route path="/formlar/yukle" element={<YuklemeSayfasi />} /><Route path="*" element={null} /></Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}
const izgara = () => screen.findByRole('grid', { name: 'Form ve belge bilgileri' });
const SIRA = ['Kontrol', 'Kod', 'Ad', 'Rev', 'Rev tarihi', 'Ne değişti', 'Tür', 'Bölüm', 'Dosya', 'Kim görür', 'Sistemdeki karşılığı'];
const hucre = (satir: number, sutun: string) => screen.getByRole('grid').querySelector<HTMLElement>(`td[data-r="${String(satir - 1)}"][data-c="${String(SIRA.indexOf(sutun))}"]`) as HTMLElement;
const yapistir = (satir: number, sutun: string, metin: string) => {
  fireEvent.pointerDown(hucre(satir, sutun), { button: 0, pointerType: 'mouse' });
  fireEvent.pointerUp(hucre(satir, sutun));
  fireEvent(screen.getByRole('grid'), createEvent.paste(screen.getByRole('grid'), { clipboardData: { getData: () => metin } }));
};
const kaydet = async (n: number) => {
  fireEvent.click(await screen.findByRole('button', { name: `Kaydet (${String(n)})` }));
  const p = await screen.findByRole('dialog', { name: 'Kaydetmeden önce' });
  fireEvent.click(within(p).getByRole('button', { name: `${String(n)} satırı kaydet` }));
};
const yuklenen = () => istekler.filter((i) => i.adres === '/yonetim-belgeleri/yukle');

beforeEach(() => { yetki.liste = ['belge-merkezi.yonetim-oku', 'belge-merkezi.yonetim-yaz']; });
afterEach(() => { cleanup(); dosyalariBirak([]); vi.unstubAllGlobals(); });

describe('dosya yükleme', () => {
  it('yetkisiz ve telefon profili tabloyu açamaz, sunucudan bir şey istemez', async () => {
    yetki.liste = ['belge-merkezi.yonetim-oku'];
    kur('/formlar/yukle', []);
    expect(await screen.findByText('Dosya yükleme yetkiniz yok.')).toBeTruthy();
    cleanup();
    yetki.liste.push('belge-merkezi.yonetim-yaz');
    kur('/formlar/yukle', [], undefined, 'telefon');
    expect(await screen.findByText('Dosya yükleme bilgisayar ve tablettedir.')).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls).toEqual([]);
  });

  it('1, 7: alınmayan dosya nedeniyle yazar, ötekiler tabloya gelir; özet ne olacağını söyler, kaydedilen satır tablodan çıkar', async () => {
    dosyalariBirak([formDosyasi(1), dosya('ORN.KAL.FR.002 Eski.doc'), dosya('ORN.KAL.PR.003 Kural.pdf'), dosya('Notlar.pdf')]);
    kur('/formlar/yukle', [], (a) => (a !== '/yonetim-belgeleri/yukle' ? undefined : json(200, { durum: 'taslak', id: 9, not: null })));
    expect(await screen.findByText('1 dosya alınmadı')).toBeTruthy();
    expect(screen.getByText(/Eski Office biçimi/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydet (2)' }));
    const p = await screen.findByRole('dialog', { name: 'Kaydetmeden önce' });
    expect(p.textContent).toMatch(/2 taslak\..*1 satır düzeltme bekliyor/);
    fireEvent.click(within(p).getByRole('button', { name: '2 satırı kaydet' }));
    expect(await screen.findByText(/2 satır bitti: 2 taslak\. 1 satır düzeltme bekliyor/)).toBeTruthy();
    expect(yuklenen().map((i) => [i.govde['numara'], i.govde['tur'], i.govde['revNo'], i.govde['revTarihi'], i.govde['kisitli']])).toEqual([['ORN.KAL.FR.001', 'form', '00', null, false], ['ORN.KAL.PR.003', 'prosedur', null, null, false]]);
    expect(yuklenen()[0]?.govde['dosyalar']).toEqual([{ ozet: expect.stringMatching(/^[0-9a-f]{64}$/) as string, dosyaAdi: 'ORN.KAL.FR.001 Ad 1 Rev00.docx' }]);
    expect(hucre(1, 'Ad').textContent).toBe('Notlar');
  });

  it('6, 20: bağlantı kopunca yazılmayanlar tabloda kalır; yeniden basınca cevabı kaybolan satır aynı istek kimliğiyle gider', async () => {
    let kopuk = true;
    dosyalariBirak(Array.from({ length: 10 }, (_x, i) => formDosyasi(i + 1)));
    kur('/formlar/yukle', [], (a, g) => {
      if (a !== '/yonetim-belgeleri/yukle' || !kopuk || g['numara'] !== 'ORN.KAL.FR.005') return undefined;
      kopuk = false;
      throw new TypeError('ağ');
    });
    await kaydet(10);
    expect(await screen.findByText(/6 satır tabloda duruyor/)).toBeTruthy();
    expect(yuklenen()).toHaveLength(5);
    await kaydet(6);
    expect(await screen.findByText(/6 satır bitti/)).toBeTruthy();
    const besinci = yuklenen().filter((i) => i.govde['numara'] === 'ORN.KAL.FR.005');
    expect(besinci).toHaveLength(2);
    expect(besinci[0]?.kimlik).toBeTruthy();
    expect(besinci[1]?.kimlik).toBe(besinci[0]?.kimlik);
    expect(new Set(yuklenen().map((i) => i.kimlik)).size).toBe(10);
  });

  it('24: çiftin ikinci dosyası yüklenemezse kayıt isteği gitmez', async () => {
    dosyalariBirak([formDosyasi(1), dosya('ORN.KAL.FR.001 Ad 1 Rev00.pdf')]);
    let kez = 0;
    kur('/formlar/yukle', [], (a) => { if (a === '/dosyalar/eksikler' && ++kez === 2) throw new TypeError('ağ'); return undefined; });
    await kaydet(1);
    expect(await screen.findByText(/1 satır tabloda duruyor/)).toBeTruthy();
    expect(yuklenen()).toEqual([]);
    await kaydet(1);
    await waitFor(() => expect(yuklenen().map((i) => (i.govde['dosyalar'] as unknown[]).length)).toEqual([2]));
  });

  it('26: sunucunun yazmadığı satır yeni nedeniyle kalır, değişince yeni istek olur; öteki geçer', async () => {
    dosyalariBirak([formDosyasi(1), formDosyasi(2)]);
    kur('/formlar/yukle', [], (a, g) => (a === '/yonetim-belgeleri/yukle' && g['numara'] === 'ORN.KAL.FR.001' ? json(200, { durum: 'yazilmadi', id: null, not: 'Bu kod kullanılıyor; yöneticiye sorun.' }) : undefined));
    await kaydet(2);
    expect(await screen.findByText(/1 satır bitti: 1 yürürlükte\. 1 satır düzeltme bekliyor/)).toBeTruthy();
    expect(hucre(1, 'Kontrol').textContent).toContain('Kaydedilmedi');
    expect((screen.getByRole('button', { name: 'Kaydet (0)' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('32: 300 satırdan fazlası söylenerek dışarıda kalır; kodsuz satırlara sıradaki kod verilir', async () => {
    dosyalariBirak(Array.from({ length: SINIR + 3 }, (_x, i) => formDosyasi(i + 1)));
    kur('/formlar/yukle', []);
    expect(await screen.findByText(/en çok 12 satır alınır; 3 satır alınmadı/)).toBeTruthy();
    expect(screen.getByRole('button', { name: `Kaydet (${String(SINIR)})` })).toBeTruthy();
    expect((await vi.importActual<Sabitler>('#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts')).YONETIM_YUKLEME_SATIRI).toBe(300);
    cleanup();
    dosyalariBirak([{ ...dosya('Sayım formu.docx'), klasorler: ['ORN-Kalite'] }]);
    kur('/formlar/yukle', [belge(7)]);
    fireEvent.click(await screen.findByRole('button', { name: /Kodsuz 1 satıra sıradaki kodu ver/ }));
    await waitFor(() => expect(hucre(1, 'Kod').textContent).toBe('ORN.KAL.FR.108'));
  });

  it('A2: yazılmamış satır varken listeye dönüş sorulur', async () => {
    dosyalariBirak([formDosyasi(1)]);
    kur('/formlar/yukle', []);
    await screen.findByRole('button', { name: 'Kaydet (1)' });
    fireEvent.click(screen.getByRole('button', { name: 'Formlar Merkezi' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByTestId('yer').textContent).toBe('/formlar/yukle');
  });
});

describe('tabloda düzenleme', () => {
  const ayrinti = (b: YonetimBelgesiSatiri): YonetimBelgesiAyrintisi => ({ belge: b, gizlilik: 'ORN-Gizli', gorenRoller: [], kaldirma: null, surumler: [], yetki: { hazirlar: true, yayimlar: false }, yururlugeAlir: null, kaldirir: null, yayimlayanVar: true });
  it('10: değişen bilgi görülen sürümle gider, arada değişen yazılmaz ve öteki geçer', async () => {
    const [a, b] = [belge(1), belge(2)];
    kur('/formlar/yukle?kayit=1,2', [a, b], (yol, g) => (yol === '/yonetim-belgeleri/1' ? json(200, ayrinti({ ...a, surum: 4, ad: 'ORN-Başkası' })) : yol === '/yonetim-belgeleri/2' ? json(200, ayrinti(b))
      : yol === '/yonetim-belgeleri/2/bilgi' ? json(200, ayrinti({ ...b, ad: (g['bilgi'] as { ad: string }).ad, surum: 2 })) : undefined));
    await izgara();
    yapistir(1, 'Ad', 'ORN-Yeni 1\nORN-Yeni 2');
    await kaydet(2);
    expect(await screen.findByText(/1 satır bitti: 1 değişti\. 1 satır düzeltme bekliyor/)).toBeTruthy();
    expect(istekler.map((i) => [i.adres, i.govde['surum']])).toEqual([['/yonetim-belgeleri/2/bilgi', 1]]);
    expect(istekler[0]?.govde['bilgi']).toMatchObject({ numara: 'ORN.KAL.FR.102', ad: 'ORN-Yeni 2', tur: 'form', bolumId: 1, gizlilik: 'ORN-Gizli', kisitli: false, gorenRoller: [], sistemFormu: null });
    expect(hucre(1, 'Kontrol').textContent).toContain('Kaydedilmedi');
  });

  it('30: kilitli hücrelerin üstüne yapıştırınca kilitli olan değişmez, atlanan sayılır', async () => {
    kur('/formlar/yukle?kayit=1', [belge(1)]);
    await izgara();
    expect(within(await izgara()).getAllByRole('columnheader').map((x) => x.textContent).slice(1)).toEqual(SIRA);
    yapistir(1, 'Kod', 'ORN-BASKA\tORN-Yeni ad\t09');
    expect([hucre(1, 'Kod').textContent, hucre(1, 'Ad').textContent, hucre(1, 'Rev').textContent]).toEqual(['ORN.KAL.FR.101', 'ORN-Yeni ad', '02']);
    expect(document.querySelector('.tc-ht-durum')?.textContent).toMatch(/2 hücre/);
  });

  it('33: revizyonu tamamlanan form taslağı kaydedilip yürürlüğe alınır; her adım son sürümle gider', async () => {
    const t = belge(3, { durum: 'taslak', revNo: null, revTarihi: null, yayimlandi: null, acik: { surumId: 60, durum: 'taslak', revNo: null, revTarihi: '2026-06-01', neDegisti: null, dosyaVar: true, ilk: true, eksik: 'Revizyon numarası girin.', geriCevrildi: false } });
    kur('/formlar/yukle?kayit=3', [t], (yol) => (yol === '/yonetim-belgeleri/3' ? json(200, ayrinti(t)) : yol.endsWith('/taslak-kaydet') ? json(200, ayrinti({ ...t, surum: 2 })) : yol.endsWith('/yururluge-al') ? json(200, ayrinti({ ...t, surum: 3 })) : undefined));
    await izgara();
    yapistir(1, 'Rev', '1');
    await kaydet(1);
    expect(await screen.findByText(/1 satır bitti: 1 yürürlükte/)).toBeTruthy();
    expect(istekler.map((i) => [i.adres, i.govde])).toEqual([
      ['/yonetim-belgeleri/3/taslak-kaydet', { surumId: 60, revNo: '01', revTarihi: '2026-06-01', neDegisti: null, dosya: null, surum: 1 }], ['/yonetim-belgeleri/3/yururluge-al', { surumId: 60, kagittan: false, surum: 2 }],
    ]);
  });

  // Kesilen adım: hangi komutun cevabı kaybolursa kaybolsun yeniden Kaydet kalan adımı gönderir.
  for (const [kesilen, adDa, tur, son] of [['taslak-kaydet', false, 'form', 'yururluge-al'], ['taslak-kaydet', true, 'form', 'yururluge-al'], ['bilgi', true, 'form', 'yururluge-al'], ['yururluge-al', true, 'form', 'yururluge-al'], ['taslak-kaydet', true, 'liste', 'onaya-gonder']] as const) {
    it(`20, 33: ${kesilen} yazılıp cevabı kaybolunca (ad ${adDa ? 'da' : 'değil'}, ${tur}) yeniden Kaydet ${son} adımına varır, hiçbir komut yinelenmez`, async () => {
      const acik = { surumId: 60, durum: 'taslak' as 'taslak' | 'onay-bekliyor', revNo: null as string | null, revTarihi: '2026-06-01', neDegisti: null, dosyaVar: true, ilk: true, eksik: null, geriCevrildi: false };
      const kayitlar = [belge(3, { tur, durum: 'taslak', revNo: null, revTarihi: null, yayimlandi: null, acik })];
      let kopuk = true;
      kur('/formlar/yukle?kayit=3', kayitlar, (yol, g) => {
        const b = kayitlar[0] as YonetimBelgesiSatiri;
        if (yol === '/yonetim-belgeleri/3') return json(200, ayrinti(b));
        const komut = yol.startsWith('/yonetim-belgeleri/3/') ? yol.split('/').at(-1) : undefined;
        if (komut === undefined || b.acik === null) return undefined;
        if (g['surum'] !== b.surum) return json(409, { kod: 'CAKISMA', mesaj: 'arada değişti' });
        const yeni = komut === 'bilgi' ? { ad: (g['bilgi'] as { ad: string }).ad } : komut === 'taslak-kaydet' ? { acik: { ...b.acik, revNo: g['revNo'] as string } }
          : komut === 'onaya-gonder' ? { acik: { ...b.acik, durum: 'onay-bekliyor' as const } } : { durum: 'yayinda' as const, acik: null, revNo: b.acik.revNo, revTarihi: b.acik.revTarihi };
        kayitlar[0] = { ...b, ...yeni, surum: b.surum + 1 };
        if (komut === kesilen && kopuk) { kopuk = false; throw new TypeError('ağ'); }
        return json(200, ayrinti(kayitlar[0]));
      });
      await izgara();
      if (adDa) yapistir(1, 'Ad', 'ORN-Yeni');
      yapistir(1, 'Rev', '1');
      await kaydet(1);
      await screen.findByText(/satır tabloda duruyor/);
      const adimlar = () => istekler.map((i) => i.adres.split('/').at(-1));
      if (adimlar().at(-1) !== son) await kaydet(1);
      await waitFor(() => { expect(adimlar()).toEqual([...(adDa ? ['bilgi'] : []), 'taslak-kaydet', son]); });
      expect(kayitlar[0]).toMatchObject(son === 'onaya-gonder' ? { acik: { durum: 'onay-bekliyor', revNo: '01' } } : { durum: 'yayinda', revNo: '01' });
    });
  }
});
