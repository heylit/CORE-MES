// Filo çözücüsü ayrı iş parçacığında (4115): süre matrisi ve arama saniyeler sürebilir; ana iş parçacığında koşunca o sürede
// bütün sunucu (terminal sayımı dahil) bekliyordu. Hesap aynıdır (filoPlani); yalnız yeri değişir.
// Her çağrı yeni iş parçacığı açar ve yol ağını kopyayla alır: kopya ve açılış, ölçülen harita paketinde 100 ms altındadır (DEVIR 4115).
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { mesgul } from '#cekirdek/hata.ts';
import { filoPlani } from './cozucu.ts';
import type { CozucuAraci, CozucuIsi, CozucuNoktasi, FiloPlani, FiloSecenegi, Matris } from './cozucu.ts';
import type { YolAgi } from './yol-agi.ts';

export interface CozumIstegi {
  fabrika: CozucuNoktasi; noktalar: CozucuNoktasi[]; isler: CozucuIsi[]; araclar: CozucuAraci[]; secenek: FiloSecenegi;
}
export interface CozumGirdisi { ag: YolAgi; istekler: CozumIstegi[]; matris?: Matris | undefined }
export interface CozumSonucu { planlar: FiloPlani[]; matris: Matris | undefined }

// Saf: istekler sırayla çözülür, süre matrisi bir sonrakine aktarılır (aynı gün ve noktalarda yeniden kurulmaz).
export function sirayiCoz(g: CozumGirdisi): CozumSonucu {
  let matris = g.matris;
  const planlar = g.istekler.map((i) => {
    const { matris: m, ...plan } = filoPlani(g.ag, i.fabrika, i.noktalar, i.isler, i.araclar, i.secenek, matris);
    matris = m;
    return plan;
  });
  return { planlar, matris };
}

const ISCI_ISARETI = 'sevkiyat-cozucu';
if (!isMainThread && parentPort && (workerData as { isaret?: unknown } | null)?.isaret === ISCI_ISARETI) {
  parentPort.postMessage(sirayiCoz((workerData as { girdi: CozumGirdisi }).girdi));
}

// Dış sınır: çözücünün kendi arama sınırı (COZUCU_SURE_SINIRI_MS) matris kurulumunu kapsamaz; bu süreyi aşan iş parçacığı durdurulur.
export const ISCI_SURE_SINIRI_MS = 30_000;
// Bellek sınırı: aşan yalnız kendisi düşer, süreç sürer. Ölçülen hesap birkaç on MB'dir; 512 VARSAYIM, canlıda ölçülmedi.
export const ISCI_BELLEK_MB = 512;
// Aynı anda en çok iki çözüm; fazlası geliş sırasıyla bekler (gün planı her açılışta bir çözüm ister).
export const ESZAMANLI_COZUM = 2;

let calisan = 0;
const sira: (() => void)[] = [];
function yerAl(): Promise<void> {
  if (calisan < ESZAMANLI_COZUM) { calisan++; return Promise.resolve(); }
  return new Promise((coz) => sira.push(() => { calisan++; coz(); }));
}
function yerBirak(): void {
  calisan--;
  sira.shift()?.();
}

const yetismedi = (sureMs: number) =>
  mesgul(`Rota ${String(Math.max(1, Math.round(sureMs / 1000)))} saniyede hesaplanamadı; plan değişmedi. Biraz sonra yeniden deneyin.`);

export async function ayriCoz(girdi: CozumGirdisi, sureMs: number = ISCI_SURE_SINIRI_MS): Promise<CozumSonucu> {
  await yerAl();
  try {
    return await new Promise<CozumSonucu>((coz, reddet) => {
      const isci = new Worker(new URL(import.meta.url), { workerData: { isaret: ISCI_ISARETI, girdi }, resourceLimits: { maxOldGenerationSizeMb: ISCI_BELLEK_MB } });
      let bitti = false;
      const sonlan = (f: () => void) => { if (bitti) return; bitti = true; clearTimeout(sayac); f(); void isci.terminate(); };
      const sayac = setTimeout(() => sonlan(() => reddet(yetismedi(sureMs))), sureMs);
      isci.once('message', (s: CozumSonucu) => sonlan(() => coz(s)));
      isci.once('error', (e) => sonlan(() => reddet(e)));
      isci.once('exit', (kodu) => sonlan(() => reddet(new Error(`Rota çözücüsü iş parçacığı ${String(kodu)} koduyla kapandı.`))));
    });
  } finally {
    yerBirak();
  }
}
