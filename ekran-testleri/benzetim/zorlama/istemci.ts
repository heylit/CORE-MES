import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { setTimeout as bekle } from 'node:timers/promises';
import type { Hesap } from '../../hesaplar.ts';
import type { Cevap } from '../senaryo.ts';

export type Yontem = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export interface IstekSecenegi {
  // Aynı kimlikle yinelenen istek; verilmezse her yazma yeni kimlik alır.
  kimlik?: string;
  // Gövde gittikten bu kadar sonra bağlantı koparılır; cevap beklenmez.
  koparMs?: number;
}
export interface Istemci {
  istek(hesap: Hesap, yontem: Yontem, yol: string, govde?: unknown, secenek?: IstekSecenegi): Promise<Cevap>;
  kapat(): void;
}

// 0: cevap gelmedi (bağlantı koptu, sunucu kapandı). Uygulamanın verdiği hiçbir durum koduyla karışmaz.
export const CEVAPSIZ = 0;
const SURE_SINIRI_MS = 30_000;

function gonder(ajan: http.Agent, kok: string, yontem: Yontem, yol: string, basliklar: Record<string, string>, govde: string | null, koparMs: number | undefined): Promise<Cevap & { cerez: string | null }> {
  return new Promise((coz) => {
    const bitir = (durum: number, metin: string, cerez: string | null): void => {
      let veri: unknown = metin;
      try { veri = JSON.parse(metin); } catch { /* düz metin cevap olduğu gibi kalır */ }
      coz({ durum, govde: veri, cerez });
    };
    const i = http.request(new URL(yol, kok), { method: yontem, agent: ajan, timeout: SURE_SINIRI_MS, headers: { ...basliklar, ...(govde === null ? {} : { 'content-length': String(Buffer.byteLength(govde)) }) } }, (c) => {
      const parcalar: Buffer[] = [];
      c.on('data', (p: Buffer) => parcalar.push(p));
      c.on('end', () => { bitir(c.statusCode ?? CEVAPSIZ, Buffer.concat(parcalar).toString('utf8'), c.headers['set-cookie']?.[0]?.split(';')[0] ?? null); });
      c.on('error', (e) => { bitir(CEVAPSIZ, e.message, null); });
    });
    i.on('timeout', () => { i.destroy(new Error('süre doldu')); });
    i.on('error', (e) => { bitir(CEVAPSIZ, e.message, null); });
    i.end(govde ?? undefined, () => {
      if (koparMs !== undefined) setTimeout(() => { i.destroy(new Error('bağlantı koparıldı')); }, koparMs);
    });
  });
}

const GIRIS_DENEMESI = 6;
const GIRIS_BEKLEME_MS = 500;

// Oturum istek gelince açılır; koşunun kullanmadığı hesap giriş yapmaz.
export function istemciAc(kok: string, parola: string): Istemci {
  const ajan = new http.Agent({ keepAlive: true });
  const oturumlar = new Map<Hesap, Promise<string>>();
  // Sunucu aynı anda gelen girişi 429 ile bekletir; ekran gibi yeniden denenir.
  const girisYap = async (h: Hesap): ReturnType<typeof gonder> => {
    for (let deneme = 1; ; deneme += 1) {
      const c = await gonder(ajan, kok, 'POST', '/api/oturum/giris', { 'content-type': 'application/json' }, JSON.stringify({ kullaniciAdi: h, parola }), undefined);
      if (c.durum !== 429 || deneme === GIRIS_DENEMESI) return c;
      await bekle(GIRIS_BEKLEME_MS * deneme);
    }
  };
  const oturum = (h: Hesap): Promise<string> => {
    let o = oturumlar.get(h);
    if (o === undefined) {
      o = girisYap(h).then((c) => {
        if (c.durum !== 200 || c.cerez === null) throw new Error(`${h} giriş yapamadı: ${String(c.durum)}`);
        return c.cerez;
      });
      o.catch(() => { oturumlar.delete(h); });
      oturumlar.set(h, o);
    }
    return o;
  };
  return {
    async istek(hesap, yontem, yol, govde, secenek = {}) {
      const cerez = await oturum(hesap);
      const metin = govde === undefined ? null : JSON.stringify(govde);
      const c = await gonder(ajan, kok, yontem, yol, {
        cookie: cerez,
        ...(metin === null ? {} : { 'content-type': 'application/json' }),
        ...(yontem === 'GET' ? {} : { 'istek-kimligi': secenek.kimlik ?? randomUUID() }),
      }, metin, secenek.koparMs);
      return { durum: c.durum, govde: c.govde };
    },
    kapat() { ajan.destroy(); },
  };
}
