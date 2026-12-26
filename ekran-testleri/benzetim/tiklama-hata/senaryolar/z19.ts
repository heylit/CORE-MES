import type { Page } from '@playwright/test';
import { listedenSec } from '../../tiklama/ekran.ts';
import { terminaldeEmir } from '../../tiklama/hazirlik.ts';
import { eksiYok, sayimlar } from '../../tiklama/kayitlar.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import type { Terminal } from '../../tiklama/terminal.ts';

const UC = 'A çalışırken 3 sayılır, iş listesi açık bırakılır';
const YENILE = 'Planlamacı B\'yi öne alınca liste yenilenir, ekran bir an bile başka iş göstermez';
const SAYIM = 'Liste yenilendikten sonra basılan "İyi +1" A\'ya yazılır, A biter';
const SON = 'Son denetim';

// Ekranın iş başlığında görünen her emir. Yanlış iş göz açıp kapayana dek (20-140 ms) durur, düzenli bakış onu kaçırır; sayfa her çizimde bakar.
// Çizimden sonraya bırakılmış düzeltmenin çizimden önce mi sonra mı koşacağı o anki yüke bağlıdır (denemede beşte bir sonra): sıfır süreli
// zamanlayıcı geciktirilir ki hata varsa her koşuda görünsün.
type Izleyen = typeof globalThis & { gorunenIsler?: string[] };
const izle = (s: Page): Promise<void> => s.evaluate(() => {
  const asil = globalThis.setTimeout;
  globalThis.setTimeout = ((f: TimerHandler, ms?: number, ...x: unknown[]) => asil(f, ms === undefined || ms === 0 ? 80 : ms, ...x)) as typeof setTimeout;
  const gorunen: string[] = [];
  (globalThis as Izleyen).gorunenIsler = gorunen;
  const bak = (): void => {
    const no = document.querySelector('.tc-ie-bant h2')?.textContent ?? '';
    if (no !== '' && !gorunen.includes(no)) gorunen.push(no);
  };
  bak();
  new MutationObserver(bak).observe(document.body, { subtree: true, childList: true, characterData: true });
});

export const z19: TiklamaSenaryosu = {
  ad: 'Z19', baslik: 'Liste yenilenirken basılan düğme başka işe yazılmaz (5133)', tesis: 1,
  adimlar: [UC, YENILE, SAYIM, SON],
  async kos(s) {
    const { i } = s.k;
    let a!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let b!: Awaited<ReturnType<typeof terminaldeEmir>>;
    let t!: Terminal;
    const saglam = async (): Promise<number[]> => [(await sayimlar(i, a.emir.id))[10] ?? 0, (await sayimlar(i, b.emir.id))[10] ?? 0];
    const gorunenler = (): Promise<string[]> => t.sayfa.evaluate(() => (globalThis as Izleyen).gorunenIsler ?? []);
    await s.adim(HAZIRLIK_ADIMI, async () => {
      a = await terminaldeEmir(s.k, s.tesis, 4);
      b = await terminaldeEmir(s.k, s.tesis, 2);
    });
    await s.adim(UC, async () => {
      t = await s.terminal('ornek.operator1', s.tesis.torna);
      await t.emreGec(a.emir.no, 10);
      await t.baslat();
      await t.iyiArti(3);
      await s.esit('Sunucuda A ve B', [3, 0], saglam);
      await listedenSec(t.sayfa, a.emir.no, [a.emir.no]);
    });
    await s.adim(YENILE, async () => {
      await izle(t.sayfa);
      const isler = [a, b].map((e) => ({ no: e.emir.no, paket: e.emir.isEmirleri.find((o) => o.opNo === 10)?.paket }));
      const onceki = isler.map((x) => x.paket);
      await i.yaz('ornek.planlama', '/arkon/kuyruk-sira/sirala', { istasyon: s.tesis.torna.kod, onceki, yeni: onceki.toReversed(), kaynak: 'tiklama' });
      await s.esit('Listenin ilk işi', b.emir.no, async () => { const m = await t.sayfa.locator('.tc-ay1-is').first().innerText(); return isler.find((x) => m.includes(x.no))?.no; });
      await s.esit('Yenilenirken görünen işler', [a.emir.no], gorunenler, 0);
    });
    await s.adim(SAYIM, async () => {
      await t.iyiArti();
      await s.esit('Sunucuda A ve B', [4, 0], saglam);
      await s.esit('Sayımdan sonra görünen işler', [a.emir.no], gorunenler, 0);
      await t.bitir();
    });
    await s.adim(SON, async () => {
      for (const p of [a.parca, b.parca]) await eksiYok(i, p);
      s.hataYok();
    });
  },
};
