import { fileURLToPath } from 'node:url';
import { SENARYOLAR, senaryoBul } from './benzetici-senaryo.ts';
import type { BenzeticiAdimi, Senaryo } from './benzetici-senaryo.ts';
import { sahteMtconnectAc } from './sahte-mtconnect.ts';
import type { SahteMtconnect } from './sahte-mtconnect.ts';

// Tezgâh benzeticisi (kart 4347): gerçek tezgâha gitmeden sayaç durumlarını prova etmek için MTConnect servisi gibi davranır. Yalnız
// 127.0.0.1'de dinler (adres parametresi yoktur), veri yalnız ORN- senaryolardır, canlı ortamda açılmaz. CORE'a bağlamak için geliştirme
// ortamının .env'inde TMIV2_TEZGAH_MTCONNECT_ADRESI=http://127.0.0.1:<kapı> yazılır.
//   node --import ./araclar/ortam-yukle.ts sunucu/moduller/tezgah-baglantisi/benzetici.ts --senaryo normal --hiz 60

export const VARSAYILAN_KAPI = 4190;
export const EN_BUYUK_HIZ = 3600;

// Canlıda ve ortam bilinmezken açılmaz (Risk n2): yalnız geliştirme ve test.
export function benzeticiIzni(ortam: string | undefined): string | null {
  if (ortam === 'gelistirme' || ortam === 'test') return null;
  return ortam === 'canli' ? 'Benzetici canlı ortamda açılmaz.' : 'Ortam bilinmiyor (TMIV2_ORTAM gelistirme ya da test olmalı); benzetici açılmaz.';
}

export interface Benzetici {
  adres: string;
  // Soketin dinlediği adres; her zaman 127.0.0.1.
  dinlenen: string;
  sahte: SahteMtconnect;
  // Tek adımı hemen uygular (testler adım adım ilerletir).
  uygula(adim: BenzeticiAdimi): void;
  // Bütün adımları zamanına göre oynatır; hız 60 ise bir dakika bir saniyede geçer. Sonsuz hızda beklemez.
  oynat(hiz: number, bekle?: (ms: number) => Promise<void>): Promise<void>;
  kapat(): Promise<void>;
}

const uyu = (ms: number): Promise<void> => new Promise((coz) => setTimeout(coz, ms));

export async function benzeticiAc(senaryo: Senaryo, secenek: { kapi?: number; saatMs?: number } = {}): Promise<Benzetici> {
  // Senaryo nesnesi değişmesin: sahte tezgâh dizisi yerinde değiştirilir.
  const tezgahlar = senaryo.tezgahlar.map((t) => structuredClone(t));
  const sahte = await sahteMtconnectAc(tezgahlar, secenek.saatMs, secenek.kapi ?? 0);
  const uygula = (adim: BenzeticiAdimi): void => {
    const d = adim.degisiklik;
    if (d.tur === 'yeniden-basla') sahte.yenidenBasla();
    else if (d.tur === 'kosul') sahte.kosulYaz(d.tezgah, d.kosullar);
    else for (const [alan, deger] of Object.entries(d.alanlar)) sahte.degistir(d.tezgah, alan as keyof typeof d.alanlar, deger);
  };
  return {
    adres: sahte.adres,
    dinlenen: sahte.dinlenen,
    sahte,
    uygula,
    async oynat(hiz, bekle = uyu) {
      let onceki = 0;
      for (const adim of [...senaryo.adimlar].sort((a, b) => a.saniye - b.saniye)) {
        const ms = Number.isFinite(hiz) ? ((adim.saniye - onceki) * 1000) / hiz : 0;
        if (ms > 0) await bekle(ms);
        onceki = adim.saniye;
        uygula(adim);
      }
    },
    kapat: () => sahte.kapat(),
  };
}

function secenekOku(argv: readonly string[]): { senaryo: string | null; hiz: number; kapi: number; liste: boolean } {
  const deger = (ad: string): string | undefined => { const i = argv.indexOf(ad); return i < 0 ? undefined : argv[i + 1]; };
  const hiz = Number(deger('--hiz') ?? '60');
  const kapi = Number(deger('--kapi') ?? String(VARSAYILAN_KAPI));
  if (!Number.isInteger(hiz) || hiz < 1 || hiz > EN_BUYUK_HIZ) throw new Error(`--hiz 1 ile ${String(EN_BUYUK_HIZ)} arasında tam sayı olmalı`);
  if (!Number.isInteger(kapi) || kapi < 1024 || kapi > 65535) throw new Error('--kapi 1024 ile 65535 arasında olmalı');
  return { senaryo: deger('--senaryo') ?? null, hiz, kapi, liste: argv.includes('--liste') };
}

const yaz = (metin: string): void => { process.stdout.write(`${metin}\n`); };

async function calistir(): Promise<void> {
  const izin = benzeticiIzni(process.env['TMIV2_ORTAM']);
  if (izin !== null) throw new Error(izin);
  const s = secenekOku(process.argv.slice(2));
  if (s.liste || s.senaryo === null) {
    for (const x of SENARYOLAR) yaz(`${x.ad.padEnd(18)} ${x.baslik}: ${x.aciklama}`);
    return;
  }
  const senaryo = senaryoBul(s.senaryo);
  if (!senaryo) throw new Error(`Senaryo yok: ${s.senaryo} (--liste ile görün)`);
  const b = await benzeticiAc(senaryo, { kapi: s.kapi, saatMs: Date.now() });
  yaz(`Benzetici ${b.adres} (${senaryo.baslik}, hız ${String(s.hiz)}). .env: TMIV2_TEZGAH_MTCONNECT_ADRESI=${b.adres}`);
  await b.oynat(s.hiz);
  yaz('Senaryo bitti; servis açık kalır (Ctrl+C ile kapatın).');
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  calistir().catch((h: unknown) => { process.stderr.write(`${h instanceof Error ? h.message : String(h)}\n`); process.exitCode = 1; });
}
