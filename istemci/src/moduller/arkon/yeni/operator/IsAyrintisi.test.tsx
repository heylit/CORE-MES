import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AdimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { IsAyrintisi, rotaOzeti } from './IsAyrintisi.tsx';
import type { Is } from './tipler.ts';

// 4240 D1: İş ayrıntısı penceresi, İşler sekmesi. Öteki emirlerin rotası terminal ucundan okunur (burada sahte); adlar uydurmadır (ORN-).
vi.mock('../../../../ortak/veri/api.ts', async (asil) => ({
  ...(await asil<Record<string, unknown>>()),
  api: { get: vi.fn(() => Promise.resolve({ emirId: 9905, adimlar: [adim(99510, 10, 'Testere', 'bitti'), adim(99520, 20, 'Torna', 'onceki')] })) },
}));

vi.mock('../../baglanti.ts', async (asil) => ({ ...(await asil<Record<string, unknown>>()), useIsMalzemeDurumu: () => ({ durum: null, istasyonId: null }) }));

afterEach(cleanup);

type Adim = AdimDurumuTerminalCevabi['adimlar'][number];
function adim(isEmriId: number, opNo: number, ad: string, statu: Adim['statu']): Adim {
  return { isEmriId, opNo, ad, statu, elle: false, yuzde: statu === 'bitti' ? 100 : 0, nedenler: [], tedarik: [] };
}
const is = (no: string, state: Is['state'], emirId: number, ek: Partial<Is> = {}): Is => ({
  no, part: `ORN parça ${no}`, op: 'Op 20 · Torna', state, due: '2026-12-11', target: 60, good: 12, scrap: 0, pins: [],
  pkg: { id: `pk-${no}`, no, part: `ORN parça ${no}`, partNo: 'ORN-PRC-2', rev: 'A', proje: 'ORN-PRJ-07', op: 'Op 20', tmi: { emirId, isEmriId: emirId * 10 } },
  ...ek,
} as unknown as Is);
// Biten iş bilerek açık işlerin arasında: tablo onu sona taşımazsa sıra testi kırmızı olur.
const ISLER = [is('UE-ORN-50', 'running', 9904), is('UE-ORN-47', 'done', 9907), is('UE-ORN-51', 'queued', 9905), is('UE-ORN-52', 'queued', 9906, { urgent: true })];
const EKRAN_ROTASI: AdimDurumuTerminalCevabi = { emirId: 9904, adimlar: [adim(1, 10, 'Testere', 'bitti'), adim(2, 20, 'Freze', 'uretimde'), adim(3, 30, 'Delik', 'onceki')] };

function ciz(ek: { onizleme?: boolean; benim?: number; suzgec?: 'istasyon' | 'benim'; sekme?: 'aktif' | 'isler' | 'rota' | 'bildirim'; rotaIsi?: number; rotaHatasi?: boolean; eylemler?: Parameters<typeof IsAyrintisi>[0]['eylemler'] } = {}) {
  const olan: string[] = [];
  const liste = Array.from({ length: ek.benim ?? 0 }, (_, i) => ({
    emirId: 9800 + i, isEmriId: 1, istasyon: i === 0 ? 'ORN-TORNA-1' : 'ORN-T1', istasyonAd: 'ORN istasyon', mc: null, makineAd: null, emirNo: `UE-ORN-8${String(i)}`, opNo: 10,
  }));
  render(
    <IsAyrintisi isimYok={() => olan.push('isimYok')} istasyon="ORN-TORNA-1" isler={ISLER} ekranda={0} siradaki="pk-UE-ORN-51" rota={{ emirId: 9904, v: EKRAN_ROTASI }}
      yer={(i) => ({ istasyon: 'ORN-TORNA-1', makine: i === 3 ? null : 'ORN-CNC-01', makineAd: null })}
      neden={(i) => (ISLER[i]?.no === 'UE-ORN-51' ? 'Planda 2. · başlangıç 14:30' : null)}
      gec={(i) => olan.push(`gec:${String(i)}`)} kapat={() => olan.push('kapat')} onizleme={ek.onizleme ?? false}
      sekme={ek.sekme ?? 'isler'} sekmeYaz={(x) => olan.push(`sekme:${x}`)}
      aktif={{
        bilgi: { is: ISLER[0]!, durum: null, adim: { sira: 2, toplam: 3 }, yer: { istasyon: 'ORN-TORNA-1', makine: 'ORN-CNC-01', makineAd: null }, operator: 'ORN Operatör', hatali: 2, kalan: 5, toplam: 10, sonCevrim: null, ilk: { acik: false, sayilan: 0 }, since: null, simdi: 0 },
        resim: () => olan.push('resim'), talimat: () => olan.push('talimat'),
      }}
      rotaIsi={{ secili: ek.rotaIsi ?? 0, sec: (i) => olan.push(`rotaSec:${String(i)}`), ekranHatasi: ek.rotaHatasi ?? false }}
      bildirim={{ satirlar: [{ anahtar: 'hz', simge: 'x', metin: 'ORN eksik', ton: 'durdu', ac: () => olan.push('hz') }, { anahtar: 'not', simge: 'alert', metin: 'ORN not', ton: 'ayar' }], ek: null, ekSayisi: 3 }}
      eylemler={ek.eylemler}
      benim={{ liste: liste as never, ortam: { istasyon: 'ORN-TORNA-1', ekrandaki: null, gecilebilir: [] }, gec: (s) => olan.push(`benim:${s.emirNo}`), suzgec: ek.suzgec ?? 'istasyon', suzgecYaz: () => olan.push('suzgec') }} />,
  );
  return olan;
}
const satir = (no: string) => screen.getAllByText(no).map((e) => e.closest('tr')).find((t) => t !== null)!;

describe('İş ayrıntısı · İşler (4240 D1)', () => {
  it('5148: "İşim listede yok" tablonun altındadır; salt okunur önizlemede yoktur', () => {
    const olan = ciz();
    fireEvent.click(screen.getByRole('button', { name: 'İşim listede yok' }));
    expect(olan).toEqual(['isimYok']);
    cleanup();
    ciz({ onizleme: true });
    expect(screen.queryByRole('button', { name: 'İşim listede yok' })).toBeNull();
  });

  it('başlık istasyonu yazar; açık işler sırayla, biten iş en altta ayrı grupta; ekranda, sıradaki ve acil etiketli', () => {
    ciz();
    expect(screen.getByRole('dialog', { name: 'İş ayrıntısı · ORN-TORNA-1' })).toBeTruthy();
    const satirlar = screen.getAllByRole('row').map((r) => r.textContent ?? '');
    const sira = ['UE-ORN-50', 'UE-ORN-51', 'UE-ORN-52', 'Biten işler', 'UE-ORN-47'].map((m) => satirlar.findIndex((t) => t.includes(m)));
    expect(sira.every((x, i) => x >= 0 && (i === 0 || x > sira[i - 1]!))).toBe(true);
    expect(satir('UE-ORN-50').textContent).toContain('Ekranda');
    expect(satir('UE-ORN-51').textContent).toContain('Sıradaki');
    expect(satir('UE-ORN-51').textContent).toContain('Planda 2. · başlangıç 14:30');
    expect(satir('UE-ORN-52').textContent).toContain('Acil');
    expect(within(satir('UE-ORN-52')).getByText('Seçilmedi')).toBeTruthy();
    expect(within(satir('UE-ORN-51')).getByText('12 / 60')).toBeTruthy();
    expect(within(satir('UE-ORN-51')).getByText('11.12.2026')).toBeTruthy();
  });

  it('ekrandaki işin rotası terminalin okuduğundan, öteki işinki uçtan; okunmamış rota boş kalır', async () => {
    ciz();
    expect(within(satir('UE-ORN-50')).getByText('1/3')).toBeTruthy();
    await waitFor(() => { expect(within(satir('UE-ORN-51')).getByText('1/2')).toBeTruthy(); });
    expect(rotaOzeti(undefined)).toBeNull();
    expect(rotaOzeti({ emirId: 1, adimlar: [] })).toBeNull();
  });

  it('Başlat yalnız başlayabilen iş seçiliyken vardır, pencereyi kapatıp işi başlatır; engelde kapalıdır ve nedeni yazar', () => {
    const basla: number[] = [];
    const olan = ciz({ eylemler: { dugme: (i) => (i === 0 ? null : { tur: 'baslat', engel: i === 3 ? 'Emir beklemede · ORN' : null }), baslat: (i) => { basla.push(i); } } });
    const dugme = () => screen.queryByRole<HTMLButtonElement>('button', { name: 'Başlat' });
    expect(dugme()).toBeNull();
    fireEvent.click(satir('UE-ORN-50'));
    expect(dugme()).toBeNull();
    fireEvent.click(satir('UE-ORN-52'));
    expect(dugme()!.disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('Emir beklemede · ORN');
    fireEvent.click(satir('UE-ORN-51'));
    fireEvent.click(dugme()!);
    expect([olan, basla]).toEqual([['kapat'], [2]]);
  });

  it('satıra dokunmak yalnız seçer; ekrandaki iş seçiliyken geçiş kapalı; Bu işe geç pencereyi kapatıp o işe geçer', () => {
    const olan = ciz();
    const gec = screen.getByRole('button', { name: 'Bu işe geç' }) as HTMLButtonElement;
    expect(gec.disabled).toBe(true);
    fireEvent.click(satir('UE-ORN-50'));
    expect(gec.disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('zaten ekranda');
    expect(gec.getAttribute('aria-describedby')).toBe(screen.getByRole('status').id);
    // Telefonda yalnız kısa neden görünür (CSS); kısa yazı yalnız ekrandaki iş seçiliyken çizilir (Test bakışı 4240-D4 önerisi).
    expect(screen.getByRole('status').querySelector('.tc-ay1-ia-alt-kisa')?.textContent).toBe('Zaten ekranda');
    expect(screen.getByRole('status').hasAttribute('data-neden')).toBe(true);
    expect(olan).toEqual([]);
    fireEvent.click(satir('UE-ORN-51'));
    expect(satir('UE-ORN-51').querySelector('[data-ia-secili]')).not.toBeNull();
    expect(screen.getByRole('status').textContent).toContain('UE-ORN-51');
    expect(screen.getByRole('status').textContent).not.toContain('zaten ekranda');
    expect(screen.getByRole('status').querySelector('.tc-ay1-ia-alt-kisa')).toBeNull();
    expect(screen.getByRole('status').hasAttribute('data-neden')).toBe(false);
    expect(olan).toEqual([]);
    fireEvent.click(gec);
    expect(olan).toEqual(['kapat', 'gec:2']);
  });

  it('önizlemede geçiş düğmesi yoktur', () => {
    ciz({ onizleme: true });
    expect(screen.queryByRole('button', { name: 'Bu işe geç' })).toBeNull();
  });

  it('kişinin başka çalışan işi varken Bu istasyon / Benim işlerim süzgeci görünür, yoksa görünmez', () => {
    ciz({ benim: 2 });
    expect(screen.getByRole('button', { name: /Benim işlerim/ })).toBeTruthy();
    cleanup();
    ciz();
    expect(screen.queryByRole('button', { name: /Benim işlerim/ })).toBeNull();
  });

  it('Benim işlerim süzgecinde bu istasyondaki işe dokunmak pencereyi kapatıp o işe geçer; geçiş düğmesi yoktur', () => {
    const olan = ciz({ benim: 2, suzgec: 'benim' });
    expect(screen.queryByRole('button', { name: 'Bu işe geç' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /UE-ORN-80/ }));
    expect(olan).toEqual(['kapat', 'benim:UE-ORN-80']);
  });

  it('Aktif iş sekmesi ekrandaki işin formunu gösterir; resim ve talimat pencereyi kapatıp açılır, Rotayı gör ekrandaki işin rotasına geçer (4240 D2, D3)', () => {
    const olan = ciz({ sekme: 'aktif' });
    expect(screen.getByRole('region', { name: 'Kimlik' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bu işe geç' })).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Teknik resim' }));
    fireEvent.click(screen.getByRole('button', { name: 'Talimatlar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rotayı gör' }));
    expect(olan).toEqual(['kapat', 'resim', 'kapat', 'talimat', 'rotaSec:0', 'sekme:rota']);
    fireEvent.click(screen.getByRole('tab', { name: /İşler/ }));
    expect(olan.at(-1)).toBe('sekme:isler');
  });

  it('Bildirimler sekmesi sayıyla görünür; bildirim tablosu açılır, geçiş düğmesi yok (4240 D5)', () => {
    const olan = ciz({ sekme: 'bildirim' });
    // Sayı yalnız tablo satırlarıdır; altındaki bant ve kartlar (ekSayisi 3) sayılmaz (Test bakışı 4240-D5 madde 3).
    expect(screen.getByRole('tab', { name: /Bildirimler/ }).textContent).toBe('Bildirimler2 (2)');
    expect(screen.getByRole('table', { name: 'İşin bildirimleri' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bu işe geç' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ORN eksik · aç' }));
    expect(olan).toEqual(['kapat', 'hz']);
  });

  it('İşler sekmesinde form yok, tablo var', () => {
    ciz();
    expect(screen.queryByRole('region', { name: 'Kimlik' })).toBeNull();
    expect(screen.getByRole('table')).toBeTruthy();
  });

  it('Rota sekmesi seçili işin rotasını tabloda gösterir; geçiş düğmesi ve alt çubuk yoktur (4240 D3)', () => {
    const olan = ciz({ sekme: 'rota' });
    expect(screen.getByRole('combobox', { name: 'Rotası gösterilen iş' })).toBeTruthy();
    expect(screen.getAllByRole('row').some((r) => r.textContent?.includes('Freze'))).toBe(true);
    expect(screen.queryByRole('button', { name: 'Bu işe geç' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Teknik resim' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Kimlik' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Aktif iş/ }));
    expect(olan.at(-1)).toBe('sekme:aktif');
  });
});
