import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AgHatasi, ApiHatasi } from './api.ts';
import { useFormKimligi } from './form-kimligi.ts';

const ret = (durum: number, kod: 'GECERSIZ' | 'CAKISMA' | 'SUNUCU', mesaj: string) => new ApiHatasi(durum, { kod, mesaj });
// Sıradaki cevaplar; hata verilen basış düşer. Dönen: her basışta gönderilen kimlik.
function kur() {
  const { result } = renderHook(() => useFormKimligi({ yalin: 'kayıt', belirtili: 'kaydı' })), giden: string[] = [];
  return { giden, bas: (cevap: unknown) => result.current((kimlik) => { giden.push(kimlik); return cevap instanceof Error ? Promise.reject(cevap) : Promise.resolve(cevap); }) };
}

describe('useFormKimligi', () => {
  it.each([['ağ hatası', new AgHatasi('ORN')], ['sunucu hatası', ret(503, 'SUNUCU', 'ORN')]])('%s: kayıt yazılmış olabilir, sonraki basış aynı kimlikle gider', async (_ad, hata) => {
    const { giden, bas } = kur();
    await expect(bas(hata)).rejects.toThrow('Cevap gelmedi; kayıt yazılmış olabilir. Değiştirmeden yeniden basarsanız ikinci kez yazılmaz.');
    await expect(bas('tamam')).resolves.toBe('tamam');
    expect(giden[1]).toBe(giden[0]);
  });

  it('yazılan kayıttan sonraki kayıt yeni kimlik alır', async () => {
    const { giden, bas } = kur();
    await bas(1); await bas(2);
    expect(giden[1]).not.toBe(giden[0]);
  });

  it('cevapsız denemeden sonra değiştirilen form nedenini yazar; cevapsız deneme yoksa sunucunun iletisi durur', async () => {
    const baska = ret(422, 'GECERSIZ', 'Bu istek kimliği başka bir istekte kullanılmış.');
    const { bas } = kur();
    await expect(bas(baska)).rejects.toBe(baska);
    await expect(bas(new AgHatasi('ORN'))).rejects.toThrow('Cevap gelmedi');
    await expect(bas(baska)).rejects.toThrow('Cevabı gelmeyen ilk deneme yazılmış; yeni kayıt açılmadı. Formu kapatın, kaydı listeden denetleyin.');
  });

  it('sunucunun reddi olduğu gibi geçer; cevapsız denemeden sonra da kimlik değişmez', async () => {
    const { giden, bas } = kur(), red = ret(409, 'CAKISMA', 'ORN ret');
    await expect(bas(new AgHatasi('ORN'))).rejects.toThrow();
    await expect(bas(red)).rejects.toBe(red);
    await bas('tamam');
    expect(new Set(giden).size).toBe(1);
  });
});
