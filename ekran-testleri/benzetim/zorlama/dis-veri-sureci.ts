import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { LOGO_ANAHTARI } from './dis-veri.ts';
import type { DisTur } from './dis-veri.ts';

// Sınanan sürümün SmartES ve Logo turlarını kendi kodu ve kendi kablolamasıyla koşan ayrı süreç. Sunucudaki işler dakikada bir döner;
// burada tur, dizi istediği anda ve verdiği saatle koşar. Üst süreç: `disVeriAc`.
interface Emir { no: number; tur: DisTur; an: string; adres: string }
interface LogoServisi { malzemeTuru(vt: unknown, o: { kopru: unknown; bellek: unknown; saat: () => Date }): Promise<unknown>; yeniSurecBellegi(): unknown }
interface TurOrtami { istemci: unknown; saat: () => Date; okumalar: unknown; bekleyenler: unknown }
interface SmartesServisi {
  gonderimTuru(vt: unknown, o: TurOrtami): Promise<unknown>;
  okumaTuru(vt: unknown, kaynak: 'is-emri-durumu', o: TurOrtami): Promise<unknown>;
  listeTuru(vt: unknown, o: TurOrtami, s: { zorla: boolean }): Promise<unknown>;
  yeniOkumaBellegi(): unknown;
  yeniBekleyenBellegi(): unknown;
}

const kok = process.argv[2] ?? '';
const yukle = async <T>(yol: string): Promise<T> => await import(pathToFileURL(join(kok, 'sunucu', yol)).href) as T;

(await yukle<{ kablola(): void }>('kablolama.ts')).kablola();
const { ayarOku } = await yukle<{ ayarOku(): unknown }>('cekirdek/ayar.ts');
const { uygulamaHavuzuAc } = await yukle<{ uygulamaHavuzuAc(ayar: unknown): Promise<{ kapat(): Promise<void> }> }>('cekirdek/db.ts');
const s = await yukle<SmartesServisi>('moduller/smartes/servis.ts');
const { smartesIstemcisiKur } = await yukle<{ smartesIstemcisiKur(a: unknown, b: unknown): unknown }>('moduller/smartes/istemci.ts');
const { VARSAYILAN_AD_ALANI } = await yukle<{ VARSAYILAN_AD_ALANI: string }>('moduller/smartes/ayar.ts');
const vt = await uygulamaHavuzuAc(ayarOku());

const logo = await yukle<LogoServisi>('moduller/logo/servis.ts');
const { kopruIstemcisiKur } = await yukle<{ kopruIstemcisiKur(a: unknown, b: unknown): unknown }>('moduller/logo/kopru.ts');

const SURE_MS = 3000;
// Cevapsız bırakılan köprü isteği bu sürede bırakılır; köprü yereldir, düzgün cevabı çok daha önce gelir.
const LOGO_SURE_MS = 600;
let logoBellegi = logo.yeniSurecBellegi();
async function logoTuru(e: Emir): Promise<unknown> {
  // Yeniden başlayan süreç, gönderdiğini belleğinden değil kayıttan bilir.
  if (e.tur === 'logo-yeniden-basladi') logoBellegi = logo.yeniSurecBellegi();
  return logo.malzemeTuru(vt, { kopru: kopruIstemcisiKur({ adres: e.adres, anahtar: LOGO_ANAHTARI }, { sureMs: LOGO_SURE_MS }), bellek: logoBellegi, saat: () => new Date(e.an) });
}
let ortam: { adres: string; okumalar: unknown; bekleyenler: unknown; istemci: unknown } | null = null;
process.on('message', (e: Emir) => {
  void (async () => {
    if (e.tur === 'logo' || e.tur === 'logo-yeniden-basladi') {
      try { process.send?.({ no: e.no, sonuc: await logoTuru(e) }); } catch (hata) { process.send?.({ no: e.no, hata: hata instanceof Error ? hata.stack : String(hata) }); }
      return;
    }
    ortam = ortam?.adres === e.adres ? ortam : { adres: e.adres, okumalar: s.yeniOkumaBellegi(), bekleyenler: s.yeniBekleyenBellegi(), istemci: smartesIstemcisiKur({ adres: e.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: SURE_MS, listeSuresiMs: SURE_MS }) };
    const o: TurOrtami = { ...ortam, saat: () => new Date(e.an) };
    try {
      const sonuc = e.tur === 'gonderim' ? await s.gonderimTuru(vt, o) : e.tur === 'liste' ? await s.listeTuru(vt, o, { zorla: true }) : await s.okumaTuru(vt, 'is-emri-durumu', o);
      process.send?.({ no: e.no, sonuc });
    } catch (hata) {
      process.send?.({ no: e.no, hata: hata instanceof Error ? hata.stack : String(hata) });
    }
  })();
});
process.on('disconnect', () => { void vt.kapat().finally(() => { process.exit(0); }); });
process.send?.({ hazir: true });
