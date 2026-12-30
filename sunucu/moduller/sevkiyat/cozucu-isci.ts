// Filo çözücüsü ayrı iş parçacığında (4115): süre matrisi ve arama saniyeler sürebilir; ana iş parçacığında koşunca o sürede
// bütün sunucu (terminal sayımı dahil) bekliyordu. Hesap aynıdır (filoPlani); yalnız yeri değişir.
// Her çağrı yeni iş parçacığı açar ve yol ağını kopyayla alır: kopya ve açılış, ölçülen harita paketinde 100 ms altındadır (DEVIR 4115).
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { appendFileSync } from 'node:fs';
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

const an = () => performance.timeOrigin + performance.now();
const yaz = (no: string, asama: string, zaman = an()) => { try { appendFileSync('olcum.txt', `${no} ${asama} ${zaman.toFixed(1)}\n`); } catch { /* ölçüm */ } };
let no = 0;
const ISCI_ISARETI = 'sevkiyat-cozucu';
if (!isMainThread && parentPort && (workerData as { isaret?: unknown } | null)?.isaret === ISCI_ISARETI) {
  const { olcumNo } = workerData as { olcumNo: string };
  yaz(olcumNo, 'isci-dogdu', performance.timeOrigin);
  yaz(olcumNo, 'isci-hazir', performance.timeOrigin + performance.nodeTiming.bootstrapComplete);
  yaz(olcumNo, 'modul-yuklendi');
  const s = sirayiCoz((workerData as { girdi: CozumGirdisi }).girdi);
  yaz(olcumNo, 'hesap-bitti');
  parentPort.postMessage(s);
}

// Dış sınır, sırada bekleme dahil: yazma uçları bu sürede plan kilidini ve işlemi tutar; boş işlem sınırının
// (TMIV2_PG_BOS_TX_SURE_MS, varsayılan 30 sn) altında kalır ki kullanıcı veritabanı kesintisi yerine "meşgul" görsün.
// Çözücünün kendi arama sınırı (COZUCU_SURE_SINIRI_MS) matris kurulumunu kapsamaz; bu süreyi aşan iş parçacığı durdurulur.
export const ISCI_SURE_SINIRI_MS = 20_000;
// Bellek sınırı: aşan yalnız kendisi düşer, süreç sürer. Ölçülen hesap birkaç on MB'dir; 512 VARSAYIM, canlıda ölçülmedi.
export const ISCI_BELLEK_MB = 512;
// Aynı anda en çok iki çözüm; fazlası geliş sırasıyla bekler (gün planı her açılışta bir çözüm ister).
export const ESZAMANLI_COZUM = 2;

let calisan = 0;
const sira: (() => void)[] = [];
function yerBirak(): void {
  calisan--;
  sira.shift()?.();
}

const yetismedi = (sureMs: number) =>
  mesgul(`Rota ${String(Math.max(1, Math.round(sureMs / 1000)))} saniyede hesaplanamadı; plan değişmedi. Biraz sonra yeniden deneyin.`);
const bellekHatasi = (e: unknown) => typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'ERR_WORKER_OUT_OF_MEMORY';

export function ayriCoz(girdi: CozumGirdisi, sureMs: number = ISCI_SURE_SINIRI_MS): Promise<CozumSonucu> {
  return new Promise<CozumSonucu>((coz, reddet) => {
    const olcumNo = `${String(process.pid)}-${String(++no)}`;
    yaz(olcumNo, 'istendi');
    let isci: Worker | null = null, yerde = false, bitti = false;
    const basla = () => { calisan++; yerde = true; calistir(); };
    const sonlan = (f: () => void) => {
      if (bitti) return;
      bitti = true;
      clearTimeout(sayac);
      if (!yerde) { const i = sira.indexOf(basla); if (i >= 0) sira.splice(i, 1); }
      f();
      if (isci !== null) void isci.terminate();
      // Yer en son bırakılır: sıradakini uyandırmak bu çözümün sonucunu geciktirmez.
      if (yerde) yerBirak();
    };
    const sayac = setTimeout(() => { yaz(olcumNo, 'SURE-DOLDU'); sonlan(() => reddet(yetismedi(sureMs))); }, sureMs);
    function calistir(): void {
      let w: Worker;
      // Sürecin --import dosyaları devralınmaz: çözücü yalnız girdisiyle çalışır, devralınca her hesap uygulamayı baştan yükler.
      // İş parçacığı kurulamazsa (girdi kopyalanamaz, kaynak yok) hata hemen döner ve yer bırakılır; yoksa yer sızardı.
      try {
        yaz(olcumNo, 'kurulacak');
        w = new Worker(new URL(import.meta.url), { workerData: { isaret: ISCI_ISARETI, girdi, olcumNo }, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: ISCI_BELLEK_MB } });
      } catch (e) {
        sonlan(() => reddet(e instanceof Error ? e : new Error(String(e))));
        return;
      }
      isci = w;
      yaz(olcumNo, 'kuruldu');
      w.once('message', (s: CozumSonucu) => { yaz(olcumNo, 'cevap'); sonlan(() => coz(s)); });
      w.once('error', (e) => sonlan(() => reddet(bellekHatasi(e) ? mesgul('Rota hesabı bellek sınırını aştı; plan değişmedi. Daha az işle yeniden deneyin.') : e)));
      w.once('exit', (kodu) => sonlan(() => reddet(new Error(`Rota çözücüsü iş parçacığı ${String(kodu)} koduyla kapandı.`))));
    }
    if (calisan < ESZAMANLI_COZUM && sira.length === 0) basla();
    else sira.push(basla);
  });
}
