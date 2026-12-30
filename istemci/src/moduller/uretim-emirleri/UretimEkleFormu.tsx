import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AramaliAlan, Bant, Dugme, FormKarti, Girdi, OnayPenceresi, OzetliForm, Pencere, Secim, type FormOzeti, type FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../ortak/rota/kaydedilmemis-is.ts';
import type { GirisAlani, GirisTaslagi } from './uretim-akisi-giris.ts';
import { hurdaVar } from './uretim-ekle-ozeti.ts';
import './uretim-ekle-formu.css';

// 5425, 5502: "Üretim ekle" formunun alanları, ortak özetli formda. Seçenekleri, hatayı, özeti ve yazmayı UretimEkle.tsx verir.
interface Secenek { deger: string; baslik: string }
// Adımın türüne göre gelen soru (fason firması, hizmet sipariş satırı).
export interface EkSoru { anahtar: string; hata: string | undefined; ozet: FormOzetSatiri; ciz: (hata: string | undefined) => ReactNode }
interface Ozellikler {
  d: GirisTaslagi; hatalar: Partial<Record<GirisAlani, string>>; ekSorular: readonly EkSoru[]; tur: 'uretim' | 'fason' | 'sayilmaz';
  emirler: readonly Secenek[]; adimlar: readonly Secenek[]; uretenler: readonly Secenek[]; makineler: readonly Secenek[]; nedenler: readonly Secenek[];
  atananMakine: string; fasonGidis: boolean; fasonDonus: boolean; ekDolu: boolean; bilgi: ReactNode; engel: ReactNode; ret: string | null; kaydediliyor: boolean;
  ozet: FormOzeti;
  // Kaydedilemez; nedeni özette yazar.
  kapali: boolean;
  // Her "Kaydet ve yeni"de artar; sıradaki giriş adetten başlar.
  kayitNo: number;
  emirAra: (metin: string) => void; yaz: (a: GirisAlani, v: string) => void; kaydet: (yeni: boolean) => void; kapat: () => void;
}

// Taslak zamanı "GG.AA.YYYY SS:DD" metni olarak taşır; form gün ve saati ayrı kutuda yazar. Saat tek başına yazılırsa bugündür.
const parcala = (m: string): { gun: string; saat: string } => {
  const t = /^(\d{2})\.(\d{2})\.(\d{4})(?: (\d{2}:\d{2}))?$/.exec(m);
  return t === null ? { gun: '', saat: '' } : { gun: `${t[3]!}-${t[2]!}-${t[1]!}`, saat: t[4] ?? '' };
};
const birlestir = (gun: string, saat: string): string => {
  const g = gun !== '' ? gun : saat === '' ? '' : new Date().toLocaleDateString('sv-SE');
  return g === '' ? '' : `${g.slice(8)}.${g.slice(5, 7)}.${g.slice(0, 4)}${saat === '' ? '' : ` ${saat}`}`;
};

function ZamanAlani({ ad, git, deger, yaz, hata }: { ad: string; git: GirisAlani; deger: string; yaz: (v: string) => void; hata: string | undefined }) {
  const p = parcala(deger);
  return (
    <>
      <div data-git={git}><Girdi etiket={`${ad} tarihi`} type="date" value={p.gun} hata={hata} onChange={(o) => { yaz(birlestir(o.target.value, p.saat)); }} /></div>
      <div><Girdi etiket={`${ad} saati`} type="time" value={p.saat} onChange={(o) => { yaz(birlestir(p.gun, o.target.value)); }} /></div>
    </>
  );
}

export function UretimEkleFormu(x: Ozellikler) {
  const [denendi, setDenendi] = useState(false);
  const [hataNo, setHataNo] = useState(0);
  const [soruyor, setSoruyor] = useState(false);
  const cevap = useRef<HTMLDivElement>(null), adetler = useRef<HTMLDivElement>(null);
  const cevapVar = x.ret !== null || x.engel !== null;
  useEffect(() => { if (x.kayitNo > 0) adetler.current?.querySelector<HTMLElement>('input:enabled')?.focus(); }, [x.kayitNo]);
  // Kaydet basılınca form çoğu ekranda sona kaydırılmıştır: sunucunun reddi ya da onay isteği başta, görünmeden kalırdı.
  useEffect(() => {
    if (x.kaydediliyor || !cevapVar) return;
    cevap.current?.scrollIntoView?.({ block: 'start' });
    cevap.current?.focus({ preventScroll: true });
  }, [x.kaydediliyor, cevapVar]);
  const fason = x.tur === 'fason';
  const h = denendi ? x.hatalar : {};
  // "Kaydet ve yeni"den kalan emir, operasyon, üreten ve makine yazılan bilgi sayılmaz.
  const dolu = x.ekDolu || (['giden', 'saglam', 'hurda', 'neden', 'baslangic', 'bitis'] as const).some((a) => x.d[a] !== '');
  useAyrilmaUyarisi('Üretim ekle', dolu);
  const gonder = (yeni: boolean) => {
    if (x.kaydediliyor || x.kapali) return;
    const hatali = Object.keys(x.hatalar).length > 0 || x.ekSorular.some((s) => s.hata !== undefined);
    setDenendi(hatali);
    if (hatali) setHataNo((n) => n + 1); else x.kaydet(yeni);
  };
  const kapatmayiIste = () => { if (x.kaydediliyor) return; if (dolu) setSoruyor(true); else x.kapat(); };
  const adet = (a: 'giden' | 'saglam' | 'hurda', etiket: string, kapali = false) => (
    <div data-git={a}><Girdi etiket={etiket} inputMode="numeric" autoComplete="off" value={x.d[a]} hata={h[a]} disabled={kapali} onChange={(o) => { x.yaz(a, o.target.value); }} /></div>
  );
  return (
    <>
      <Pencere acik kapat={kapatmayiIste} baslik={fason ? 'Fason hareketi ekle' : 'Üretim ekle'} tur="yan" formlu simge="plus" yaziSorusu={false}>
        <OzetliForm
          ozet={x.ozet} gonder={() => { gonder(false); }} vazgec={kapatmayiIste} suruyor={x.kaydediliyor} kapali={x.kapali} hataNo={hataNo}
          ekDugme={<Dugme disabled={x.kaydediliyor || x.kapali} onClick={() => { gonder(true); }}>Kaydet ve yeni</Dugme>}
        >
          {cevapVar && (
            <div ref={cevap} tabIndex={-1} className="tc-ue-cevap">
              {x.ret !== null && <Bant ton="hata">{x.ret}</Bant>}
              {x.engel}
            </div>
          )}
          <FormKarti simge="flag" baslik="İş">
            <div className="tc-ozf-alanlar">
              <div data-git="emir">
                <AramaliAlan etiket="Emir" zorunlu secenekler={x.emirler} deger={x.d.emir} sec={(v) => { x.yaz('emir', v); }} araDegisti={x.emirAra} yerTutucu="Emir seçin" araYerTutucu="Emir no ya da parça yazın" {...(h.emir === undefined ? {} : { hata: h.emir })} />
              </div>
              <div data-git="adim"><Secim etiket="Operasyon" required value={x.d.adim} bosSecenek="Seçin" secenekler={x.adimlar} hata={h.adim} disabled={x.d.emir === ''} onChange={(o) => { x.yaz('adim', o.target.value); }} /></div>
            </div>
            {x.bilgi !== null && <div className="tc-ue-bilgi">{x.bilgi}</div>}
          </FormKarti>
          {x.tur !== 'sayilmaz' && (
            <FormKarti simge="box" baslik="Adet" not={fason ? undefined : 'Giriş başlatır, giren adet bitirir.'}>
              <div ref={adetler} className="tc-ozf-alanlar tc-ue-adetler">
                {fason && adet('giden', 'Fasona giden', !x.fasonGidis)}
                {adet('saglam', fason ? 'Dönen sağlam' : 'Sağlam', fason && !x.fasonDonus)}
                {adet('hurda', fason ? 'Dönen hasarlı' : 'Hurda', fason && !x.fasonDonus)}
                {!fason && hurdaVar(x.d.hurda) && <div data-git="neden"><Secim etiket="Hurda nedeni" required value={x.d.neden} bosSecenek="Seçin" secenekler={x.nedenler} hata={h.neden} onChange={(o) => { x.yaz('neden', o.target.value); }} /></div>}
              </div>
              {x.ekSorular.map((s) => <div key={s.anahtar} data-git={s.anahtar} data-hatali={denendi && s.hata !== undefined ? '' : undefined}>{s.ciz(denendi ? s.hata : undefined)}</div>)}
            </FormKarti>
          )}
          {x.tur === 'uretim' && (
            <FormKarti simge="users" baslik="Kim, nerede, ne zaman" not="Zaman boşsa şimdi; yalnız tarih yazılırsa o gün sayılır.">
              <div className="tc-ozf-alanlar">
                <div data-git="ureten"><Secim etiket="Üreten" required value={x.d.ureten} bosSecenek="Seçin" secenekler={x.uretenler} hata={h.ureten} onChange={(o) => { x.yaz('ureten', o.target.value); }} /></div>
                <div data-git="makine"><Secim etiket="Makine" value={x.d.makine === '' ? x.atananMakine : x.d.makine} bosSecenek="Operasyonun makinesi" secenekler={x.makineler} hata={h.makine} onChange={(o) => { x.yaz('makine', o.target.value); }} /></div>
              </div>
              <div className="tc-ozf-alanlar tc-ue-zaman">
                <ZamanAlani ad="Başlangıç" git="baslangic" deger={x.d.baslangic} yaz={(v) => { x.yaz('baslangic', v); }} hata={h.baslangic} />
                <ZamanAlani ad="Bitiş" git="bitis" deger={x.d.bitis} yaz={(v) => { x.yaz('bitis', v); }} hata={h.bitis} />
              </div>
            </FormKarti>
          )}
        </OzetliForm>
      </Pencere>
      <OnayPenceresi acik={soruyor} baslik="Kaydedilmemiş değişiklikler" onayMetni="Kaydetmeden çık" tehlikeli onayla={() => { setSoruyor(false); x.kapat(); }} vazgec={() => { setSoruyor(false); }}>
        <p>Yaptığınız değişiklikler kaydedilmedi. Çıkarsanız silinir.</p>
      </OnayPenceresi>
    </>
  );
}
