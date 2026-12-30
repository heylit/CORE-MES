import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bant, Dugme, OnayPenceresi, Rozet, useBildirim } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { SatirdanGit } from './karar-etiketi.tsx';
import './bugun/bugun.css';

// Biten işin sonucu; `ek` sonuçtan sonra yapılabilecek iştir (etiket bas, telafi emri aç) ve başka sayfadadır, `dugme` aynı yerde yapılır.
// `surer`: işin kalanı var (bir kısmına karar verildi); sıradaki iş, aynı işin kalanıdır.
export interface Bitis { ileti: string; ton?: 'tamam' | 'uyari'; ek?: { metin: string; simge: SimgeAdi; yol: string }; dugme?: ReactNode; surer?: boolean }
// Kalite işleri'nden açılan panel işi bitirince sıradaki açılır. `bitti` sıradaki belli olana kadar bekletir; düğme o sırada kapalı kalır.
export interface PanelAkisi { kapat: () => void; bitti: (b: Bitis) => Promise<void> }

// İlk işin düğmesine basan ikinci dokunuş, aynı yerde açılan sıradaki işin düğmesine düşmesin.
export const ACILIS_KILIDI_MS = 800;
// Açık işin süzgeçteki yeri; `git` komşu işi, `sonraki` listeden düşen işin ardındakini açar.
export interface IsSirasi { yer: number; toplam: number; git: (yon: 1 | -1) => void; sonraki: () => void; dustu: boolean }
const Baglam = createContext<{ son: Bitis | null; kilitli: boolean; sira: IsSirasi | null }>({ son: null, kilitli: false, sira: null });
export const useAcilisKilidi = (): boolean => useContext(Baglam).kilitli;
// Düğme kaydettikten sonra ne olacağını söyler; ardında iş yoksa ve listeden açılmadıysa yalnız kendi işini yazar.
export function useVeSiradaki(): (metin: string) => string {
  const { sira } = useContext(Baglam);
  return (metin) => (sira !== null && sira.toplam > 1 ? `${metin} ve sıradaki` : metin);
}

// Aynı anda gelen iki dokunuş, düğme kapanmadan ikisi de basılmış sayılır; ikincisi yeni istek kimliğiyle ikinci karar isteği olurdu.
export function useTekYazim(): { al: () => boolean; birak: () => void } {
  const suruyor = useRef(false);
  return { al: () => { if (suruyor.current) return false; suruyor.current = true; return true; }, birak: () => { suruyor.current = false; } };
}

// Aynı yerde yeni açılan düğme ilk an kapalıdır.
export function useIlkAnKilidi(kilitle = true): boolean {
  const [kilitli, kilitliYaz] = useState(kilitle);
  useEffect(() => {
    if (!kilitli) return undefined;
    const sure = setTimeout(() => { kilitliYaz(false); }, ACILIS_KILIDI_MS);
    return () => { clearTimeout(sure); };
  }, []);
  return kilitli;
}

export function AkisSaglayici({ son, sira = null, children }: { son: Bitis | null; sira?: IsSirasi | null; children: ReactNode }) {
  const kilitli = useIlkAnKilidi(son !== null);
  return <Baglam.Provider value={{ son, kilitli, sira }}>{children}</Baglam.Provider>;
}

export function BitisSatiri({ b, yazildi = false }: { b: Bitis; yazildi?: boolean }) {
  const gezin = useNavigate();
  const hedef = useRef('');
  const cikis = useKapatmaSorusu(yazildi, () => { void gezin(hedef.current); }, true);
  const git = (yol: string) => { hedef.current = yol; cikis.kapat(); };
  return (
    <>
      <div className="tc-km1-son" role="status">
        <Rozet ton={b.ton ?? 'tamam'}>Bitti</Rozet><span>{b.ileti}</span>
        {b.ek && <Dugme simge={b.ek.simge} onClick={() => { git(b.ek!.yol); }}>{b.ek.metin}</Dugme>}
        <SatirdanGit.Provider value={git}>{b.dugme}</SatirdanGit.Provider>
      </div>
      {cikis.soru}
    </>
  );
}
// Sıradaki işi olmayan pencere (kayıt formu, Onaylar) sonucu bildirimle söyler; `ek` bildirimin düğmesi olur.
export function useBitisiBildir(): (b: Bitis) => void {
  const { bildir } = useBildirim();
  const gezin = useNavigate();
  return ({ ton, ileti, ek }) => { bildir(ton ?? 'tamam', ileti, ek && { eylem: { etiket: ek.metin, yap: () => { void gezin(ek.yol); } } }); };
}
// Dokunmatikte alan odak alırsa ekran klavyesi pencerenin yarısını kapatır; orada odak pencerenin başında kalır.
const alanaOdak = (): boolean => typeof matchMedia !== 'function' || matchMedia('(pointer: fine)').matches;
const ILK_ALAN = ':is(input:not([type="checkbox"], [type="radio"], [type="file"], [type="hidden"]), textarea, select):not(:disabled)';

// Bildirim sıradaki işin karar düğmesini örterdi; önceki işin sonucu, işin sıradaki yeri ve komşu işler bu yüzden panelin içinde yazar.
// Satırdaki düğme başka sayfaya ya da başka işe götürür; açık işte yazılan varsa önce sorulur.
export function SonIs({ yazildi }: { yazildi: boolean }) {
  const { son, sira } = useContext(Baglam);
  const kutu = useRef<HTMLDivElement>(null);
  const [gidilecek, gidilecekYaz] = useState<(() => void) | null>(null);
  const cikis = useKapatmaSorusu(yazildi, () => { gidilecek?.(); }, true);
  const git = (yap: () => void) => { if (yazildi) { gidilecekYaz(() => yap); cikis.kapat(); } else yap(); };
  // Pencere ilk odağı işaretli öğeye verir; işaret olmazsa odak oklara düşerdi.
  useLayoutEffect(() => {
    const el = kutu.current;
    (alanaOdak() ? el?.closest('[role="dialog"]')?.querySelector(ILK_ALAN) ?? el : el)?.setAttribute('data-ilk-odak', '');
  }, []);
  if (sira === null) return son && <BitisSatiri b={son} yazildi={yazildi} />;
  return (
    <div className="tc-km1-sira" ref={kutu} tabIndex={-1}>
      {son && <BitisSatiri b={son} yazildi={yazildi} />}
      {sira.dustu && <Bant ton="uyari" eylem={<Dugme onClick={() => { git(sira.sonraki); }}>{sira.toplam > 0 ? 'Sıradaki iş' : 'Listeye dön'}</Dugme>}>Bu iş listeden düştü; başkası bitirmiş olabilir.</Bant>}
      {sira.toplam > 1 && !sira.dustu && (
        <span className="tc-km1-gezinti">
          <Dugme simge="chev-left" aria-label="Önceki iş" disabled={sira.yer <= 1} onClick={() => { git(() => { sira.git(-1); }); }} />
          <span>Bu pencerede yapılan işler: {sira.yer} / {sira.toplam}</span>
          <Dugme simge="chev-right" aria-label="Sonraki iş" disabled={sira.yer >= sira.toplam} onClick={() => { git(() => { sira.git(1); }); }} />
        </span>
      )}
      {cikis.soru}
    </div>
  );
}

// Yazılmış ama kaydedilmemiş değer pencere kapanırken ya da başka işe geçerken (`gecis`) sorulmadan silinmez.
export function useKapatmaSorusu(yazildi: boolean, kapat: () => void, gecis = false): { kapat: () => void; soru: ReactNode } {
  const [acik, acikYaz] = useState(false);
  return {
    kapat: () => { if (yazildi) acikYaz(true); else kapat(); },
    soru: (
      <OnayPenceresi acik={acik} baslik="Karar yazılmadı" onayMetni={gecis ? 'Kaydetmeden geç' : 'Kaydetmeden kapat'} vazgecMetni="Geri dön" tehlikeli onayla={kapat} vazgec={() => { acikYaz(false); }}>
        <p>Girdikleriniz kaydedilmedi; {gecis ? 'geçerseniz' : 'kapatırsanız'} silinir.</p>
      </OnayPenceresi>
    ),
  };
}
