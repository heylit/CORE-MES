import { useEffect, useMemo, useRef, useState } from 'react';
import type { ElleYazilanStatu, HazirlikMaddesi, StatuTopluCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import {
  adimMaddesi, aralik, bul, emirKapali, gecerliSecim, gerekceIsteyenSayisi, geriAlGovdeleri, istekGovdeleri, oncekiDefteri, secimiAcKapa, tekDokunusEylemi, yazilacaklar, yazimOzeti,
  type Kalem, type MaddeEylemi, type MatrisEmri, type OncekiDefter, type YazimOzeti,
} from './adim-matrisi.ts';
import { KimlikDefteri, topluGonder } from './kimlik-defteri.ts';
import { useMaddeYazimi } from './madde-yazimi.ts';

// Listeden birçok adıma birden durum ya da hazırlık yazma (3604, 3738; 5655'ten beri emir listesinde). Yazmadan önce sayım gösterilir, son yazım bir
// sonraki işleme kadar geri alınabilir durur. Sunucu yine kalem başına karar verir.
export interface Plan { mod: 'yaz' | 'don'; kalemler: Kalem[]; statu: ElleYazilanStatu | null; not: string; calisanOnay: boolean }
export interface SonYazim { ozet: YazimOzeti; yazilanlar: Kalem[]; onceki: OncekiDefter; plan: Plan; geriAlindi: boolean }
const UC = '/adimli-emirler/statu-toplu';

// `gorunen`: süzgece uyan bütün emirler (bütün sayfalar). `uyanlar`: adım süzgecine de uyan kalemler; "Tümünü seç" yalnız bunları alır.
export function useTopluDurum({ acik, gorunen, uyanlar, yenile, oku }: {
  acik: boolean; gorunen: readonly MatrisEmri[]; uyanlar: readonly Kalem[]; yenile: () => Promise<void>; oku: () => Promise<readonly MatrisEmri[]>;
}) {
  const [secim, secimYaz] = useState<ReadonlySet<string>>(new Set());
  const [sonBasilan, sonBasilanYaz] = useState<string | null>(null);
  const [madde, maddeYaz] = useState<HazirlikMaddesi | null>(null);
  const [plan, planYaz] = useState<Plan | null>(null);
  const [son, sonYaz] = useState<SonYazim | null>(null);
  const [mesgul, mesgulYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  // Tekrar korumalı komut: her parça isteği kendi kimliğini taşır; sonucu bilinmeyen hatadan sonraki basış parçaların kimliğini korur.
  const [defter] = useState(() => new KimlikDefteri());
  // Veri yenilenince ya da süzgeç değişince listede olmayan seçim düşer; sayfa değişince durur.
  const secili = useMemo(() => (acik ? gecerliSecim(secim, gorunen) : new Set<string>()), [acik, secim, gorunen]);
  const kalemler = useMemo(() => [...secili].flatMap((k) => bul(gorunen, k) ?? []), [secili, gorunen]);
  const hazirlik = useMaddeYazimi(yenile, (kalanlar) => { secimYaz(new Set(kalanlar)); });
  const oncekiAcik = useRef(acik);
  useEffect(() => {
    if (oncekiAcik.current && !acik) { secimYaz(new Set()); planYaz(null); hazirlik.planYaz(null); maddeYaz(null); }
    oncekiAcik.current = acik;
  }, [acik]);

  const planlariKapat = () => { planYaz(null); hazirlik.planYaz(null); };
  const secimiDegistir = (l: readonly Kalem[]) => { planlariKapat(); secimYaz(secimiAcKapa(secili, l.filter((k) => !emirKapali(k.emir)).map((k) => k.anahtar))); };
  // Shift: aynı emirde son basılan adımla arası da seçilir.
  const adimiSec = (k: Kalem, shift: boolean) => {
    const onceki = shift && sonBasilan !== null ? bul(gorunen, sonBasilan) : null;
    sonBasilanYaz(k.anahtar);
    if (onceki !== null && onceki.emir.emirId === k.emir.emirId) {
      planlariKapat();
      secimYaz(new Set([...secili, ...aralik(k.emir, onceki.adim.opNo, k.adim.opNo).map((x) => x.anahtar)]));
      return;
    }
    secimiDegistir([k]);
  };
  const yalnizSec = (l: readonly Kalem[]) => { planlariKapat(); secimYaz(new Set(l.filter((k) => !emirKapali(k.emir)).map((k) => k.anahtar))); };
  const temizle = () => { planlariKapat(); secimYaz(new Set()); };

  const uygula = async (p: Plan) => {
    const hedef = p.mod === 'don' ? null : p.statu;
    const yazilanlar = yazilacaklar(p.kalemler, hedef, p.calisanOnay);
    mesgulYaz(true); hataYaz(null);
    try {
      const cevaplar = await topluGonder(defter, istekGovdeleri(yazilanlar, hedef, p.not, p.calisanOnay), (govde, d) => api.post<StatuTopluCevabi>(UC, govde, d));
      const ozet = yazimOzeti(cevaplar);
      const basarisiz = new Set(ozet.basarisiz.map((b) => b.anahtar));
      secimYaz(basarisiz);
      planYaz(null);
      sonYaz({ ozet, yazilanlar: yazilanlar.filter((k) => !basarisiz.has(k.anahtar)), onceki: oncekiDefteri(yazilanlar), plan: p, geriAlindi: false });
      void yenile();
    } catch (x) { hataYaz(hataIletisi(x, 'Durum yazılamadı.')); } finally { mesgulYaz(false); }
  };
  const geriAl = async () => {
    if (son === null) return;
    mesgulYaz(true); hataYaz(null);
    try {
      const cevaplar = await topluGonder(defter, geriAlGovdeleri(son.yazilanlar, son.onceki), (govde, d) => api.post<StatuTopluCevabi>(UC, govde, d));
      sonYaz({ ...son, geriAlindi: true, ozet: { ...yazimOzeti(cevaplar), yazildi: 0 }, yazilanlar: [] });
      void yenile();
    } catch (x) { hataYaz(hataIletisi(x, 'Geri alınamadı.')); } finally { mesgulYaz(false); }
  };
  // Durumu değişmiş kalem: güncel veri okunur, aynı yazım seçili kalan kalemler için yeniden sayılıp onaya sunulur.
  const guncelKalemler = async () => { const g = await oku(); return [...secim].flatMap((k) => bul(g, k) ?? []); };
  const yenidenDene = async () => { if (son !== null) planYaz({ ...son.plan, kalemler: await guncelKalemler() }); };
  const hazirlikYenidenDene = async () => {
    const s = hazirlik.son;
    if (s !== null) hazirlik.planYaz({ madde: s.madde, eylem: s.eylem, gerekce: s.gerekce, kalemler: await guncelKalemler(), tek: false });
  };
  const planAc = (mod: 'yaz' | 'don', statu: ElleYazilanStatu | null, not: string) => { sonYaz(null); hazirlik.sonYaz(null); planYaz({ mod, kalemler, statu: mod === 'don' ? null : statu, not, calisanOnay: false }); };
  const maddeAc = (l: Kalem[], eylem: MaddeEylemi, tek: boolean) => {
    if (madde === null) return;
    sonYaz(null);
    hazirlik.baslat(l, madde, eylem, tek, gerekceIsteyenSayisi(l, madde, eylem) > 0);
  };
  // Hazırlık maddesi seçiliyken adımın hücresine tek dokunuş hazır ile hazır değil arasında geçirir.
  const maddeyeDokun = (k: Kalem) => {
    const eylem = madde === null || emirKapali(k.emir) ? null : tekDokunusEylemi(adimMaddesi(k.adim, madde));
    if (eylem !== null) maddeAc([k], eylem, true);
  };
  const eksikler = madde === null ? [] : uyanlar.filter((k) => !emirKapali(k.emir) && adimMaddesi(k.adim, madde)?.hal === 'eksik');
  return {
    secili, kalemler, gorunen, uyanlar, secimiDegistir, adimiSec, yalnizSec, temizle, plan, planYaz, planAc, son, sonYaz, mesgul, hata, uygula, geriAl, yenidenDene,
    madde, maddeSec: (m: HazirlikMaddesi | null) => { planlariKapat(); maddeYaz(m); }, maddeAc, maddeyeDokun, eksikler, hazirlik, hazirlikYenidenDene,
  };
}
export type TopluDurum = ReturnType<typeof useTopluDurum>;
