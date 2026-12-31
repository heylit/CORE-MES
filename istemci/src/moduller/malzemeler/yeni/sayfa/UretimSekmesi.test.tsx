import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { ParcaSopCevabi } from '#paylasilan/sozlesme/proses-sop.ts';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { OKUYAN, json, sunucuKur as ortakSunucu, yeniEkranAc, type Yanit } from '../test-ortak.tsx';

// 3855: Üretim sekmesi ürünün üretim emirlerini emir listesinin ucundan, kart no süzgeciyle okur; emirleri okuyan rotayı okumasa da görür.
const EMIRCI: Kullanici = { ...OKUYAN, id: 31, islemler: [...OKUYAN.islemler, 'sayfa.uretim-emirleri'] };
const ROTACI: Kullanici = { ...OKUYAN, id: 33, islemler: [...OKUYAN.islemler, 'sayfa.recete-rota'] };
const HEPSI: Kullanici = { ...OKUYAN, id: 32, islemler: [...OKUYAN.islemler, 'sayfa.uretim-emirleri', 'sayfa.recete-rota'] };

const emir = (id: number, emirNo: string, durum: string) => ({
  id, emirNo, urun: { id: 1, kod: 'HM-MET-C45-0001', ad: 'Örnek çubuk' }, adet: 40, oncelik: 2, baslangic: null, teslim: '2026-12-10', durum, arsiv: false,
  kaynakRotaRevizyonId: null, adimSayisi: 4, tamamAdim: 1, siradaki: null, aciklama: null, acilma: '2026-11-20T08:00:00.000Z', surum: 1,
});
const ROTA = { rotalar: [], revizyonlar: [] };

// Üretim bölümü yalnız üretilen parçada vardır.
const sunucuKur = (k: Kullanici, uclar: Record<string, Yanit>) => ortakSunucu(k, {
  'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [{ kimlik: 'mornek1', no: 1, kayit: ornekKayit('mornek1', 'MM-ORN-1', 'Örnek flanş', 'mamul'), surum: 1 }], toplam: 1 }),
  'GET /cizimler/kucuk-resimler': () => json(200, { resimler: [] }), ...uclar,
});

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

  // 4384: partilere dağıtılmış ana emir (üst kayıt) "0" adetle görünmez: "N parti, X adet", partileri hemen altında; adım sütunu boş.
  test('üst kayıt "2 parti, 100 adet" yazar, partiler ana emrin altında sıralanır; 0 adet hücresi yok', async () => {
    const ust = { ...emir(7, 'ORN-UE-0007', 'planli'), adet: 0, ustKayit: true, partiOzeti: { parti: 2, adet: 100 } };
    const parti = (id: number, no: string) => ({ ...emir(id, no, 'planli'), adet: 50, ustKayit: false, partiOzeti: null, parti: { ustEmirId: 7, bolunmeSira: 1, altEmirIdleri: [], birlestigiEmirId: null } });
    sunucuKur(EMIRCI, { 'GET /adimli-emirler': () => json(200, { emirler: [parti(8, 'ORN-UE-0007/1'), emir(5, 'ORN-UE-0005', 'basladi'), ust, parti(9, 'ORN-UE-0007/2')] }) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=uretim');
    const tablo = within(await screen.findByRole('table', { name: 'Üretim emirleri' }));
    await tablo.findByText('ORN-UE-0007');
    const satirlar = tablo.getAllByRole('row').slice(1);
    expect(satirlar.map((r) => within(r).getAllByRole('cell')[0]?.textContent)).toEqual(['ORN-UE-0005', 'ORN-UE-0007', 'ORN-UE-0007/1', 'ORN-UE-0007/2']);
    const ustHucre = within(satirlar[1]!).getAllByRole('cell');
    expect([ustHucre[1]?.textContent, ustHucre[2]?.textContent]).toEqual(['2 parti, 100 adet', '—']);
    expect(satirlar.some((r) => within(r).getAllByRole('cell')[1]?.textContent === '0')).toBe(false);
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

// 3957: parça SOP'sine malzeme kartından geçilir; kart Proses'in ucundan özet okur, talimata SOP sayfasından geçilir.
const SOPCU: Kullanici = { ...OKUYAN, id: 34, islemler: [...OKUYAN.islemler, 'proses.oku'] };
const sopAdimi = { sira: 1, baslik: 'Programı doğrula', metin: null, kontrol: 'onay', zorunlu: true, medyaSayisi: 0 };
const sopOp = (opNo: number, kaynak: ParcaSopCevabi['operasyonlar'][number]['kaynak'], taslak: boolean) => ({
  opNo, ad: `Op ${String(opNo)}`, fason: false, operasyonTipi: { id: 1, ad: 'CNC işleme' }, kaynak, varsayilan: null,
  talimat: kaynak === 'elle' ? { surum: 2, koken: null } : null, taslak: taslak ? { surum: 1 } : null, adimlar: kaynak === 'elle' ? [sopAdimi] : [],
});
const SOP = {
  malzeme: { no: 1, kod: 'HM-MET-C45-0001', ad: 'Örnek çubuk' }, rota: { revizyon: 'B' },
  // Op 40 fasondur: talimatı yok ama eksik sayılmaz (talimat fason belgesindedir).
  operasyonlar: [sopOp(10, 'elle', false), sopOp(20, 'yok', true), sopOp(30, 'yok', false), { ...sopOp(40, 'yok', false), fason: true }],
} satisfies ParcaSopCevabi;

describe('3957 malzeme sayfası: Üretim sekmesinde SOP', () => {
  test('proses okuyan SOP kartını görür: rota revizyonu, eksik (fason hariç) ve taslak talimat sayısı, SOP sayfasına geçiş', async () => {
    const istekler = sunucuKur(SOPCU, { 'GET /proses/sop': () => json(200, SOP) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=uretim');
    expect(await screen.findByText('2 operasyonda talimat yok')).toBeTruthy();
    expect(screen.getByText('Rota rev B · 4 operasyon')).toBeTruthy();
    expect(screen.getByText('1 taslak talimat')).toBeTruthy();
    expect(screen.getByRole('link', { name: "SOP'yi aç" }).getAttribute('href')).toBe('/proses/sop?malzemeNo=1');
    expect(istekler.filter((i) => i.yol.startsWith('/proses/')).map((i) => i.yol)).toEqual(['/proses/sop?malzemeNo=1']);
    expect(istekler.some((i) => i.yol.startsWith('/rota/') || i.yol.startsWith('/adimli-emirler'))).toBe(false);
  });

  test('proses okumayan SOP kartını görmez, uç çağrılmaz; rotası olmayan parçada kart nedenini söyler', async () => {
    const istekler = sunucuKur(ROTACI, { 'GET /rota/urunler/1': () => json(200, ROTA) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=uretim');
    expect(await screen.findByText('Bu ürünün rotası yok.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: "SOP'yi aç" })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/proses/'))).toBe(false);
    cleanup();
    sunucuKur(SOPCU, { 'GET /proses/sop': () => json(200, { ...SOP, rota: null, operasyonlar: [] }) });
    yeniEkranAc('/malzemeler/kart/mornek1?sekme=uretim');
    expect(await screen.findByText('Yürürlükte rota yok; SOP rotanın operasyonlarından kurulur.')).toBeTruthy();
  });
});
