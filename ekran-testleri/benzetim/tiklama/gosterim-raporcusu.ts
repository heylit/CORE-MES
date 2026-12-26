import { fileURLToPath } from 'node:url';
import type { FullConfig, Reporter, Suite, TestCase, TestResult, TestStep } from '@playwright/test/reporter';
import { robotAyariOku } from '../ayar.ts';
import { KosuKaydi } from '../kayit.ts';
import type { AdimSatiri } from '../sozlesme.ts';
import { taban } from './kosu.ts';

const DOSYA = 'kosu.tiklama-gosterim.ts';
const DEPO_KOKU = fileURLToPath(new URL('../../../', import.meta.url));

type Sonuc = Pick<TestResult, 'status' | 'duration' | 'error'> & { steps: readonly Pick<TestStep, 'title' | 'category' | 'error' | 'duration'>[] };

// Renk kodları tabloda okunmaz; çağrı dökümünden yalnız düğmeyi neyin örttüğü işe yarar.
function nedeni(ham: string): { ileti: string; beklenen: string | null; gelen: string | null } {
  const satirlar = ham.replace(/\u001b\[[\d;]*m/g, '').split('\n').map((s) => s.trim());
  const deger = (ad: string): string | null => satirlar.map((s) => new RegExp(`^${ad}[^:]*: +(.+)$`).exec(s)?.[1]).find((x) => x !== undefined) ?? null;
  const dokum = satirlar.findIndex((s) => s === 'Call log:');
  const bas = (dokum < 0 ? satirlar : satirlar.slice(0, dokum)).filter((s) => s !== '' && !/^(?:Expected|Received|Timeout)\b/.test(s));
  const orten = satirlar.find((s) => s.includes('intercepts pointer events'));
  return { ileti: [...(orten === undefined ? [] : [orten]), ...bas].join(' ').replace(/^Error: /, ''), beklenen: deger('Expected'), gelen: deger('Received') };
}

// Süre dolunca süren adımın hatası olmaz, süresi -1 kalır.
export function gosterimSatiri(baslik: string, r: Sonuc): Omit<AdimSatiri, 'zaman'> {
  const adimlar = r.steps.filter((s) => s.category === 'test.step');
  const dusen = adimlar.find((s) => s.error !== undefined || s.duration === -1);
  const gecti = r.status === 'passed';
  // Adımın metni kendi sütunundadır.
  const n = nedeni((r.error?.message ?? `test ${r.status}`).replace(`"${dusen?.title ?? ''}" adımının`, 'adımın'));
  return {
    gun: 1, rol: 'gosterim', senaryo: `Gösterim: ${baslik}`, adim: gecti ? 'bütün adımlar' : dusen?.title ?? (adimlar.length === 0 ? 'hazırlık' : 'son denetim'),
    tur: 'ekran', sonuc: gecti ? 'gecti' : 'dustu', sureMs: Math.max(0, Math.round(r.duration)), yontem: null, yol: null, ek: [],
    ...(gecti ? { ileti: null, beklenen: null, gelen: null } : n),
  };
}

const adi = (t: TestCase): string => t.parent.title;

// Gösterimler Playwright testi olarak koşar; sonuçları turun raporuna bu kayıtla girer. Kayıt ilk gösterimle açılır: onlarsız tur boş kayıt bırakmaz.
export default class GosterimRaporcusu implements Reporter {
  private bekleyen: string[] = [];
  private kayit: KosuKaydi | null = null;

  onBegin(_ayar: FullConfig, hepsi: Suite): void {
    this.bekleyen = hepsi.allTests().filter((t) => t.location.file.endsWith(DOSYA)).map(adi);
  }

  onTestBegin(t: TestCase): void {
    if (this.kayit !== null || !t.location.file.endsWith(DOSYA)) return;
    const ayar = robotAyariOku(process.env, DEPO_KOKU);
    this.kayit = new KosuKaydi({
      kok: ayar.sonucKlasoru, kosuId: `gosterim-${new Date().toISOString().replace(/[:.]/g, '-')}-t${String(ayar.tohum)}`, taban: taban(), tohum: ayar.tohum, gunSayisi: 1,
      roller: ['gosterim'], senaryolar: this.bekleyen, model: { kip: 'kapali', ustSinir: 0 },
    });
    this.kayit.ilerlemeKur(Object.fromEntries(this.bekleyen.map((ad) => [ad, 1])));
  }

  onTestEnd(t: TestCase, r: TestResult): void {
    if (this.kayit === null || !t.location.file.endsWith(DOSYA) || r.status === 'skipped') return;
    this.kayit.adim(gosterimSatiri(adi(t), r));
    this.kayit.senaryoBitti(adi(t));
  }

  onEnd(): void {
    this.kayit?.bitir('bitti');
  }

  printsToStdio(): boolean {
    return false;
  }
}
