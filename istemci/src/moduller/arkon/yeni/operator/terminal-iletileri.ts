import { useCallback, useEffect, useRef, useState } from 'react';
import type { useBildirim} from '../../../../ortak/arayuz/index.ts';
import { type BildirimTonu } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { CAKISMA_ILETISI, CAKISMA_OLAYI } from '../../../../../../arkon/web/src/data/cakisma.ts';
import { GERI_AL_TUS_MS } from './kurallar.ts';
import type { Ton } from './tipler.ts';
import type { Ek } from './operator-ortak.ts';

interface TerminalIletileriGirdisi {
  tmiRetiniUstlen: (ileti: string) => void;
  bildir: ReturnType<typeof useBildirim>['bildir'];
  kaldir: (no: number) => void;
  MACHINE: string;
  ekrandakiAnahtar: string;
}

// Ekranın iletileri: söyleme, son işlemin Geri al'ı ve sunucu reddinin iletisi.
export function useTerminalIletileri({
  tmiRetiniUstlen, bildir, kaldir, MACHINE, ekrandakiAnahtar,
}: TerminalIletileriGirdisi) {
  /* bildirimler: tek bildirim düzeninde en son bildirimin "Geri al"ı geçerlidir (eskisi gibi yeni ileti eskisinin yerini alır) */
  const sonBildirim = useRef(0);
  // Geri alınabilir son işlemin bildirimi iyimserdir (TMI cevabından önce verilir): TMI işlemi reddederse kaldırılır.
  const sonIyimser = useRef<number | null>(null);
  // sonIyimser'in bildirim sırası: arkasından başka bildirim gelmediyse reddedilen son işlemin bildirimidir.
  const sonIyimserSirasi = useRef(0);
  // 4637 F2 a: geri alınabilir son işlemin iletisi genişte tuş sütununda da 5 sn durur (parmak tuştan ayrılmadan Geri al); sonraki ileti
  // ya da süre kaldırır. Geri al'ın kuralı bildirimdekiyle aynıdır (yalnız son işlem).
  const [tusGeriAl, tusGeriAlYaz] = useState<{ no: number; metin: string; yap: () => void } | null>(null);
  useEffect(() => {
    if (!tusGeriAl) return undefined;
    const t = window.setTimeout(() => tusGeriAlYaz((g) => (g?.no === tusGeriAl.no ? null : g)), GERI_AL_TUS_MS);
    return () => window.clearTimeout(t);
  }, [tusGeriAl]);
  // Geri al yapıldığı işe ve istasyona bağlıdır: ekrandaki iş değişince iletisi de kalkar, başka işin sayısı geri alınmaz. İşi değiştiren
  // işlemin kendi iletisi aynı çizimde gelir ve yeni işe bağlanır.
  const sonGeriAl = useRef<{ ileti: number; yeni: boolean } | null>(null);
  const ekranAnahtari = `${ekrandakiAnahtar}|${MACHINE}`;
  const oncekiEkranAnahtari = useRef(ekranAnahtari);
  useEffect(() => {
    const g = sonGeriAl.current;
    if (oncekiEkranAnahtari.current !== ekranAnahtari && g !== null && !g.yeni) { kaldir(g.ileti); tusGeriAlYaz(null); sonGeriAl.current = null; }
    else if (g !== null) g.yeni = false;
    oncekiEkranAnahtari.current = ekranAnahtari;
  });
  // Telefonda kartta kısası yazar; tamamı Bildirim görünümündedir.
  const kisaIletiler = useRef(new Map<string, string>());
  // Yalnız telefon genişliğinde kısalan ileti; dik tablette tamamı sığar.
  const telefonIletileri = useRef(new Map<string, string>());
  // Sonuç iletisi yalnız yüzer: aynı karar Bildirdiklerim'de yazar ve rozette orada sayılır, tabloda ikinci kez sayılmaz.
  const sonucIletileri = useRef(new Set<string>());
  const say = useCallback((m: string, _simge: SimgeAdi = 'check', ton: Ton = 'run', ek?: Ek): number => {
    if (ek?.kisa !== undefined) kisaIletiler.current.set(m, ek.kisa);
    if (ek?.telefonda !== undefined) telefonIletileri.current.set(m, ek.telefonda);
    // Uyarı ve bilgi işlem değildir: arkasından gelince Geri al yerinde kalır.
    if (ek?.undo || ek?.islem || ton === 'run') { sonBildirim.current++; tusGeriAlYaz(null); }
    const no = sonBildirim.current;
    const tur: BildirimTonu = ek?.undo ? (ton === 'run' ? 'tamam' : 'bilgi') : ton === 'stop' ? 'hata' : ton === 'run' ? 'tamam' : 'bilgi';
    if (ek?.undo) {
      const geri = ek.undo;
      sonIyimserSirasi.current = no;
      const yap = () => { tusGeriAlYaz(null); if (no === sonBildirim.current) geri(); else bildir('bilgi', 'Bu işlem artık geri alınamaz; sonraki işlem kaydedildi.'); };
      tusGeriAlYaz({ no, metin: m, yap });
      sonIyimser.current = bildir(tur, m, { eylem: { etiket: 'Geri al', yap } });
      sonGeriAl.current = { ileti: sonIyimser.current, yeni: true };
      return sonIyimser.current;
    }
    if (ek?.action) {
      const a = ek.action;
      return bildir(tur, m, { eylem: { etiket: a.l, yap: a.fn } });
    }
    return ek?.sure !== undefined ? bildir(tur, m, { sure: ek.sure }) : bildir(tur, m);
  }, [bildir]);
  const sayRef = useRef(say);
  sayRef.current = say;
  // TMI reddi ekranın kendi iletisiyle söylenir, köprünün aynı ret için verdiği genel bildirim kalkar. Reddedilen durum değişikliğinde
  // iyimser "kaydedildi" bildirimi de kalkar (sayımda kalkmaz: art arda sayımlarda son bildirim reddedilen sayımın olmayabilir).
  // Bağlantı yokken bekleyen işlemin reddi ayrı bildirim olmaz: "Karar bekliyor" olarak listede ve kesinleşme özetinde söylenir.
  // 3764: art arda reddedilen sayımlar (ör. istasyonda hammadde yok) her basışta "+1" ve hata bildirimi üst üste yığıyordu; hata kendiliğinden
  // kapanmadığı için ekranı örtüyordu. Reddedilen sayımın "+1" bildirimi, arkasından başka bildirim gelmediyse kalkar; aynı ret metni
  // ekranda tek bildirim olarak kalır (yenisi eskisinin yerine geçer).
  const sonRet = useRef<{ ileti: string; no: number } | null>(null);
  const retSoyleRef = useRef<(ileti: string, msg: string | undefined, iyimserKalksin: boolean, bekledi: boolean) => void>(() => undefined);
  retSoyleRef.current = (ileti, msg, iyimserKalksin, bekledi) => {
    const sonIyimserinRetti = sonIyimser.current !== null && sonIyimserSirasi.current === sonBildirim.current;
    if ((iyimserKalksin || sonIyimserinRetti) && sonIyimser.current !== null) { kaldir(sonIyimser.current); sonIyimser.current = null; tusGeriAlYaz(null); }
    if (msg) tmiRetiniUstlen(msg);
    if (bekledi) return;
    if (sonRet.current?.ileti === ileti) kaldir(sonRet.current.no);
    sonRet.current = { ileti, no: say(ileti, 'alert', 'stop') };
  };
  useEffect(() => {
    const f = (e: Event) => sayRef.current((e as CustomEvent<{ msg?: string }>).detail?.msg || CAKISMA_ILETISI, 'alert', 'hold');
    window.addEventListener(CAKISMA_OLAYI, f);
    return () => window.removeEventListener(CAKISMA_OLAYI, f);
  }, []);
  return {
    sonBildirim, tusGeriAl, ekranAnahtari, kisaIletiler, telefonIletileri, sonucIletileri, say, sayRef, retSoyleRef,
  };
}
