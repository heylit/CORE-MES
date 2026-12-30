import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

// Başlangıç penceresi CORE MES'i adı belli tek pencerede açar ve basılan sayfayı ona iletir. Sayfa adresle yeniden yüklenmez: açık
// formdaki yazı silinmesin; gidiş programın kendi gezinmesinden, dolayısıyla ayrılma sorusundan geçer.
const PENCERE_ADI = 'core-mes';
export const BASLANGIC_YOLU = '/baslat';
interface GitIletisi { tur: 'tmi-git'; yol: string }
const gitIletisiMi = (d: unknown): d is GitIletisi =>
  typeof d === 'object' && d !== null && (d as GitIletisi).tur === 'tmi-git' && /^\/(?!\/)/.test(String((d as GitIletisi).yol));

// Pencerede başka bir adres açılmışsa tarayıcı onu okutmaz; o da CORE MES'e döner.
function programDegilMi(pencere: Window): boolean {
  try { return pencere.location.href === 'about:blank'; } catch { return true; }
}

// false: tarayıcı pencereyi engelledi. yol verilmezse açık pencere olduğu sayfada öne gelir.
export function programiGetir(yol?: string): boolean {
  const { availWidth: en, availHeight: boy } = window.screen;
  // Boş adres, açık olan aynı adlı pencereyi yenilemeden verir; yoksa boş pencere açar.
  const pencere = window.open('', PENCERE_ADI, `popup,width=${String(en)},height=${String(boy)},left=0,top=0`);
  if (pencere === null) return false;
  if (programDegilMi(pencere)) pencere.location.replace(yol ?? '/');
  else if (yol !== undefined) pencere.postMessage({ tur: 'tmi-git', yol } satisfies GitIletisi, window.location.origin);
  pencere.focus();
  return true;
}

// CORE MES'ten açılan başlangıç penceresi ikinci bir CORE MES açmaz: bu pencere kendi adını alır, "Aç" onu bulur.
export function baslangiciAc(): boolean {
  window.name = PENCERE_ADI;
  return window.open(BASLANGIC_YOLU, 'core-mes-baslangic', 'popup,width=420,height=620') !== null;
}

export function ProgramKoprusu(): null {
  const git = useNavigate();
  useEffect(() => {
    const dinle = (o: MessageEvent<unknown>) => {
      if (o.origin !== window.location.origin || !gitIletisiMi(o.data)) return;
      void git(o.data.yol);
    };
    window.addEventListener('message', dinle);
    return () => { window.removeEventListener('message', dinle); };
  }, [git]);
  return null;
}
