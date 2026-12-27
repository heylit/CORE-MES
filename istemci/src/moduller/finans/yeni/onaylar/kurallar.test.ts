import { describe, expect, it } from 'vitest';
import type { OnayTalebi } from '#paylasilan/sozlesme/finans.ts';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { onayIstegiCikar } from '../veri.ts';
import { acikTalepSayisi, hedefAdi, iptalNedeniMetni, onayEylemleri, onaySirasi } from './kurallar.ts';

// Talepler uydurmadır.
const talep = (id: number, durum: OnayTalebi['durum'], talepZamani: string, talepEdenId = 1): OnayTalebi => ({
  id, tur: 'odeme', hedef: 'odeme:ekle', tutarTl: '1500.00', gerekce: 'Deneme', ayrinti: { firma: null, hesap: null, tarih: null, tutar: null, iptalNedeni: null, ayniGunTl: null, ayniGunTalepTl: null },
  talepEdenId, talepEdenAdi: 'Deneme 1', talepZamani, durum, kararVerenAdi: null, kararZamani: null, kararNotu: null, kullanimZamani: null, surum: 1,
});

describe('3971 onay kuralları', () => {
  it('hedef adı: kimlikli hedefler okunur ad alır, bilinmeyen olduğu gibi kalır', () => {
    expect(hedefAdi('odeme:ekle')).toBe('Ödeme');
    expect(hedefAdi('cek:12:karsiliksiz')).toBe('Karşılıksız çek');
    expect(hedefAdi('hesap:3:esitle')).toBe('Bakiye eşitleme');
    expect(hedefAdi('bilinmeyen:1')).toBe('bilinmeyen:1');
  });

  it('iptal nedeni gerekçeden farklıysa yazılır; aynıysa ve nedensiz eski talepte yazılmaz', () => {
    const t = talep(1, 'bekliyor', 'x');
    const nedenli = (iptalNedeni: string | null) => iptalNedeniMetni({ ...t, ayrinti: { ...t.ayrinti, iptalNedeni } });
    expect(nedenli('İki kez kesildi')).toBe('İptal nedeni: İki kez kesildi');
    expect(nedenli('Deneme')).toBeNull();
    expect(nedenli(null)).toBeNull();
  });

  it('eylemler: onaylayan başkasının bekleyen talebine karar verir, kendi talebine veremez', () => {
    const t = talep(1, 'bekliyor', '2026-10-01T07:00:00.000Z', 1);
    expect(onayEylemleri(t, 2, true)).toEqual(['onayla', 'reddet']);
    expect(onayEylemleri(t, 1, true)).toEqual(['vazgec']);
    expect(onayEylemleri(t, 2, false)).toEqual([]);
  });

  it('eylemler: onaylanan talebi yalnız talep eden uygular ya da vazgeçer; sonuçlanan talepte eylem yok', () => {
    expect(onayEylemleri(talep(1, 'onaylandi', 'x', 1), 1, false)).toEqual(['uygula', 'vazgec']);
    expect(onayEylemleri(talep(1, 'onaylandi', 'x', 1), 2, true)).toEqual([]);
    for (const d of ['reddedildi', 'kullanildi', 'vazgecildi'] as const) expect(onayEylemleri(talep(1, d, 'x', 1), 1, true)).toEqual([]);
    expect(onayEylemleri(talep(1, 'bekliyor', 'x', 1), null, true)).toEqual(['onayla', 'reddet']);
  });

  it('sıra: karar bekleyen, sonra onaylanan, sonra sonuçlananlar; grupta yeniden eskiye', () => {
    const liste = [
      talep(1, 'kullanildi', '2026-10-05T07:00:00.000Z'), talep(2, 'onaylandi', '2026-10-01T07:00:00.000Z'),
      talep(3, 'bekliyor', '2026-10-02T07:00:00.000Z'), talep(4, 'bekliyor', '2026-10-03T07:00:00.000Z'),
    ];
    expect(onaySirasi(liste).map((t) => t.id)).toEqual([4, 3, 2, 1]);
    expect(acikTalepSayisi(liste)).toBe(3);
  });

  it('onay isteği: yalnız ayrıntısında tür ve hedef olan sunucu hatasından çıkar, gövde gönderilen komutundur', () => {
    const k = { uc: 'POST /finans/odemeler', govde: { tutar: '1500', paraBirimi: 'TRY' }, tekrar: true, basari: '' } as const;
    const hata = new ApiHatasi(400, { kod: 'DOGRULAMA', mesaj: 'İkinci kişinin onayı gerekiyor.', alan: 'onayId', ayrinti: { onay: { tur: 'odeme', hedef: 'odeme:ekle' } } });
    expect(onayIstegiCikar(hata, k)).toEqual({ tur: 'odeme', hedef: 'odeme:ekle', govde: { tutar: '1500', paraBirimi: 'TRY' }, ayniGun: null });
    expect(onayIstegiCikar(new ApiHatasi(400, { kod: 'DOGRULAMA', mesaj: 'Tutar boş.', alan: 'tutar' }), k)).toBeNull();
    expect(onayIstegiCikar(new ApiHatasi(400, { kod: 'DOGRULAMA', mesaj: 'x', ayrinti: { onay: { tur: 'baska', hedef: 'odeme:ekle' } } }), k)).toBeNull();
    expect(onayIstegiCikar(new Error('ağ'), k)).toBeNull();
  });
});
