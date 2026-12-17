import type { Db } from '#cekirdek/db.ts';
import { aktifIstasyonlar } from '../istasyonlar/disari.ts';
import { malzemeAra, smartesKodlari } from '../malzemeler/disari.ts';
import { projeKodAdlari } from '../projeler/disari.ts';
import { emirlerinProjeleri, planlanacakIsEmirleri } from '../uretim-emirleri/disari.ts';
import type { TanimKaydi } from './kurallar.ts';

// SmartES'e tanım olarak gidebilecek TMI kayıtlarının kaynağı. Sahibi modüllerin `disari.ts` işlevleriyle okur; kopya tutmaz.
// Arayüz, kaynağı testte ve ileride başka bir modül işleviyle değiştirmek içindir.
export interface TanimKaynagi {
  // Aktif istasyonlar (iş merkezi de aktif).
  istasyonlar(db: Db): Promise<TanimKaydi[]>;
  // Aktif stok kartları, sayfa 1'den; sonSayfa doluysa sonrası istenmez.
  stoklar(db: Db, sayfa: number): Promise<{ kayitlar: TanimKaydi[]; sonSayfa: boolean }>;
  // 4584: açık (planlı ya da başlamış) iş emri olan üretim emirlerinin projeleri; yalnız iş emriyle gidecek proje SmartES'te açılır.
  projeler(db: Db): Promise<TanimKaydi[]>;
}

export const STOK_SAYFA_BOYU = 200;

// Fiziksel stok olabilecek kart türleri (VARSAYIM): hizmet, sarf, demirbaş ve ticari mal SmartES stok tanımı olarak gönderilmez.
const STOK_TURLERI = ['hammadde', 'yarimamul', 'mamul'] as const;

export const tanimKaynagi: TanimKaynagi = {
  async istasyonlar(db) {
    return (await aktifIstasyonlar(db)).map((i) => ({ tur: 'istasyon' as const, tmiId: i.id, kod: i.kod, ad: i.ad }));
  },
  async stoklar(db, sayfa) {
    const r = await malzemeAra(db, { metin: null, turler: STOK_TURLERI, yalnizAktif: true, sayfa, sayfaBoyu: STOK_SAYFA_BOYU });
    // 4531: SmartES kodu olan kartın SmartES'te stoku vardır; tanım gitmez (iş emri o kodla gider).
    const kodlu = await smartesKodlari(db, r.satirlar.map((m) => m.id));
    return {
      kayitlar: r.satirlar.filter((m) => m.onayDurumu === 'aktif' && !kodlu.has(m.id)).map((m) => ({ tur: 'stok' as const, tmiId: m.id, kod: m.kod, ad: m.ad ?? m.kod })),
      sonSayfa: r.satirlar.length < STOK_SAYFA_BOYU,
    };
  },
  async projeler(db) {
    const emirler = (await planlanacakIsEmirleri(db)).filter((i) => i.durum === 'planli' || i.durum === 'basladi').map((i) => i.uretimEmriId);
    const projeIdleri = [...new Set((await emirlerinProjeleri(db, emirler)).values())];
    return [...(await projeKodAdlari(db, projeIdleri))].map(([id, p]) => ({ tur: 'proje' as const, tmiId: id, kod: p.kod, ad: p.ad }));
  },
};
