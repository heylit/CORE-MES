import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import type { BakilacakIslerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { bakilacakIslerListesiniKur } from '../../../ortak/arayuz/bakilacak-isler-yuvasi.tsx';
import { kmAc, OKUYAN } from './test-ortak.tsx';

// 5515: "Bakılacak işler" sekmesi yalnız son gecenin hesabı tamamsa ve satır yoksa gizlenir. Liste stoktan gelir, burada yalnız yeri sınanır.
const ZAMAN = '2026-03-04T02:10:00+03:00';
const SATIR: BakilacakIslerCevabi['satirlar'][number] = { anahtar: 'a', neden: 'karismis', once: true, emirId: 1, emirNo: 'ORN-IS-1', opNo: 10, miktar: '1', birim: null, malzemeId: null, sevkEdildi: false, elde: true, ayrinti: [] };
const sekmeler = async () => within(await screen.findByRole('tablist', { name: 'Bölümün sayfaları' })).getAllByRole('tab').map((s) => s.textContent);
const goster = (gorunum: string, cevap: BakilacakIslerCevabi | null) => kmAc(gorunum, OKUYAN, {}, {
  uc: (yontem, yol) => (yontem === 'GET' && yol === '/stok/bakilacak-isler' ? new Response(JSON.stringify(cevap ?? { kod: 'HATA', mesaj: 'ORN' }), { status: cevap === null ? 500 : 200 }) : null),
});

describe('Bakılacak işler sekmesi (5515)', () => {
  beforeEach(() => { bakilacakIslerListesiniKur(() => <p>ORN liste</p>); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it.each<[string, BakilacakIslerCevabi | null, boolean]>([
    ['satır varken', { zaman: ZAMAN, guncel: true, satirSayisi: 1, satirlar: [SATIR] }, true],
    ['hesap hiç yapılmamışken', { zaman: null, guncel: false, satirSayisi: 0, satirlar: [] }, true],
    ['son gecenin hesabı düşmüşken', { zaman: ZAMAN, guncel: false, satirSayisi: 0, satirlar: [] }, true],
    ['liste okunamazken', null, true],
    ['hesap tamam ve satır yokken', { zaman: ZAMAN, guncel: true, satirSayisi: 0, satirlar: [] }, false],
  ])('%s', async (_ad, cevap, gorunur) => {
    goster('lot-kabul', cevap);
    if (gorunur) expect(await screen.findByRole('tab', { name: 'Bakılacak işler' }, { timeout: 5000 })).toBeTruthy();
    else { await screen.findByRole('tab', { name: 'Muayeneler' }); expect(await sekmeler()).not.toContain('Bakılacak işler'); }
  });

  it('liste okunamayınca söylenir; başka bölümde liste hiç istenmez', async () => {
    const isler = goster('lot-kabul', null);
    expect(await screen.findByText('Bakılacak işler listesi alınamadı.', {}, { timeout: 5000 })).toBeTruthy();
    const istendi = (s: typeof isler) => s.fetch.mock.calls.some(([a]) => String(a).endsWith('/stok/bakilacak-isler'));
    expect(istendi(isler)).toBe(true);
    cleanup();
    const parca = goster('parcalar', null);
    await screen.findByRole('tablist', { name: 'Bölümün sayfaları' });
    expect(istendi(parca)).toBe(false);
  });

  it('adresi stoktan gelen listeyi açar; satır yokken de açık sayfanın sekmesi durur', async () => {
    goster('bakilacak-isler', { zaman: ZAMAN, guncel: true, satirSayisi: 0, satirlar: [] });
    expect(await screen.findByText('ORN liste')).toBeTruthy();
    expect(await sekmeler()).toEqual(['Kalite işleri', 'Bakılacak işler', 'Lot kabul (AQL)', 'Muayeneler']);
  });
});
