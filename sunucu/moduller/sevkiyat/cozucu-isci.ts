// Filo çözücüsü ayrı iş parçacığında (4115): süre matrisi ve arama saniyeler sürebilir; ana iş parçacığında koşunca o sürede
// bütün sunucu (terminal sayımı dahil) bekliyordu. Hesap aynıdır (filoPlani); yalnız yeri değişir.
// İş parçacığı açık kalır ve sonraki hesapta yeniden kullanılır (5638): açılış (süreç içi yeni ortam ve kaynağın yüklenmesi) hesabın
// kendisinden kat kat uzundur, yüklü makinede süre sınırını tek başına doldurur. Yol ağı da yalnız değişince kopyalanır.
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

// Ağ yalnız iş parçacığındakinden farklıysa gider.
type IsciIletisi = Omit<CozumGirdisi, 'ag'> & { ag?: YolAgi };

const yaz = (no: string, asama: string) => { try { appendFileSync('olcum.txt', `${no} ${asama} ${(performance.timeOrigin + performance.now()).toFixed(1)}\n`); } catch { /* ölçüm */ } };
let no = 0;
const ISCI_ISARETI = 'sevkiyat-cozucu';
if (!isMainThread && parentPort && (workerData as { isaret?: unknown } | null)?.isaret === ISCI_ISARETI) {
  const kapi = parentPort;
  let ag: YolAgi | undefined;
  kapi.on('message', (g: IsciIletisi) => {
    ag = g.ag ?? ag;
    kapi.postMessage(sirayiCoz({ ...g, ag: ag! }));
  });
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

interface Isci { w: Worker; ag: YolAgi | null }
const bosta: Isci[] = [];
function isciAc(): Isci {
  // Sürecin --import dosyaları devralınmaz: çözücü yalnız girdisiyle çalışır, devralınca açılış uygulamayı baştan yükler.
  const w = new Worker(new URL(import.meta.url), { workerData: { isaret: ISCI_ISARETI }, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: ISCI_BELLEK_MB } });
  const isci: Isci = { w, ag: null };
  const dustu = () => { const i = bosta.indexOf(isci); if (i >= 0) bosta.splice(i, 1); };
  // Boştayken düşen iş parçacığı sonraki hesaba verilmez; dinleyicisiz 'error' süreci düşürürdü.
  w.on('error', dustu);
  w.on('exit', dustu);
  return isci;
}
// Boştaki iş parçacığı sürecin kapanmasını bekletmez.
function bostaBirak(isci: Isci): void { isci.w.unref(); bosta.push(isci); }

export function ayriCoz(girdi: CozumGirdisi, sureMs: number = ISCI_SURE_SINIRI_MS): Promise<CozumSonucu> {
  return new Promise<CozumSonucu>((coz, reddet) => {
    const olcumNo = `${String(process.pid)}-${String(++no)}`;
    yaz(olcumNo, 'istendi');
    let isci: Isci | null = null, yerde = false, bitti = false;
    const basla = () => { calisan++; yerde = true; calistir(); };
    // Hesabı yarım kalan iş parçacığı durdurulur; cevabını veren sonraki hesap için açık kalır.
    const sonlan = (f: () => void, acikKalir = false) => {
      if (bitti) return;
      bitti = true;
      clearTimeout(sayac);
      if (!yerde) { const i = sira.indexOf(basla); if (i >= 0) sira.splice(i, 1); }
      f();
      if (isci !== null) {
        isci.w.off('message', cevap).off('error', hata).off('exit', kapandi);
        if (acikKalir) bostaBirak(isci); else void isci.w.terminate();
      }
      // Yer en son bırakılır: sıradakini uyandırmak bu çözümün sonucunu geciktirmez.
      if (yerde) yerBirak();
    };
    const cevap = (s: CozumSonucu) => { yaz(olcumNo, 'cevap'); sonlan(() => coz(s), true); };
    const hata = (e: unknown) => sonlan(() => reddet(bellekHatasi(e) ? mesgul('Rota hesabı bellek sınırını aştı; plan değişmedi. Daha az işle yeniden deneyin.') : e));
    const kapandi = (kodu: number) => sonlan(() => reddet(new Error(`Rota çözücüsü iş parçacığı ${String(kodu)} koduyla kapandı.`)));
    const sayac = setTimeout(() => sonlan(() => reddet(yetismedi(sureMs))), sureMs);
    function calistir(): void {
      const { ag, ...kalan } = girdi;
      // İş parçacığı kurulamazsa ya da girdi kopyalanamazsa hata hemen döner ve yer bırakılır; yoksa yer sızardı.
      try {
        yaz(olcumNo, bosta.length === 0 ? 'yeni-isci' : 'hazir-isci');
        isci = bosta.pop() ?? isciAc();
        isci.w.postMessage(isci.ag === ag ? kalan : { ...kalan, ag });
      } catch (e) {
        sonlan(() => reddet(e instanceof Error ? e : new Error(String(e))), isci !== null);
        return;
      }
      isci.ag = ag;
      isci.w.ref();
      isci.w.on('message', cevap).on('error', hata).on('exit', kapandi);
    }
    if (calisan < ESZAMANLI_COZUM && sira.length === 0) basla();
    else sira.push(basla);
  });
}
