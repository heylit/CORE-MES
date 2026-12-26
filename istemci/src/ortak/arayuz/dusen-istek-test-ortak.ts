import { cleanup, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';

// Testlerin ortak kurulumu: ekranın sağlam açılışta okuduğu her adresi bulur ve ekranı her seferinde biri düşmüş olarak yeniden açar.
// Ekrana yeni bir istek eklenip hatası söylenmezse test o adresle düşer; adres listesi elle tutulmaz.
export interface DusenIstekDenemesi {
  // Sağlam cevap (/api'siz adresle).
  sunucu: (yol: string) => Response;
  ciz: () => unknown;
  // Ekranın sağlam açılışta oturduğunu söyleyen beklenti.
  oturdu: () => void;
  // Düşünce başka parçanın sessiz kalacağı bilinen adresler (oturum, kabuk).
  haric: RegExp;
  // Eksik veriyle kurulmaması gereken cümle ve sayılar.
  yasak: RegExp;
}

const hata = (durum: number): Response => new Response(JSON.stringify(durum === 403 ? { kod: 'YETKI', mesaj: 'Bu işlem için yetkiniz yok.' } : { kod: 'SUNUCU', mesaj: 'Beklenmeyen bir hata oluştu.' }), { status: durum });

export async function herIstegiDusur(d: DusenIstekDenemesi): Promise<string[]> {
  const okunan = new Set<string>();
  const kur = (dusen: string | null, durum = 500): void => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
      const yol = adres.replace(/^\/api/, '');
      const yalin = yol.split('?')[0]!;
      if ((istek?.method ?? 'GET') === 'GET' && dusen === null && !d.haric.test(yalin)) okunan.add(yalin);
      return yalin === dusen ? hata(durum) : d.sunucu(yol);
    }));
  };
  kur(null);
  d.ciz();
  await waitFor(d.oturdu);
  cleanup();
  const adresler = [...okunan].sort();
  for (const yol of adresler) for (const durum of [500, 403]) {
    kur(yol, durum);
    d.ciz();
    await waitFor(() => {
      expect(document.body.textContent, `${yol} ${String(durum)}: ekran isteğin düştüğünü söylemiyor`).toMatch(durum === 403 ? /yetkiniz yok|alınamadı/i : /alınamadı|beklenmeyen bir hata/i);
      expect(document.body.textContent, `${yol} ${String(durum)}: gelmeyen veri "yok" ya da 0 yazıldı`).not.toMatch(d.yasak);
    });
    cleanup();
  }
  return adresler;
}
