import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import type { AnaSayfaKaynagi, Masaustu } from '../../rota/ana-sayfa.ts';
import { depoBelleginiSifirla } from '../../veri/tercih-deposu.ts';
import type { KaynakVerisi } from '../pano-baglami.ts';
import { useCamAyari } from './cam.ts';
import type { WidgetTanimi } from './dizilim.ts';
import { ERTELEME_MS } from './erteleme.ts';
import type { KaynakDurumu } from './kaynak-verisi.tsx';
import { SiradakiKart, SiradakiKucuk, YENI_MS, useSiradaki } from './SiradakiIs.tsx';

const SIMDI = Date.parse('2026-03-04T09:00:00Z');
const kaynak = (anahtar: string, sira: number, masaustu: Masaustu = 'evet') => ({ anahtar, tur: 'is', baslik: `K ${anahtar}`, simge: 'box', sira, masaustu, kaynak: () => null }) as AnaSayfaKaynagi;
const TANIM: WidgetTanimi = { anahtar: 'bugun-dikkat', ad: 'Bugün dikkat', simge: 'bolt', yol: '/', genis: true, kaynaklar: [kaynak('a', 1), kaynak('b', 2), kaynak('c', 3, 'sade')] };
const kalem = (anahtar: string, ek: Partial<IsKalemi> = {}): IsKalemi => ({ anahtar, baslik: `İş ${anahtar}`, ayrinti: null, aciliyet: 'bugun', sonTarih: null, yol: `/${anahtar}`, eylem: 'Aç', neden: null, ...ek });
type Veri = Record<string, KaynakVerisi>;

function Sahne({ veri, simdi, kisi, kucuk, okuma }: { veri: Veri; simdi: number; kisi: number; kucuk: boolean; okuma: KaynakDurumu | undefined }) {
  const durum = useSiradaki(TANIM, new Map(Object.entries(veri)), kisi, simdi, kucuk ? 'kucuk' : 'kart');
  const Kart = kucuk ? SiradakiKucuk : SiradakiKart;
  return <MemoryRouter><Kart durum={durum} okuma={okuma} simdi={simdi} /></MemoryRouter>;
}
// Veri nesnesi değişmedikçe aynı harita: gerçek pencerede de öyledir.
function kur(ilk: Veri, { kisi = 7, kucuk = false }: { kisi?: number; kucuk?: boolean } = {}) {
  vi.spyOn(Date, 'now').mockReturnValue(SIMDI);
  let son = { veri: ilk, simdi: SIMDI, kucuk, okuma: undefined as KaynakDurumu | undefined };
  const r = render(<Sahne {...son} kisi={kisi} />);
  return { ...r, degis: (yeni: Partial<typeof son>) => { son = { ...son, ...yeni }; r.rerender(<Sahne {...son} kisi={kisi} />); } };
}
const baslik = () => screen.getByRole('heading').textContent;
const sonra = () => { fireEvent.click(screen.getByRole('button', { name: 'Sonra' })); };
const duyuru = () => screen.getByRole('status').textContent;
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); depoBelleginiSifirla(); });

describe('sıradaki iş kartı', () => {
  it('Ana sayfanın sırasıyla gezilir: aciliyet, tarih, kaynağın sırası (5699 K1)', () => {
    kur({ a: [kalem('a1'), kalem('a2', { aciliyet: 'bekliyor' })], b: [kalem('b1'), kalem('b2', { aciliyet: 'gecikmis' }), kalem('b3', { sonTarih: '2026-03-05T09:00:00Z' })], c: [] });
    const gorulen = [baslik()];
    for (let i = 0; i < 4; i += 1) { fireEvent.click(screen.getByRole('button', { name: 'Sonraki iş' })); gorulen.push(baslik()); }
    expect(gorulen).toEqual(['İş b2', 'İş a2', 'İş b3', 'İş a1', 'İş b1']);
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki iş' }));
    expect(baslik()).toBe('İş b2');
  });

  it('adsız hâli olmayan iş ne yazılır ne sayılır; olan yalnız adsız başlığıyla durur (5699 K2, T10)', () => {
    const { container, degis } = kur({ a: [], b: [], c: [kalem('c1', { baslik: 'ORN Gizli Firma', ayrinti: 'ORN Gizli Kişi' })] });
    expect(baslik()).toBe('Bekleyen işiniz yok');
    degis({ veri: { a: [], b: [], c: [kalem('c1', { baslik: 'ORN Gizli Firma', ayrinti: 'ORN Gizli Kişi' }), kalem('c2', { baslik: 'ORN Gizli Firma 2', sade: 'ORN-SIP-2 onay bekliyor', ayrinti: 'ORN Gizli Kişi', neden: 'ORN Gizli Kişi' })] } });
    expect(baslik()).toBe('ORN-SIP-2 onay bekliyor');
    expect(screen.queryByText('1/2')).toBeNull();
    expect(container.innerHTML).not.toContain('Gizli');
  });

  it('okunuyor, alınamadı, bir kısmı alınamadı ve iş yok ayrı yazılır (5699 K3)', () => {
    const { degis } = kur({});
    expect(baslik()).toBe('İşleriniz okunuyor…');
    degis({ veri: { a: null, b: null, c: null } });
    expect(baslik()).toBe('İşleriniz alınamadı');
    degis({ veri: { a: null, b: [], c: [] } });
    expect(baslik()).toBe('Bazı işler alınamadı');
    degis({ veri: { a: [], b: [], c: [] } });
    expect(baslik()).toBe('Bekleyen işiniz yok');
    degis({ veri: { a: null, b: [kalem('b1')], c: [] } });
    expect(screen.getByText('Bazı işler alınamadı')).toBeTruthy();
  });

  it('okuma düşünce son iş durur, eskidiği saatiyle yazar (5699 T2)', () => {
    const { degis } = kur({ a: [kalem('a1')], b: [], c: [] });
    degis({ okuma: { hata: true, saat: SIMDI } });
    expect(baslik()).toBe('İş a1');
    expect(screen.getByText(/^Yenilenemedi, son değer \d\d:\d\d$/)).toBeTruthy();
  });

  it('Sonra bir saat çeker, sayfa yenilense de; hepsi çekilince ne zaman döneceği yazar (5699 K4, T7)', () => {
    const veri = { a: [kalem('a1'), kalem('a2')], b: [], c: [] };
    const ilk = kur(veri);
    sonra();
    expect(baslik()).toBe('İş a2');
    ilk.unmount();
    depoBelleginiSifirla();
    const { degis } = kur(veri);
    expect(baslik()).toBe('İş a2');
    sonra();
    expect(baslik()).toBe('2 iş ertelendi');
    expect(screen.getByText(/^İlki \d\d:\d\d olunca geri gelir\.$/)).toBeTruthy();
    degis({ simdi: SIMDI + ERTELEME_MS + 1 });
    expect(baslik()).toBe('İş a1');
    expect(duyuru()).toBe('');
  });

  it('dönüş ertesi güne kalıyorsa yarın yazar; Şimdi göster hemen getirir (5699 T6)', () => {
    kur({ a: [kalem('a1')], b: [], c: [] });
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-03-04T20:30:00Z'));
    sonra();
    cleanup();
    vi.restoreAllMocks();
    render(<Sahne veri={{ a: [kalem('a1')], b: [], c: [] }} simdi={Date.parse('2026-03-04T20:30:00Z')} kisi={7} kucuk={false} okuma={undefined} />);
    expect(screen.getByText(/^yarın \d\d:\d\d olunca/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Şimdi göster' }));
    expect(baslik()).toBe('İş a1');
    expect(document.activeElement?.closest('.tc-wg-ms-kart')).toBeTruthy();
  });

  it('ertelenen iş listeden düşüp geri gelirse beklemez; başka kişiye erteleme geçmez (5699 T5, K6)', () => {
    const { degis } = kur({ a: [kalem('a1'), kalem('a2')], b: [], c: [] });
    sonra();
    degis({ veri: { a: [kalem('a2')], b: [], c: [] } });
    degis({ veri: { a: [kalem('a1'), kalem('a2')], b: [], c: [] } });
    // Odak kartta: kişinin baktığı iş yerinde durur, dönen iş sayılır.
    expect(screen.getByText('2/2')).toBeTruthy();
    sonra();
    cleanup();
    kur({ a: [kalem('a1'), kalem('a2')], b: [], c: [] }, { kisi: 8 });
    expect(screen.getByText('1/2')).toBeTruthy();
  });

  it('gezerken gelen daha acil iş öne geçer ve bir kez duyurulur; acil değilse kişi yerinde kalır (5699 K7, T11)', () => {
    const veri = (ek: IsKalemi[]) => ({ a: [kalem('a1'), kalem('a2'), ...ek], b: [], c: [] });
    const { degis } = kur(veri([]));
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki iş' }));
    degis({ veri: veri([kalem('a0', { sonTarih: '2026-03-05T09:00:00Z' })]) });
    expect(baslik()).toBe('İş a2');
    expect(duyuru()).toBe('');
    const acil = [kalem('a9', { aciliyet: 'gecikmis' })];
    degis({ veri: veri(acil) });
    expect(baslik()).toBe('İş a9');
    const dugum = screen.getByRole('status').firstChild;
    expect(duyuru()).toBe('Daha acil yeni iş geldi');
    for (let i = 1; i <= 15; i += 1) degis({ veri: veri(acil), simdi: SIMDI + i * 60_000 });
    expect(screen.getByRole('status').firstChild).toBe(dugum);
  });

  it('açılışta art arda gelen ve bağlantı düzelince okunan kaynağın işi yeni sayılmaz (5699 K7)', () => {
    const { degis } = kur({ b: [kalem('b1')] });
    degis({ veri: { a: null, b: [kalem('b1')], c: [] } });
    degis({ veri: { a: [kalem('a1', { aciliyet: 'gecikmis' })], b: [kalem('b1')], c: [] } });
    expect(baslik()).toBe('İş a1');
    expect(duyuru()).toBe('');
  });

  it('imleç ya da odak karttayken kart değişmez, yeni iş düğmede bekler (5699 T1)', () => {
    vi.useFakeTimers();
    try {
      const { degis } = kur({ a: [kalem('a1')], b: [], c: [] });
      const kart = screen.getByRole('region', { name: 'Sıradaki iş' });
      fireEvent.pointerEnter(kart);
      degis({ veri: { a: [kalem('a1'), kalem('a9', { aciliyet: 'gecikmis' })], b: [], c: [] } });
      expect(baslik()).toBe('İş a1');
      expect(screen.getByRole('link').getAttribute('href')).toBe('/a1');
      expect(duyuru()).toBe('Daha acil yeni iş geldi');
      fireEvent.click(screen.getByRole('button', { name: 'Daha acil yeni iş geldi' }));
      expect(baslik()).toBe('İş a9');
      degis({ veri: { a: [kalem('a1'), kalem('a9', { aciliyet: 'bekliyor' }), kalem('a8', { aciliyet: 'gecikmis' })], b: [], c: [] } });
      expect(baslik()).toBe('İş a9');
      (document.activeElement as HTMLElement).blur();
      fireEvent.pointerLeave(kart);
      act(() => { vi.runAllTimers(); });
      expect(baslik()).toBe('İş a8');
    } finally { vi.useRealTimers(); }
  });

  it('bakılan iş listeden düşünce yerine sıradaki gelir (5699 K8)', () => {
    const { degis } = kur({ a: [kalem('a1'), kalem('a2'), kalem('a3')], b: [], c: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki iş' }));
    degis({ veri: { a: [kalem('a1'), kalem('a3')], b: [], c: [] } });
    expect(baslik()).toBe('İş a3');
    degis({ veri: { a: [], b: [], c: [] } });
    expect(baslik()).toBe('Bekleyen işiniz yok');
  });

  it('küçük hâlde en acil iş, düğmesi ve kalan sayısı; erteleme, okunamama ve iş yok üç ayrı yazı (5699 K5, T4)', () => {
    const { degis } = kur({ a: [kalem('a1'), kalem('a2', { aciliyet: 'gecikmis' })], b: [], c: [] }, { kucuk: true });
    expect(screen.getByRole('link', { name: 'Aç: İş a2' }).getAttribute('href')).toBe('/a2');
    expect(screen.getByText('Gecikmiş, 1 iş daha')).toBeTruthy();
    degis({ veri: { a: [], b: [], c: [] } });
    expect(screen.getByText('Bekleyen işiniz yok')).toBeTruthy();
    degis({ veri: { a: null, b: [], c: [] } });
    expect(screen.getByText('Bazı işler alınamadı')).toBeTruthy();
    cleanup();
    kur({ a: [kalem('a1')], b: [], c: [] });
    sonra();
    cleanup();
    kur({ a: [kalem('a1')], b: [], c: [] }, { kucuk: true });
    expect(screen.getByText('1 iş ertelendi')).toBeTruthy();
  });

  it('gezilip küçültülünce de, odak karttayken küçültülüp sonra acil iş gelince de küçük satır en acil iştir (5699 K5)', () => {
    const veri = { a: [kalem('a1', { aciliyet: 'bekliyor' }), kalem('a2')], b: [], c: [] };
    const { degis } = kur(veri);
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki iş' }));
    expect(baslik()).toBe('İş a2');
    act(() => { screen.getByRole('button', { name: 'Sonraki iş' }).focus(); });
    degis({ kucuk: true });
    expect(screen.getByRole('link').getAttribute('href')).toBe('/a1');
    degis({ veri: { ...veri, b: [kalem('b9', { aciliyet: 'gecikmis' })] } });
    expect(screen.getByRole('link').getAttribute('href')).toBe('/b9');
  });

  it('küçük satırda imleç ya da odak düğmedeyken bağlantı değişmez, bırakınca en acil iş gelir (5699 T1)', () => {
    vi.useFakeTimers();
    try {
      const { degis } = kur({ a: [kalem('a1')], b: [], c: [] }, { kucuk: true });
      const satir = screen.getByRole('region', { name: 'Sıradaki iş' });
      const href = () => screen.getByRole('link').getAttribute('href');
      fireEvent.pointerEnter(satir);
      degis({ veri: { a: [kalem('a1'), kalem('a9', { aciliyet: 'gecikmis' })], b: [], c: [] } });
      expect(href()).toBe('/a1');
      expect(screen.getByText('Daha acil yeni iş geldi')).toBeTruthy();
      fireEvent.pointerLeave(satir);
      act(() => { vi.runAllTimers(); });
      expect(href()).toBe('/a9');
      act(() => { screen.getByRole('link').focus(); });
      degis({ veri: { a: [kalem('a1'), kalem('a9', { aciliyet: 'bekliyor' }), kalem('a8', { aciliyet: 'gecikmis' })], b: [], c: [] } });
      expect(href()).toBe('/a9');
      act(() => { screen.getByRole('link').blur(); vi.runAllTimers(); });
      expect(href()).toBe('/a8');
    } finally { vi.useRealTimers(); }
  });

  it('imleç karttayken araya giren aynı acillikteki iş, imleç çekilince öne geçer; gezilen iş kalır (5699 K7)', () => {
    vi.useFakeTimers();
    try {
      const yakin = kalem('a0', { sonTarih: '2026-03-05T09:00:00Z' });
      const { degis } = kur({ a: [kalem('a1'), kalem('a2')], b: [], c: [] });
      const kart = screen.getByRole('region', { name: 'Sıradaki iş' });
      const cek = () => { fireEvent.pointerLeave(kart); act(() => { vi.runAllTimers(); }); };
      fireEvent.pointerEnter(kart);
      degis({ veri: { a: [kalem('a1'), kalem('a2'), yakin], b: [], c: [] } });
      expect(baslik()).toBe('İş a1');
      cek();
      expect(baslik()).toBe('İş a0');
      fireEvent.pointerEnter(kart);
      fireEvent.click(screen.getByRole('button', { name: 'Sonraki iş' }));
      cek();
      expect(baslik()).toBe('İş a1');
    } finally { vi.useRealTimers(); }
  });

  it('"Yeni" yazısı yarım saat sonra kalkar (5699 K7)', () => {
    const { degis } = kur({ a: [kalem('a1')], b: [], c: [] });
    degis({ veri: { a: [kalem('a1'), kalem('a9', { aciliyet: 'gecikmis' })], b: [], c: [] } });
    expect(screen.getByText(/^Yeni, /)).toBeTruthy();
    degis({ simdi: SIMDI + YENI_MS });
    expect(baslik()).toBe('İş a9');
    expect(screen.queryByText(/^Yeni, /)).toBeNull();
  });

  it('öteki pencerede ertelenen iş burada da çekilir; süresi dolan kayıt silinir (5699 T7)', () => {
    kur({ a: [kalem('a1'), kalem('a2')], b: [], c: [] });
    const anahtar = 'tmi-widget-ertele-7';
    const oteki = (deger: string) => { localStorage.setItem(anahtar, deger); act(() => { window.dispatchEvent(new StorageEvent('storage', { key: anahtar, newValue: deger })); }); };
    oteki(JSON.stringify({ 'a/a1': { bitis: SIMDI + ERTELEME_MS, derece: 2, adet: 0 } }));
    expect(baslik()).toBe('İş a2');
    oteki(JSON.stringify({ 'a/a1': { bitis: SIMDI - 1, derece: 2, adet: 0 } }));
    expect(baslik()).toBe('İş a1');
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki iş' }));
    sonra();
    expect(Object.keys(JSON.parse(localStorage.getItem(anahtar) ?? '{}') as object)).toEqual(['a/a2']);
  });

  it('öteki pencerede seçilen masaüstü resmi ve saydamlık burada da görünür (5699 T7)', () => {
    const { result } = renderHook(() => useCamAyari(7));
    const resim = { adres: 'data:image/jpeg;base64,AAAA', en: 64, boy: 36 };
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'tmi-widget-cam-7', newValue: JSON.stringify({ saydam: 40, resim }) })); });
    expect(result.current[0]).toEqual({ saydam: 40, resim });
  });

  it('tarayıcı saklamasa da Sonra bu pencerede çalışır (5699 T8)', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('dolu', 'QuotaExceededError'); });
    kur({ a: [kalem('a1'), kalem('a2')], b: [], c: [] });
    sonra();
    expect(baslik()).toBe('İş a2');
  });
});
