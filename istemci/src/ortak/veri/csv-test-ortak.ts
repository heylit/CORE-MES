import { vi } from 'vitest';
import { fireEvent, waitFor, within } from '@testing-library/react';

// Sayfalanan listenin CSV denemesi: `n` kaydı istenen sayfa ve boyla veren sahte uç cevabı.
export function sayfaVer<S>(yol: string, n: number, satir: (i: number) => S, { ilkSayfa = 1, boy = 50 }: { ilkSayfa?: number; boy?: number } = {}): { satirlar: S[]; toplam: number; sayfa: number; sayfaBoyu: number } {
  const p = new URLSearchParams(yol.split('?')[1]);
  const sayfaBoyu = Number(p.get('sayfaBoyu') ?? boy);
  const sayfa = Number(p.get('sayfa') ?? ilkSayfa);
  const bas = (sayfa - ilkSayfa) * sayfaBoyu;
  return { satirlar: Array.from({ length: Math.max(0, Math.min(sayfaBoyu, n - bas)) }, (_, i) => satir(bas + i + 1)), toplam: n, sayfa, sayfaBoyu };
}

// Tablonun "CSV dışa aktar"ına basar, inen dosyanın başlıksız satırlarını verir. `ad`: inen dosyanın adının başı; `kap`: sayfada birden çok tablo varsa bakılacak bölüm.
export async function csvSatirlari(ad: string, kap: HTMLElement = document.body): Promise<string[]> {
  const bloblar: Blob[] = [];
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { bloblar.push(b); return 'blob:orn'; }, revokeObjectURL: () => undefined }));
  const adlar: string[] = [];
  const bas = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { adlar.push(this.download); });
  try {
    if (within(kap).queryByRole('button', { name: 'CSV dışa aktar' }) === null) fireEvent.click(kap.querySelector('.tc-tablo-gorunum button') as HTMLElement);
    fireEvent.click(within(kap).getByRole('button', { name: 'CSV dışa aktar' }));
    await waitFor(() => { if (bloblar.length !== 1) throw new Error('CSV inmedi'); });
  } finally {
    bas.mockRestore();
  }
  if (!adlar[0]?.startsWith(`${ad}-`)) throw new Error(`dosya adı: ${String(adlar[0])}`);
  const metin = await new Promise<string>((coz, red) => {
    const o = new FileReader();
    o.onload = () => { coz(String(o.result)); };
    o.onerror = () => { red(new Error('CSV okunamadı')); };
    o.readAsText(bloblar[0] as Blob);
  });
  return metin.split('\r\n').slice(1);
}
