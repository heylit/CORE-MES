import { describe, expect, it, vi } from 'vitest';
import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { api } from '../../../ortak/veri/api.ts';
import { kilitleriKaydir, type KaydirmaIsi } from './motor/atolye/canli-onizleme.ts';
import { gorulenRota, komutunRotasi, type GorulenCalisma } from './gorulen-rota.ts';

// 5557: komutla giden rota, yalnız komutun andığı emirlerindir.
const c = { D: {
  siparisler: [{ id: 'E1', urun: 'U1' }, { id: 'E2', urun: 'U2' }, { id: 'E3', urun: 'U3' }],
  urunler: [{ id: 'U1', rota: [{ k: '10', opKimlik: 'a' }, { k: '20', opKimlik: 7 }] }, { id: 'U2', rota: [{ k: '10', opKimlik: 'x' }] }, { id: 'U3', rota: [{ k: '10' }] }],
} } as unknown as GorulenCalisma;
const E1 = { 10: 'a', 20: '7' }, E2 = { 10: 'x' };

describe('görülen rota (5557)', () => {
  it('komut türüne göre anılan emirler', () => {
    const k: [TaslakKomutu, unknown][] = [
      [{ tur: 'tasi', isId: 'E1.20~1', tezgah: 'T', baslangic: 1 }, { E1 }],
      [{ tur: 'elle-bol-sil', isId: 'E2.10' }, { E2 }],
      [{ tur: 'istasyon-sira', tezgah: 'T', isId: 'E1.10', sira: ['E1.10', 'E2.10'] }, { E1, E2 }],
      [{ tur: 'plana-al', emirId: 'E2', tezgah: 'T', baslangic: 1 }, { E2 }],
      [{ tur: 'yon', emirId: 'E1', yon: 'geri' }, undefined],
    ];
    for (const [x, y] of k) expect(komutunRotasi(c, x)).toEqual(y);
  });
  it('kimliği bilinmeyen rota ve okunmamış çalışma gönderilmez', () => {
    expect(gorulenRota(c, ['E3.10'])).toBeUndefined();
    expect(gorulenRota(null, ['E1.10'])).toBeUndefined();
  });
  it('kilitli adımları kaydırma ortak çalışmaya yazar; ekrandaki rotayı taşır', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ calismaSurumu: 5, oncekiSurum: 5, ileti: null });
    const calisma = { ...c, D: { ...c!.D, meta: { baslangic: '2026-10-19' } } };
    await kilitleriKaydir({ kaydet: () => Promise.resolve(5) } as never, calisma as never, [{ k: 'E1.10', tezgah: 'T', S: 40 } as KaydirmaIsi], 'Kaydırıldı');
    expect(post.mock.calls[0]![1]).toMatchObject({ adimlar: [{ isId: 'E1.10' }], gorulenRota: { E1 } });
    post.mockRestore();
  });
});
