import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BildirimSaglayici } from '../../../ortak/arayuz/Bildirim.tsx';
import { KontrolPlani } from './KontrolPlani.tsx';
import type { KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { sablonYaz } from '../../../ortak/excel/kitap.ts';
import { emirsizSoruyuDene } from '../../../ortak/yururluk/test-ortak.ts';
import { kontrolPlaniExcel } from './kontrol-plani-excel.ts';
import { kontrolPlaniKur } from './kontrol-plani.ts';
import { kmAc, MUAYENECI, MUHENDIS, type SunucuSecenegi, kmIsSekmesi } from '../yeni/test-ortak.tsx';

// Uydurma deneme verisi: iki balon; 1 CC, Op 10 kontrol eder, tepki planı HTML biçimli kullanıcı metni; 2 atanmamış ve ölçümsüz.
const balon = (id: number, no: number, o: Partial<KmResim['balonlar'][number]> = {}) => ({
  id, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null, ...o,
});
const TEPKI = '<b>ORN- durdur</b>';
const resim = (o: Partial<KmResim> = {}): KmResim => ({
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'Deneme resim', revizyon: 'B', aktif: true, surum: 3,
  eklendi: '2026-10-20T08:00:00.000Z', gruplarSurum: 4, karakteristikSurum: 3, kontrolAsamasi: 'prototip', kontrolTablosuSurum: 5,
  balonlar: [balon(1, 1, { sinif: 'CC', alet: 'ORN- kumpas', tepkiPlani: TEPKI }), balon(2, 2)],
  gruplar: [{ id: 5, ad: 'A', balonlar: [1], operasyonlar: [{ operasyonId: 101, opNo: 10 }] }], ...o,
});
const parca = (r: KmResim): KmStudyoParcaCevabi => ({
  resimler: [r], alinmamis: 0, operasyonlar: [{ operasyonId: 101, opNo: 10, ad: 'Tornalama' }],
  numunePlanlari: [{ opNo: 10, surum: 1, kurallar: [{ kimlik: 'a', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }] }],
});
const secenek = (r: KmResim): SunucuSecenegi => ({
  parcalar: [{ malzemeNo: 7, kod: 'DNM-07', ad: 'Deneme gövde', aktif: true }], emirler: [], studyo: { parcalar: { 7: parca(r) } },
});
const ac = async () => {
  return kmIsSekmesi('Kontrol planı');
};

// Izgara hücresi (4207 dilim 4): hücreye bas, yaz, alandan çık.
function hucreYaz(p: HTMLElement, ad: string, deger: string) {
  fireEvent.click(within(p).getByRole('button', { name: new RegExp(`^${ad}:`) }));
  const g = within(p).getByLabelText(ad);
  fireEvent.change(g, { target: { value: deger } });
  fireEvent.blur(g);
}

describe('Kontrol planı penceresi (3848-3)', () => {
  it('tablo var olan veriyi gösterir; tepki metni yalnız metindir; onayı olmayan düzenleyemez', async () => {
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(resim()));
    const p = await ac();
    expect(within(p).getByText(/Aşama: Prototip/)).toBeTruthy();
    expect(within(p).getAllByText(TEPKI).length).toBeGreaterThan(0);
    expect(p.querySelector('b')).toBeNull();
    expect(within(p).getAllByText('Op 10: İlk parça · Kalite').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('Atanmamış').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('Ölçüm tanımlı değil').length).toBeGreaterThan(0);
    expect(within(p).queryByRole('button', { name: 'Planı düzenle' })).toBeNull();
  });

  it('kalite onaylı kullanıcı aşama ve tepki planını yazar; resmin bütün tablosu sürümleriyle gider', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim()));
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText('Aşama'), { target: { value: 'seri' } });
    hucreYaz(p, 'Balon 2 Tepki planı', ' ORN- ayır ');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/studyo/resimler/1/kontrol-tablosu')?.govde).toEqual({
        surum: 5, planSurum: 3, asama: 'seri', tepkiler: [{ no: 1, tepki: TEPKI }, { no: 2, tepki: 'ORN- ayır' }],
      });
    });
    // Balon alanı değişmedi: balon planı yazılmaz.
    expect(s.yazmalar.some((y) => y.yol.endsWith('/balonlar'))).toBe(false);
  });

  it('4207 dilim 4: balon alanları ızgarada yazılır; önce balon planı bütün balonlarla, sonra tepki dönen plan sürümüyle gider', async () => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    const r = resim({ balonlar: [balon(1, 1, { sinif: 'CC', alet: 'ORN- kumpas', tepkiPlani: TEPKI, ayrinti }), balon(2, 2, { ayrinti })] });
    const sira: { uc: string; govde: unknown }[] = [];
    kmAc('resimler?parca=7', MUHENDIS, {}, { ...secenek(r), uc: (yontem, yol, govde) => {
      if (yontem !== 'POST') return null;
      sira.push({ uc: yol.split('/').pop() ?? '', govde });
      if (yol.endsWith('/balonlar')) return new Response(JSON.stringify({ resim: { ...r, surum: 4 } }), { status: 200 });
      if (yol.endsWith('/kontrol-tablosu')) return new Response(JSON.stringify({ resim: { ...r, surum: 4, kontrolTablosuSurum: 6 } }), { status: 200 });
      return null;
    } });
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    expect(within(p).queryAllByRole('button', { name: /^Balon 1 Sınıf/ })).toHaveLength(0);
    hucreYaz(p, 'Balon 2 Tanım', 'ORN- delik');
    hucreYaz(p, 'Balon 2 Ölçüm ekipmanı', 'Mikrometre');
    hucreYaz(p, 'Balon 2 Adet', '2');
    expect(within(p).getAllByRole('button', { name: /^Balon 2 Tanım: ORN- delik, değişti/ }).length).toBeGreaterThan(0);
    // Ters sınır: hücre kırmızı, Kaydet kapalı; düzeltilince açılır.
    hucreYaz(p, 'Balon 2 Alt sınır', '10.5');
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(p).getAllByText('Üst sınır alttan küçük.').length).toBeGreaterThan(0);
    hucreYaz(p, 'Balon 2 Alt sınır', '9,95');
    hucreYaz(p, 'Balon 2 Tepki planı', 'ORN- ayır');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(sira.map((x) => x.uc)).toEqual(['balonlar', 'kontrol-tablosu']); });
    expect(sira[0]?.govde).toEqual({ surum: 3, balonlar: [
      { id: 1, no: 1, nominal: 'Ø10', tolerans: null, alt: '9.9', ust: '10.1', alet: 'ORN- kumpas', siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
        tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, yer: null, yerKipi: null, ayrinti },
      { id: 2, no: 2, nominal: 'Ø20', tolerans: null, alt: '9,95', ust: '10.1', alet: 'Mikrometre', siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
        tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, yer: null, yerKipi: null, ayrinti: { ...ayrinti, tanim: 'ORN- delik', adet: 2 } },
    ] });
    expect(sira[1]?.govde).toEqual({ surum: 5, planSurum: 4, asama: 'prototip', tepkiler: [{ no: 1, tepki: TEPKI }, { no: 2, tepki: 'ORN- ayır' }] });
  });

  it('4207 dilim 4: tepki yazılamazsa balon alanları kaydedilmiş kalır ve söylenir', async () => {
    const r = resim();
    kmAc('resimler?parca=7', MUHENDIS, {}, { ...secenek(r), uc: (yontem, yol) => {
      if (yontem !== 'POST') return null;
      if (yol.endsWith('/balonlar')) return new Response(JSON.stringify({ resim: { ...r, surum: 4 } }), { status: 200 });
      if (yol.endsWith('/kontrol-tablosu')) return new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'Kayıt değişmiş.' }), { status: 409 });
      return null;
    } });
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    hucreYaz(p, 'Balon 2 Tanım', 'ORN- delik');
    hucreYaz(p, 'Balon 2 Tepki planı', 'ORN- ayır');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(/^Balon alanları kaydedildi; aşama, tepki ve proses satırları kaydedilemedi/)).toBeTruthy();
    expect(within(p).getByRole('button', { name: 'Kaydet' })).toBeTruthy();
  });

  it('4207 dilim 4: hatalı hücreler Kaydet yanında görünür satırda adlarıyla yazılır; karakteristiği boş proses satırı hatadır', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim()));
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    hucreYaz(p, 'Balon 2 Alt sınır', '10.5');
    hucreYaz(p, 'Balon 1 Nominal', '');
    const durum = () => within(p).getAllByRole('status').map((x) => x.textContent ?? '').find((x) => x.includes('hücre hatalı')) ?? '';
    expect(durum()).toBe('2 hücre hatalı: Balon 1 Nominal, Balon 2 Üst sınır. Düzeltince Kaydet açılır.');
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    hucreYaz(p, 'Balon 2 Alt sınır', '9.95');
    hucreYaz(p, 'Balon 1 Nominal', 'Ø10');
    expect(durum()).toBe('');
    fireEvent.click(within(p).getByRole('button', { name: 'Proses satırı ekle' }));
    expect(durum()).toBe('1 hücre hatalı: Proses satırı 1 Karakteristik. Düzeltince Kaydet açılır.');
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('4207 dilim 4-5: kilit nedeni verilince Planı düzenle ve Excel\'den al kapalı, neden görünür; verilmezse açık; balonsuz resimde Excel\'den al kapalı', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ pfmea: null, bagli: false }), { status: 200 }))));
    const ciz = (kilitNedeni: string | null) => render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BildirimSaglayici>
          <KontrolPlani acik gomulu kapat={() => undefined} resim={resim()} rota={[]} planlar={[]} duzenler kilitNedeni={kilitNedeni} />
        </BildirimSaglayici>
      </QueryClientProvider>,
    );
    const neden = 'Balonlama kipinde kaydedilmemiş değişiklik var; önce onu kaydedin ya da vazgeçin.';
    ciz(neden);
    expect((screen.getByRole('button', { name: 'Planı düzenle' }) as HTMLButtonElement).disabled).toBe(true);
    // 4207 dilim 5: Excel'den al da aynı nedenle kapalı, neden düğmenin title'ında.
    const al = screen.getByRole('button', { name: "Excel'den al" }) as HTMLButtonElement;
    expect([al.disabled, al.title]).toEqual([true, neden]);
    expect(screen.getAllByRole('status').some((x) => x.textContent === neden)).toBe(true);
    cleanup();
    ciz(null);
    expect((screen.getByRole('button', { name: 'Planı düzenle' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(neden)).toBeNull();
    expect((screen.getByRole('button', { name: "Excel'den al" }) as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    // Balonsuz resimde alınacak satır yok: Excel'den al kapalı.
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BildirimSaglayici>
          <KontrolPlani acik gomulu kapat={() => undefined} resim={resim({ balonlar: [], gruplar: [] })} rota={[]} planlar={[]} duzenler kilitNedeni={null} />
        </BildirimSaglayici>
      </QueryClientProvider>,
    );
    expect((screen.getByRole('button', { name: "Excel'den al" }) as HTMLButtonElement).disabled).toBe(true);
    vi.unstubAllGlobals();
  });

  it('4207 dilim 5: Excel\'den al; değişen balon önizlemede görünür, Hepsini yaz aynı iki uçla gider; okuyucuda düğme yok', async () => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    const r = resim({ balonlar: [balon(1, 1, { sinif: 'CC', alet: 'ORN- kumpas', tepkiPlani: TEPKI, ayrinti }), balon(2, 2, { ayrinti })] });
    // Kullanıcının Excel'de düzelttiği dosya: balon 2'ye tanım, ölçüm ekipmanı ve tepki yazılmış.
    const duzeltilmis = { ...r, balonlar: [r.balonlar[0]!, { ...r.balonlar[1]!, alet: 'Mikrometre', tepkiPlani: 'ORN- ayır', ayrinti: { ...ayrinti, tanim: 'ORN- delik' } }] };
    const icerik = await sablonYaz(kontrolPlaniExcel(duzeltilmis, kontrolPlaniKur(duzeltilmis, [], [])), { dolu: true });
    const sira: { uc: string; govde: unknown }[] = [];
    kmAc('resimler?parca=7', MUHENDIS, {}, { ...secenek(r), uc: (yontem, yol, govde) => {
      if (yontem !== 'POST') return null;
      sira.push({ uc: yol.split('/').pop() ?? '', govde });
      if (yol.endsWith('/balonlar')) return new Response(JSON.stringify({ resim: { ...r, surum: 4 } }), { status: 200 });
      if (yol.endsWith('/kontrol-tablosu')) return new Response(JSON.stringify({ resim: { ...r, surum: 4, kontrolTablosuSurum: 6 } }), { status: 200 });
      return null;
    } });
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: "Excel'den al" }));
    const pencere = await screen.findByRole('dialog', { name: /Kontrol planı: Excel ile toplu giriş/ });
    fireEvent.change(within(pencere).getByLabelText('Excel dosyası'), { target: { files: [new File([icerik], 'kontrol-plani-1-rev-B.xlsx')] } });
    expect(await within(pencere).findByText('Teknik Resim Tanımı: (boş) → ORN- delik')).toBeTruthy();
    expect(within(pencere).getByText('Ölçüm Ekipmanı: (boş) → Mikrometre')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: /Hepsini yaz \(1 satır\)/ }));
    await waitFor(() => { expect(sira.map((x) => x.uc)).toEqual(['balonlar', 'kontrol-tablosu']); });
    expect((sira[0]?.govde as { balonlar: { no: number; alet: string | null; ayrinti: unknown }[] }).balonlar[1]).toMatchObject({ no: 2, alet: 'Mikrometre', ayrinti: { ...ayrinti, tanim: 'ORN- delik' } });
    expect(sira[1]?.govde).toEqual({ surum: 5, planSurum: 4, asama: 'prototip', tepkiler: [{ no: 1, tepki: TEPKI }, { no: 2, tepki: 'ORN- ayır' }] });
    expect(await screen.findByText("Kontrol planı Excel'den alındı: 1 balon güncellendi.")).toBeTruthy();
    cleanup();
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(r));
    expect(within(await ac()).queryByRole('button', { name: "Excel'den al" })).toBeNull();
  });

  it('4207 dilim 6b: sıklığı boş sınıflı balon için taslak öneri şeridi; düğme yalnız boş sıklığı doldurur, yalnız balon planı Kaydet ile gider', async () => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    const r = resim({ balonlar: [balon(1, 1, { sinif: 'CC', alet: 'ORN- kumpas', tepkiPlani: TEPKI, ayrinti }), balon(2, 2, { sinif: 'SC', siklik: 'Her 5', ayrinti }), balon(3, 3, { ayrinti })] });
    const sira: { uc: string; govde: unknown }[] = [];
    kmAc('resimler?parca=7', MUHENDIS, {}, { ...secenek(r), uc: (yontem, yol, govde) => {
      if (yontem !== 'POST') return null;
      sira.push({ uc: yol.split('/').pop() ?? '', govde });
      if (yol.endsWith('/balonlar')) return new Response(JSON.stringify({ resim: { ...r, surum: 4 } }), { status: 200 });
      if (yol.endsWith('/kontrol-tablosu')) return new Response(JSON.stringify({ resim: { ...r, surum: 4, kontrolTablosuSurum: 6 } }), { status: 200 });
      return null;
    } });
    const p = await ac();
    expect(within(p).queryByRole('button', { name: 'Sınıfa göre sıklık öner' })).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    const serit = within(p).getByText(/1 sınıflı balonun sıklığı boş\. Taslak öneri tablosu/);
    expect(serit.textContent).toContain('kalite rehberi gelince değişir');
    fireEvent.click(within(p).getByRole('button', { name: 'Sınıfa göre sıklık öner' }));
    expect(within(p).getAllByRole('button', { name: /^Balon 1 Sıklık: Her parça, değişti/ }).length).toBeGreaterThan(0);
    expect(within(p).getAllByRole('button', { name: /^Balon 2 Sıklık: Her 5/ }).length).toBeGreaterThan(0);
    expect(within(p).queryByRole('button', { name: 'Sınıfa göre sıklık öner' })).toBeNull();
    // Doldurulan hücre ekran dışında kalabilir: ne yazıldığı durum satırında kalır.
    expect(within(p).getAllByRole('status').some((x) => x.textContent === '1 balonun sıklığı dolduruldu: Balon 1 Her parça. Kaydet ile yazılır.')).toBe(true);
    expect(sira).toHaveLength(0);
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(sira.map((x) => x.uc)).toEqual(['balonlar']); });
    const g = (sira[0]?.govde as { balonlar: { no: number; siklik: string | null }[] }).balonlar.map((b) => [b.no, b.siklik]);
    expect(g).toEqual([[1, 'Her parça'], [2, 'Her 5'], [3, null]]);
  });

  it('4207-7a Excel\'den yapıştır: başlıklı satırlar balon numarasıyla eşlenir, hatalı satır eklenmez; taslağa girer, Kaydet ile gider; tabloda Ctrl+V pencereyi açar', async () => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    const r = resim({ balonlar: [balon(1, 1, { sinif: 'CC', alet: 'ORN- kumpas', tepkiPlani: TEPKI, ayrinti }), balon(2, 2, { ayrinti })] });
    const sira: { uc: string; govde: unknown }[] = [];
    kmAc('resimler?parca=7', MUHENDIS, {}, { ...secenek(r), uc: (yontem, yol, govde) => {
      if (yontem !== 'POST') return null;
      sira.push({ uc: yol.split('/').pop() ?? '', govde });
      if (yol.endsWith('/balonlar')) return new Response(JSON.stringify({ resim: { ...r, surum: 4 } }), { status: 200 });
      if (yol.endsWith('/kontrol-tablosu')) return new Response(JSON.stringify({ resim: { ...r, surum: 4, kontrolTablosuSurum: 6 } }), { status: 200 });
      return null;
    } });
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    fireEvent.click(within(p).getByRole('button', { name: "Excel'den yapıştır" }));
    const pencere = await screen.findByRole('dialog', { name: "Excel'den yapıştır" });
    const tsv = ['Balon No\tTeknik Resim Tanımı\tAlt Limit\tTepki planı', '2\tORN- delik\t9,95\tORN- ayır', '7\tORN- yok\t\t', '1\t\tabc\t'].join('\n');
    fireEvent.change(within(pencere).getByLabelText("Excel'den kopyaladığınız satırlar"), { target: { value: tsv } });
    expect(await within(pencere).findByText(/3 satır, 4 sütun tanındı \(başlıktan\) · 2 satır hatalı, eklenmez/)).toBeTruthy();
    expect(within(pencere).getByText(/Resimde 7 numaralı balon yok/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: '1 satırı ekle' }));
    expect(await within(p).findByText("1 balon Excel'den yapıştırıldı: Balon 2 (Tanım, Alt sınır, Tepki planı). Kaydet ile yazılır.")).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: "Excel'den yapıştır" })).toBeNull();
    expect(within(p).getByRole('button', { name: /^Balon 2 Tanım: ORN- delik, değişti/ })).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(sira.map((x) => x.uc)).toEqual(['balonlar', 'kontrol-tablosu']); });
    expect((sira[0]?.govde as { balonlar: { no: number; alt: string | null; ayrinti: unknown }[] }).balonlar[1]).toMatchObject({ no: 2, alt: '9,95', ayrinti: { ...ayrinti, tanim: 'ORN- delik' } });
    expect((sira[1]?.govde as { tepkiler: unknown }).tepkiler).toEqual([{ no: 1, tepki: TEPKI }, { no: 2, tepki: 'ORN- ayır' }]);
  });

  it('4207-7a sınıf ve op yapıştırılmaz: başlıksızda sıra Balon, Tanım, Sayfa / detay, Tip; "Sınıf" başlığı tanınmaz', async () => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ balonlar: [balon(1, 1, { sinif: 'CC', ayrinti }), balon(2, 2, { ayrinti })] })));
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    const yapistir = async (metin: string, beklenen: RegExp) => {
      fireEvent.click(within(p).getByRole('button', { name: "Excel'den yapıştır" }));
      const pencere = await screen.findByRole('dialog', { name: "Excel'den yapıştır" });
      fireEvent.change(within(pencere).getByLabelText("Excel'den kopyaladığınız satırlar"), { target: { value: metin } });
      expect(await within(pencere).findByText(beklenen)).toBeTruthy();
      fireEvent.click(within(pencere).getByRole('button', { name: '1 satırı ekle' }));
      await waitFor(() => { expect(screen.queryByRole('dialog', { name: "Excel'den yapıştır" })).toBeNull(); });
    };
    await yapistir('2\tORN- tanım\tA1\tÇap', /^1 satır, \d+ sütun tanındı$/);
    expect(within(p).getByRole('button', { name: /^Balon 2 Tanım: ORN- tanım, değişti/ })).toBeTruthy();
    expect(within(p).getByRole('button', { name: /^Balon 2 Sayfa \/ detay: A1, değişti/ })).toBeTruthy();
    expect(within(p).getByRole('button', { name: /^Balon 2 Tip: Çap, değişti/ })).toBeTruthy();
    // Satırda olmayan sütunlar (boş) alanı değiştirmez: nominal kayıtlı değerinde, değişmedi.
    expect(within(p).getByRole('button', { name: /^Balon 2 Nominal: / }).getAttribute('aria-label')).not.toMatch(/değişti/);
    await yapistir('Balon No\tSınıf\tOluşturan op\tTanım\n1\tKK\tOp 20\tORN- başka', /1 satır, 2 sütun tanındı \(başlıktan\)/);
    expect(within(p).getByText("1 balon Excel'den yapıştırıldı: Balon 1 (Tanım). Kaydet ile yazılır.")).toBeTruthy();
  });

  it('4207-7a kayıt sürerken ve balonsuz resimde yapıştırma kapalı (düğme ve Ctrl+V)', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ balonlar: [] })));
    const bos = await ac();
    fireEvent.click(within(bos).getByRole('button', { name: 'Planı düzenle' }));
    expect((within(bos).getByRole('button', { name: "Excel'den yapıştır" }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    // Kaydın cevabı hiç bitmez: yazma sürer.
    const r = resim();
    kmAc('resimler?parca=7', MUHENDIS, {}, { ...secenek(r), uc: (yontem) => (yontem === 'POST' ? new Response(new ReadableStream({ start() { /* açık kalır */ } }), { status: 200, headers: { 'content-type': 'application/json' } }) : null) });
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    hucreYaz(p, 'Balon 2 Tanım', 'ORN- değişti');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect((within(p).getByRole('button', { name: "Excel'den yapıştır" }) as HTMLButtonElement).disabled).toBe(true); });
    fireEvent.paste(within(p).getByRole('table', { name: 'Balonlama listesi' }), { clipboardData: { getData: () => '2\tORN- delik' } });
    expect(screen.queryByRole('dialog', { name: "Excel'den yapıştır" })).toBeNull();
  });

  it('4207-7d Tip hücresi listeden önerir (yazılan adla eşlenir); listede olmayan tip hücrede, yapıştırmada ve toplu yazmada serbest kalır', async () => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    const r = resim({ balonlar: [balon(1, 1, { ayrinti }), balon(2, 2, { ayrinti }), balon(3, 3, { tur: 'ORN- eski tip', ayrinti })] });
    const sira: { uc: string; govde: unknown }[] = [];
    kmAc('resimler?parca=7', MUHENDIS, {}, { ...secenek(r), uc: (yontem, yol, govde) => {
      if (yontem !== 'POST') return null;
      sira.push({ uc: yol.split('/').pop() ?? '', govde });
      if (yol.endsWith('/balonlar')) return new Response(JSON.stringify({ resim: { ...r, surum: 4 } }), { status: 200 });
      return null;
    } });
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    // Liste olduğu hücrede ok yok; üst ipucu söyler.
    expect(within(p).getByText(/Tip: listeden seçilir ya da serbest yazılır\./)).toBeTruthy();
    // Hücre: liste önerileri, küçük harfle yazılan "çap" listedeki adla yazılır.
    fireEvent.click(within(p).getByRole('button', { name: /^Balon 1 Tip:/ }));
    const g = within(p).getByLabelText('Balon 1 Tip');
    const liste = document.getElementById(g.getAttribute('list') ?? '');
    expect([...(liste?.querySelectorAll('option') ?? [])].map((o) => o.getAttribute('value'))).toEqual(
      ['Çap', 'Uzunluk', 'Radyus', 'Açı', 'Diş', 'Pah', 'Yüzey pürüzlülüğü', 'Geometrik tolerans', 'Görsel']);
    fireEvent.change(g, { target: { value: 'çap' } });
    fireEvent.blur(g);
    expect(within(p).getByRole('button', { name: /^Balon 1 Tip: Çap, değişti/ })).toBeTruthy();
    // Yapıştırma: listede olmayan tip hata değildir.
    fireEvent.click(within(p).getByRole('button', { name: "Excel'den yapıştır" }));
    const pencere = await screen.findByRole('dialog', { name: "Excel'den yapıştır" });
    fireEvent.change(within(pencere).getByLabelText("Excel'den kopyaladığınız satırlar"), { target: { value: 'Balon No\tTip\n2\tDüzlemsellik' } });
    expect(await within(pencere).findByText(/1 satır, 2 sütun tanındı \(başlıktan\)/)).toBeTruthy();
    expect(within(pencere).queryByText(/listede yok/)).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: '1 satırı ekle' }));
    expect(await within(p).findByText("1 balon Excel'den yapıştırıldı: Balon 2 (Tip). Kaydet ile yazılır.")).toBeTruthy();
    // Toplu yazmada Tip değeri serbest metin alanıdır (liste kutusu değil).
    fireEvent.click(within(p).getByRole('checkbox', { name: 'Balon 3 seç' }));
    const cubuk = within(p).getByRole('group', { name: 'Seçilenlere yaz' });
    fireEvent.change(within(cubuk).getByLabelText('Sütun'), { target: { value: 'tur' } });
    expect(within(cubuk).getByLabelText('Değer').tagName).toBe('INPUT');
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Seçimi kaldır' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(sira.map((x) => x.uc)).toEqual(['balonlar']); });
    // Eski listede olmayan tip olduğu gibi kalır.
    expect((sira[0]?.govde as { balonlar: { tur: string | null }[] }).balonlar.map((b) => b.tur)).toEqual(['Çap', 'Düzlemsellik', 'ORN- eski tip']);
  });

  it('4207-7a tabloda Ctrl+V pencereyi yapıştırılan metinle açar; açık hücre girdisinde yapıştırma hücreye gider', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim()));
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    const tablo = within(p).getByRole('table', { name: 'Balonlama listesi' });
    fireEvent.paste(tablo, { clipboardData: { getData: () => '2\tORN- delik' } });
    const pencere = await screen.findByRole('dialog', { name: "Excel'den yapıştır" });
    expect((within(pencere).getByLabelText("Excel'den kopyaladığınız satırlar") as HTMLTextAreaElement).value).toBe('2\tORN- delik');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: "Excel'den yapıştır" })).toBeNull(); });
    fireEvent.click(within(p).getByRole('button', { name: /^Balon 2 Tanım:/ }));
    fireEvent.paste(within(p).getByLabelText('Balon 2 Tanım'), { clipboardData: { getData: () => 'ORN- metin' } });
    expect(screen.queryByRole('dialog', { name: "Excel'den yapıştır" })).toBeNull();
  });

  it('4207-7b seçilen balonlara toplu yazılır (Shift ile aralık); seçim yokken çubuk yok; Kaydet bütün balonları gönderir', async () => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    const r = resim({ balonlar: [balon(1, 1, { sinif: 'CC', alet: 'ORN- kumpas', tepkiPlani: TEPKI, ayrinti }), balon(2, 2, { ayrinti }), balon(3, 3, { ayrinti })] });
    const sira: { uc: string; govde: unknown }[] = [];
    kmAc('resimler?parca=7', MUHENDIS, {}, { ...secenek(r), uc: (yontem, yol, govde) => {
      if (yontem !== 'POST') return null;
      sira.push({ uc: yol.split('/').pop() ?? '', govde });
      if (yol.endsWith('/balonlar')) return new Response(JSON.stringify({ resim: { ...r, surum: 4 } }), { status: 200 });
      return null;
    } });
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    expect(within(p).queryByRole('group', { name: 'Seçilenlere yaz' })).toBeNull();
    fireEvent.click(within(p).getByRole('checkbox', { name: 'Balon 1 seç' }));
    fireEvent.click(within(p).getByRole('checkbox', { name: 'Balon 3 seç' }), { shiftKey: true });
    const cubuk = within(p).getByRole('group', { name: 'Seçilenlere yaz' });
    expect(within(cubuk).getByText('3 satır seçili')).toBeTruthy();
    fireEvent.click(within(p).getByRole('checkbox', { name: 'Balon 2 seç' }));
    expect(within(cubuk).getByText('2 satır seçili')).toBeTruthy();
    fireEvent.change(within(cubuk).getByLabelText('Sütun'), { target: { value: 'alet' } });
    fireEvent.change(within(cubuk).getByLabelText('Değer'), { target: { value: 'Mikrometre' } });
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Seçilenlere yaz' }));
    expect(await within(p).findByText('2 balonda Ölçüm ekipmanı yazıldı: Mikrometre. Kaydet ile yazılır.')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(sira.map((x) => x.uc)).toEqual(['balonlar']); });
    expect((sira[0]?.govde as { balonlar: { no: number; alet: string | null }[] }).balonlar.map((b) => [b.no, b.alet])).toEqual([[1, 'Mikrometre'], [2, null], [3, 'Mikrometre']]);
  });

  it('4207-7b Hepsini seç / Seçimi kaldır yer değiştirir; çubuktaki Seçimi kaldır seçimi boşaltır; sınıf ve op sütunları toplu yazılmaz', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim()));
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    const kutular = () => within(p).getAllByRole('checkbox', { name: /^Balon \d+ seç$/ }).map((k) => (k as HTMLInputElement).checked);
    fireEvent.click(within(p).getByRole('button', { name: 'Hepsini seç' }));
    expect(kutular().every(Boolean)).toBe(true);
    const cubuk = within(p).getByRole('group', { name: 'Seçilenlere yaz' });
    expect(within(cubuk).getByText(`${String(kutular().length)} satır seçili`)).toBeTruthy();
    // Kilitli sütunlar (Balon, Sınıf, Oluşturan op, Kontrol eden op) Karakteristik matrisi ve Gruplar'da değişir; toplu listede yok.
    const sutunlar = [...(within(cubuk).getByLabelText('Sütun') as HTMLSelectElement).options].map((o) => o.textContent);
    for (const kilitli of ['Balon', 'Sınıf', 'Oluşturan op', 'Kontrol eden op']) expect(sutunlar).not.toContain(kilitli);
    expect(sutunlar).toContain('Ölçüm ekipmanı');
    // Hepsi seçiliyken araç düğmesi seçimi kaldırır.
    const arac = within(p).getByRole('group', { name: 'Tablo işlemleri' });
    fireEvent.click(within(arac).getByRole('button', { name: 'Seçimi kaldır' }));
    expect(kutular().some(Boolean)).toBe(false);
    expect(within(arac).getByRole('button', { name: 'Hepsini seç' })).toBeTruthy();
    expect(within(p).queryByRole('group', { name: 'Seçilenlere yaz' })).toBeNull();
    // Çubuktaki Seçimi kaldır da boşaltır.
    fireEvent.click(within(p).getByRole('checkbox', { name: 'Balon 2 seç' }));
    fireEvent.click(within(within(p).getByRole('group', { name: 'Seçilenlere yaz' })).getByRole('button', { name: 'Seçimi kaldır' }));
    expect(kutular().some(Boolean)).toBe(false);
    expect(within(p).queryByRole('group', { name: 'Seçilenlere yaz' })).toBeNull();
  });

  it('4207-7b kayıt sürerken satır kutusu, Hepsini seç ve Seçilenlere yaz kapalı', async () => {
    const r = resim();
    kmAc('resimler?parca=7', MUHENDIS, {}, { ...secenek(r), uc: (yontem) => (yontem === 'POST' ? new Response(new ReadableStream({ start() { /* açık kalır */ } }), { status: 200, headers: { 'content-type': 'application/json' } }) : null) });
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    fireEvent.click(within(p).getByRole('checkbox', { name: 'Balon 1 seç' }));
    hucreYaz(p, 'Balon 2 Tanım', 'ORN- değişti');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect((within(p).getByRole('checkbox', { name: 'Balon 2 seç' }) as HTMLInputElement).disabled).toBe(true); });
    expect((within(p).getByRole('button', { name: 'Hepsini seç' }) as HTMLButtonElement).disabled).toBe(true);
    const cubuk = within(p).getByRole('group', { name: 'Seçilenlere yaz' });
    expect((within(cubuk).getByRole('button', { name: 'Seçilenlere yaz' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('eski revizyonda düzenleme yok', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ eski: true })));
    const p = await ac();
    expect(within(p).getByText('Eski revizyon salt okunur; güncel revizyonda düzenlenir.')).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Planı düzenle' })).toBeNull();
  });

  it('3970 a: PFMEA bağlı değilse durum yazılır, sütun çıkmaz', async () => {
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(resim()));
    const p = await ac();
    expect(await within(p).findByText('PFMEA bağlı değil.')).toBeTruthy();
    expect(within(p).queryByText('Kontrol yöntemi (PFMEA)')).toBeNull();
  });

  it('3970 a: PFMEA bağlıysa yöntem ve zincir canlı okunur; proses satırı ve karşılıksız riskli zincir eksik olarak görünür', async () => {
    const r = resim({ prosesKarakteristikleri: [{ operasyonId: 101, kayitliOpNo: 10, opNo: 10, karakteristik: 'ORN- fırın sıcaklığı', spesifikasyon: null, olcum: null, numune: '1', siklik: 'Her parti', tepki: 'ORN- partiyi ayır', zincirNo: 3 }] });
    const z = { opNo: 10, etki: null, siddet: null, neden: null, onleme: null, tespit: null } as const;
    const s = secenek(r);
    s.studyo = { ...s.studyo, pfmea: { 7: { bagli: true, pfmea: { surum: 1, yayinliRevizyon: 2, zincirler: [
      { ...z, zincirNo: 1, balonNo: 1, hataTuru: 'ORN- çap büyük', tespit: 'ORN- ilk parça ölçümü', oncelik: 'yuksek' },
      { ...z, zincirNo: 3, balonNo: null, hataTuru: 'ORN- sertlik düşük', onleme: 'ORN- fırın kaydı', oncelik: 'yuksek' },
      { ...z, zincirNo: 4, balonNo: null, hataTuru: 'ORN- çapak', neden: 'ORN- takım aşınması', oncelik: 'yuksek' },
    ] } } } };
    kmAc('resimler?parca=7', MUAYENECI, {}, s);
    const p = await ac();
    expect(await within(p).findByText('PFMEA Rev 2 ile bağlı · 1 eksik. Kontrol yöntemi PFMEA’nın önleme ve tespitinden okunur.')).toBeTruthy();
    expect(within(p).getAllByText('Kontrol yöntemi (PFMEA)').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('Tespit: ORN- ilk parça ölçümü').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('Önleme: ORN- fırın kaydı').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('ORN- fırın sıcaklığı').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('1 · Her parti').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('ORN- takım aşınması').length).toBeGreaterThan(0);
    expect(within(p).getAllByText(/Proses satırı yok$/).length).toBeGreaterThan(0);
  });

  it('4207-7c sınıf PFMEA şiddetiyle uyuşmazsa sınıf hücresinde uyarı; tutarlı balonda uyarı yok', async () => {
    const z = { opNo: 10, etki: null, neden: null, onleme: null, tespit: null, oncelik: null } as const;
    const s = secenek(resim());
    // Balon 1 CC ve şiddet 6 (uyarı); balon 2 sınıfsız ve şiddet 4 (uyarı yok).
    s.studyo = { ...s.studyo, pfmea: { 7: { bagli: true, pfmea: { surum: 1, yayinliRevizyon: 2, zincirler: [
      { ...z, zincirNo: 1, balonNo: 1, hataTuru: 'ORN- çap büyük', siddet: 6 },
      { ...z, zincirNo: 2, balonNo: 2, hataTuru: 'ORN- boy kısa', siddet: 4 },
    ] } } } };
    kmAc('resimler?parca=7', MUAYENECI, {}, s);
    const p = await ac();
    expect((await within(p).findAllByTitle('PFMEA şiddeti 6: CC için 9-10 beklenir')).length).toBeGreaterThan(0);
    expect(within(p).getAllByTitle('PFMEA şiddeti 6: CC için 9-10 beklenir')[0]?.textContent).toMatch(/^Şiddet 6 · 9-10 beklenir/);
    expect(within(p).queryByTitle(/PFMEA şiddeti 4/)).toBeNull();
  });

  it('3970 a: proses satırı eklenir, zincir seçilince ad dolar; gövde bütün listeyi taşır', async () => {
    const r = resim({ prosesKarakteristikleri: [] });
    const s = secenek(r);
    s.studyo = { ...s.studyo, pfmea: { 7: { bagli: true, pfmea: { surum: 1, yayinliRevizyon: 1, zincirler: [
      { zincirNo: 4, opNo: 10, balonNo: null, hataTuru: 'ORN- çapak', etki: null, siddet: null, neden: 'ORN- takım aşınması', onleme: null, tespit: null, oncelik: 'yuksek' },
    ] } } } };
    const sunucu = kmAc('resimler?parca=7', MUHENDIS, {}, s);
    const p = await ac();
    await within(p).findByText(/PFMEA Rev 1 ile bağlı/);
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Proses satırı ekle' }));
    // Yeni satırda karakteristik hücresi açılır; boş bırakılıp zincir seçilince zincirin nedeniyle dolar.
    fireEvent.blur(await within(p).findByLabelText('Proses satırı 1 Karakteristik'));
    hucreYaz(p, 'Proses satırı 1 PFMEA zinciri', '4');
    expect(within(p).getByRole('button', { name: /^Proses satırı 1 Karakteristik: ORN- takım aşınması/ })).toBeTruthy();
    hucreYaz(p, 'Proses satırı 1 Numune', '5');
    hucreYaz(p, 'Proses satırı 1 Tepki planı', 'ORN- takımı değiştir');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(sunucu.yazmalar.find((y) => y.yol === '/kalite-merkezi/studyo/resimler/1/kontrol-tablosu')?.govde).toEqual({
        surum: 5, planSurum: 3, asama: 'prototip', tepkiler: [{ no: 1, tepki: TEPKI }],
        prosesKarakteristikleri: [{ operasyonId: 101, kayitliOpNo: 10, karakteristik: 'ORN- takım aşınması', spesifikasyon: null, olcum: null, numune: '5', siklik: null, tepki: 'ORN- takımı değiştir', zincirNo: 4 }],
      });
    });
  });

  it('4999: operasyonu belirsiz satır başka operasyonun adıyla görünmez, kaydedince korunur; operasyon seçilince bağlanır', async () => {
    const satir = { karakteristik: 'ORN- takım ömrü', spesifikasyon: null, olcum: null, numune: null, siklik: null, tepki: null, zincirNo: null };
    const belirsiz = { ...satir, operasyonId: null, kayitliOpNo: 10, opNo: null };
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ prosesKarakteristikleri: [belirsiz, { ...belirsiz, karakteristik: 'ORN- basınç' }] })));
    const p = await ac();
    expect(within(p).getAllByText('Belirsiz (eski Op 10)').length).toBeGreaterThan(0);
    fireEvent.click(within(p).getByRole('button', { name: 'Planı düzenle' }));
    hucreYaz(p, 'Proses satırı 1 Numune', '2');
    hucreYaz(p, 'Proses satırı 2 Operasyon', '101');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(s.yazmalar.find((y) => y.yol.endsWith('/kontrol-tablosu'))?.govde).toMatchObject({ prosesKarakteristikleri: [
        { ...satir, numune: '2', operasyonId: null, kayitliOpNo: 10 }, { ...satir, karakteristik: 'ORN- basınç', operasyonId: 101 },
      ] });
    });
  });

  it('3998-4: yayınlanmamış plan Yayınla ve onayla tablo ve plan sürümüyle yayınlanır; yayındaki güncel planda düğme yok; değişiklik rozetle görünür', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ kontrolPlaniYayini: null })));
    const p = await ac();
    expect(within(p).getByText('Kontrol planı yayınlanmadı.')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Yayınla' }));
    // Yayın geri alınmaz: önce onay sorulur, onaysız istek gitmez.
    const onay = await screen.findByRole('dialog', { name: 'Kontrol planı yayınlansın mı?' });
    expect(s.yazmalar.some((y) => y.yol.endsWith('/kontrol-plani/yayinla'))).toBe(false);
    fireEvent.click(within(onay).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Kontrol planı yayınlansın mı?' })).toBeNull(); });
    expect(s.yazmalar.some((y) => y.yol.endsWith('/kontrol-plani/yayinla'))).toBe(false);
    fireEvent.click(within(p).getByRole('button', { name: 'Yayınla' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kontrol planı yayınlansın mı?' })).getByRole('button', { name: 'Yayınla' }));
    await waitFor(() => {
      expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/studyo/resimler/1/kontrol-plani/yayinla')?.govde).toEqual({ kontrolTablosuSurum: 5, planSurum: 3 });
    });
  });

  it('4952: yayın emirsiz yürürlük uyarısını sorar', async () => {
    const r = resim({ kontrolPlaniYayini: null });
    const uc = (yontem: string, yol: string) => (yontem === 'POST' && yol.endsWith('/kontrol-plani/yayinla')
      ? new Response(JSON.stringify({ resim: { ...r, kontrolPlaniYayini: { revizyon: 2, yayin: '2026-12-01T08:00:00.000Z', yayinlayan: null, guncel: true } } })) : null);
    kmAc('resimler?parca=7', MUHENDIS, {}, { ...secenek(r), uc });
    const p = await ac();
    await emirsizSoruyuDene({
      yolSonu: '/kalite-merkezi/studyo/resimler/1/kontrol-plani/yayinla', tur: 'kontrol-plani', basari: () => screen.queryByText('Kontrol planı Rev 2 yayınlandı.'),
      gonder: async () => {
        await waitFor(() => { expect((within(p).getByRole('button', { name: 'Yayınla' }) as HTMLButtonElement).disabled).toBe(false); });
        fireEvent.click(within(p).getByRole('button', { name: 'Yayınla' }));
        fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kontrol planı yayınlansın mı?' })).getByRole('button', { name: 'Yayınla' }));
      },
    });
  });

  it('3998-4: güncel yayında Yayınla yok; yayından sonra değişen planda rozet ve Yayınla; okuyucu yayınlayamaz', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ kontrolPlaniYayini: { revizyon: 2, yayin: '2026-11-30T09:00:00.000Z', guncel: true } })));
    let p = await ac();
    expect(within(p).getByText(/^Yayında: Rev 2/)).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Yayınla' })).toBeNull();
    expect(within(p).queryByText('Yayınlanmamış değişiklik')).toBeNull();
    cleanup();
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ kontrolPlaniYayini: { revizyon: 2, yayin: '2026-11-30T09:00:00.000Z', guncel: false } })));
    p = await ac();
    expect(within(p).getByText('Yayınlanmamış değişiklik')).toBeTruthy();
    expect(within(p).getByRole('button', { name: 'Yayınla' })).toBeTruthy();
    cleanup();
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(resim({ kontrolPlaniYayini: null })));
    p = await ac();
    expect(within(p).queryByRole('button', { name: 'Yayınla' })).toBeNull();
  });
});
