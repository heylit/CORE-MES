import { randomUUID } from 'node:crypto';
import type { APIRequestContext, PlaywrightWorkerArgs } from '@playwright/test';
import { oturumDosyasi } from '../../yollar.ts';
import { alan } from '../senaryolar/uretim.ts';
import type { Hesap } from '../../hesaplar.ts';

// Arayüz kapısı sunucuyla aynı değişkenden okunur: iki sürüm yan yana koşabilir (E1).
export const ADRES = `http://127.0.0.1:${process.env['TMIV2_ARAYUZ_PORT']?.trim() || '4101'}`;

// Hazırlık senaryonun konusu değildir: burada düşen istek uygulama hatası değil, senaryonun kurulamadığıdır (T23).
export class HazirlikHatasi extends Error {}

export interface Istemci {
  oku(hesap: Hesap, yol: string): Promise<unknown>;
  yaz(hesap: Hesap, yol: string, govde?: unknown): Promise<unknown>;
  // 409'u kendisi ele alacak çağrı için durumla birlikte döner.
  dene(hesap: Hesap, yol: string, govde?: unknown): Promise<{ durum: number; govde: unknown }>;
  kapat(): Promise<void>;
}

export function istemciAc(playwright: PlaywrightWorkerArgs['playwright']): Istemci {
  const baglamlar = new Map<Hesap, Promise<APIRequestContext>>();
  const baglam = (h: Hesap): Promise<APIRequestContext> => {
    const var_ = baglamlar.get(h) ?? playwright.request.newContext({ baseURL: ADRES, storageState: oturumDosyasi(h) });
    baglamlar.set(h, var_);
    return var_;
  };
  const gonder = async (h: Hesap, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: unknown }> => {
    const c = await (await baglam(h)).fetch(`/api${yol}`, {
      method: yontem, failOnStatusCode: false, maxRetries: yontem === 'GET' ? 2 : 0,
      ...(govde === undefined ? {} : { data: govde }), ...(yontem === 'GET' ? {} : { headers: { 'istek-kimligi': randomUUID() } }),
    });
    const metin = await c.text();
    let veri: unknown = metin;
    try { veri = JSON.parse(metin); } catch { /* düz metin cevap olduğu gibi kalır */ }
    return { durum: c.status(), govde: veri };
  };
  const bekle = async (h: Hesap, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<unknown> => {
    const c = await gonder(h, yontem, yol, govde);
    if (c.durum !== 200) throw new HazirlikHatasi(`${h} ${yontem} ${yol}: ${String(c.durum)} ${String(alan(c.govde, 'mesaj') ?? JSON.stringify(c.govde)).slice(0, 300)}`);
    return c.govde;
  };
  return {
    oku: (h, yol) => bekle(h, 'GET', yol),
    yaz: (h, yol, govde) => bekle(h, 'POST', yol, govde),
    dene: (h, yol, govde) => gonder(h, 'POST', yol, govde),
    async kapat() { for (const b of baglamlar.values()) await (await b).dispose(); },
  };
}
