import { useEffect, useRef } from 'react';

// 2226-3 (kullanıcı 07.11; 1356 a'nın 15 dk'sının yerine): istasyondaki oturumu kişinin vardiya sonu sunucuda kapatır; ekran yalnız
// sekiz saat hiç dokunulmazsa çıkar (vardiyası tanımsız kişinin yedeği). Terminal sürekli sorduğu için sunucunun boşta sayacı ekran
// açıkken dolmaz; dokunulmamayı yalnız ekran bilir.
export const ISTASYON_BOSTA_MS = 8 * 60 * 60 * 1000;

// Kişinin ekrana dokunduğunu gösteren olaylar. Fare kıpırtısı sayılmaz: tezgâhın yanındaki titreşim ya da kayan fare oturumu açık tutmasın.
export const ETKINLIK_OLAYLARI = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

// Son dokunma bütün pencerelerde ortaktır: kişi hangisinde çalışıyorsa çalışsın başındadır.
const DOKUNMA_ANAHTARI = 'tmi.son-dokunma';
// Tekerlek saniyede onlarca olay verir; depoya bu kadar sık yazmak yeter.
const YAZMA_ARALIGI_MS = 5_000;
let yazilan = 0;

function dokunmayiYaz(): void {
  const simdi = Date.now();
  if (Math.abs(simdi - yazilan) < YAZMA_ARALIGI_MS) return;
  yazilan = simdi;
  try { localStorage.setItem(DOKUNMA_ANAHTARI, String(simdi)); } catch { /* depolama kapalı: her pencere yalnız kendi dokunmasını bilir */ }
}

// Yalnız kişinin bastığı olaylardan yazılır; kendiliğinden giden istek dokunma sayılsaydı başında kimse olmayan oturum hiç kapanmazdı.
export function dokunmaPaylas(pencere: Window): () => void {
  for (const olay of ETKINLIK_OLAYLARI) pencere.addEventListener(olay, dokunmayiYaz, { capture: true, passive: true });
  return () => { for (const olay of ETKINLIK_OLAYLARI) pencere.removeEventListener(olay, dokunmayiYaz, { capture: true }); };
}

// Herhangi bir penceredeki son dokunma; bilinmiyorsa 0. Duyuru yerine kayıt okunur: arka planda dondurulan pencere uyandığında
// sayacı, bekleyen duyurudan önce dolabilir. Saati geri alınan cihazda ileri tarihli kayıt sayılmaz.
export function sonDokunma(): number {
  try {
    const an = Number(localStorage.getItem(DOKUNMA_ANAHTARI));
    return Number.isFinite(an) && an <= Date.now() ? an : 0;
  } catch { return 0; }
}

export function useBostaCikis(etkin: boolean, cikis: () => void, sureMs: number = ISTASYON_BOSTA_MS): void {
  // Çıkış işlevi her çizimde yeniden kurulabilir; sayaç onun yüzünden baştan başlamasın.
  const cikisRef = useRef(cikis);
  cikisRef.current = cikis;
  useEffect(() => {
    if (!etkin) return undefined;
    let zaman = 0;
    const kur = (ms: number) => {
      window.clearTimeout(zaman);
      zaman = window.setTimeout(dolunca, ms);
    };
    // Kişi başka pencerede çalışıyor olabilir: süre onun son dokunmasından sayılır.
    function dolunca() {
      const kalan = sonDokunma() + sureMs - Date.now();
      if (kalan > 0) kur(kalan); else cikisRef.current();
    }
    const tazele = () => { kur(sureMs); };
    tazele();
    for (const olay of ETKINLIK_OLAYLARI) window.addEventListener(olay, tazele, { capture: true, passive: true });
    return () => {
      window.clearTimeout(zaman);
      for (const olay of ETKINLIK_OLAYLARI) window.removeEventListener(olay, tazele, { capture: true });
    };
  }, [etkin, sureMs]);
}
