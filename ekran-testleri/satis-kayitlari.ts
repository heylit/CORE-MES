import { randomUUID } from 'node:crypto';
import type { Browser, Page } from '@playwright/test';
import { ADRES, expect } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// Satış listesi ekran testleri kendi kaydını açar: koşu sırasına ve örnek veriye bağlı kalmasın (boş listede Tablo çizilmez).
// Kayıtlar ORN- ve "Ekran testi" adlıdır; yazma oturumdaki hesabın hakkıyla API'den gider, ekran yazmaz.
export type SatisListesi = 'siparis' | 'teklif' | 'rfq';

async function firmaVeKart(page: Page): Promise<{ firmaId: number; malzemeNo: number }> {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  const kart = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar[0];
  expect(firma, 'örnek veride müşteri firması').toBeDefined();
  expect(kart, 'örnek veride satılan kart').toBeDefined();
  return { firmaId: firma!.id, malzemeNo: kart!.no };
}

const gun = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const yaz = async (page: Page, yol: string, data: unknown): Promise<{ id: number; no: string }> => {
  const c = await page.request.post(`${ADRES}/api/${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data });
  expect(c.status(), await c.text()).toBe(200);
  return await c.json() as { id: number; no: string };
};

export async function projeAc(page: Page): Promise<{ id: number }> {
  const { firmaId } = await firmaVeKart(page);
  return yaz(page, 'projeler', { ad: `Ekran testi liste ${randomUUID().slice(0, 8)}`, kategori: 'PRJ', firmaId });
}

// Teklifte fiyatlı sürüm de verilir (PDF düğmesi yalnız sürümü olan teklifte çizilir).
export async function satisKaydiAc(page: Page, tur: SatisListesi): Promise<{ id: number; no: string }> {
  const { firmaId, malzemeNo } = await firmaVeKart(page);
  const ek = randomUUID().slice(0, 8);
  if (tur === 'siparis') {
    return yaz(page, 'siparisler/ekle', {
      firmaId, musteriSiparisNo: `ORN-PO-${ek}`, siparisTarihi: gun(0), termin: gun(30), kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo, miktar: '10', birimFiyat: '12.50', termin: null, aciklama: null }],
    });
  }
  if (tur === 'rfq') {
    return yaz(page, 'siparisler/rfq/ekle', { firmaId, musteriRfqNo: `ORN-RFQ-${ek}`, konu: `Ekran testi liste ${ek}`, kalemler: [{ tanim: 'Ekran testi kalemi', miktar: '1' }] });
  }
  const t = await yaz(page, 'siparisler/teklifler/ekle', { firmaId, baslik: `Ekran testi liste ${ek}`, satirlar: [{ malzemeNo, tanim: `Ekran testi ${ek}`, miktar: '40' }] }) as
    { id: number; no: string; surum: number; satirlar: { id: number }[] };
  await yaz(page, `siparisler/teklifler/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]?.id, birimFiyat: '10' }], teslimGun: 14, gecerlilik: '2099-01-01' });
  return { id: t.id, no: t.no };
}

// Yalnız okuyan hesabın testi kaydı satış hesabıyla açar; kendi hakkı yazmaya yetmez.
export async function satisHesabiylaAc(browser: Browser, tur: SatisListesi): Promise<{ id: number; no: string }> {
  const satis = await browser.newContext({ storageState: oturumDosyasi('ornek.satis') });
  try { return await satisKaydiAc(await satis.newPage(), tur); } finally { await satis.close(); }
}
