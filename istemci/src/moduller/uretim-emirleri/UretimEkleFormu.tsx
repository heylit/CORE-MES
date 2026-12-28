import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AramaliSecim, Bant, Dugme, FormBolumu, FormHucre, FormIzgara, Girdi, OnayPenceresi, Pencere, Secim } from '../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../ortak/rota/kaydedilmemis-is.ts';
import type { GirisAlani, GirisTaslagi } from './uretim-akisi-giris.ts';
import './uretim-ekle-formu.css';

// 5425: "Üretim ekle" formunun alanları. Seçenekleri, hatayı ve yazmayı UretimEkle.tsx verir.
interface Secenek { deger: string; baslik: string }
// Adımın türüne göre gelen soru (fason firması, hizmet sipariş satırı).
export interface EkSoru { anahtar: string; hata: string | undefined; ciz: (hata: string | undefined) => ReactNode }
interface Ozellikler {
  d: GirisTaslagi; hatalar: Partial<Record<GirisAlani, string>>; ekSorular: readonly EkSoru[]; tur: 'uretim' | 'fason' | 'sayilmaz';
  emirler: readonly Secenek[]; adimlar: readonly Secenek[]; uretenler: readonly Secenek[]; makineler: readonly Secenek[]; nedenler: readonly Secenek[];
  atananMakine: string; fasonGidis: boolean; fasonDonus: boolean; ekDolu: boolean; bilgi: ReactNode; engel: ReactNode; ret: string | null; kaydediliyor: boolean;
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

function ZamanAlani({ ad, deger, yaz, hata }: { ad: string; deger: string; yaz: (v: string) => void; hata: string | undefined }) {
  const p = parcala(deger);
  return (
    <>
      <FormHucre genislik="kisa"><Girdi etiket={`${ad} tarihi`} type="date" value={p.gun} hata={hata} onChange={(o) => { yaz(birlestir(o.target.value, p.saat)); }} /></FormHucre>
      <FormHucre genislik="kisa"><Girdi etiket={`${ad} saati`} type="time" value={p.saat} onChange={(o) => { yaz(birlestir(p.gun, o.target.value)); }} /></FormHucre>
    </>
  );
}

export function UretimEkleFormu(x: Ozellikler) {
  const kimlik = useId();
  const kok = useRef<HTMLFormElement>(null);
  const [denendi, setDenendi] = useState(false);
  const [soruyor, setSoruyor] = useState(false);
  const cevap = useRef<HTMLDivElement>(null);
  const cevapVar = x.ret !== null || x.engel !== null;
  useEffect(() => { if (x.kayitNo > 0) kok.current?.querySelector<HTMLElement>('[inputmode="numeric"]:enabled')?.focus(); }, [x.kayitNo]);
  // Kaydet basılınca form çoğu ekranda sona kaydırılmıştır: sunucunun reddi ya da onay isteği başta, görünmeden kalırdı.
  useEffect(() => {
    if (x.kaydediliyor || !cevapVar) return;
    cevap.current?.scrollIntoView?.({ block: 'start' });
    cevap.current?.focus({ preventScroll: true });
  }, [x.kaydediliyor, cevapVar]);
  const fason = x.tur === 'fason';
  // Onay beklerken yazmanın tek yolu kutudaki "Onaylayıp yaz"dır; bir alan değişirse engel kalkar ve Kaydet açılır.
  const kapali = x.tur === 'sayilmaz' || x.engel !== null;
  const h = denendi ? x.hatalar : {};
  const eksik = Object.keys(x.hatalar).length + x.ekSorular.filter((s) => s.hata !== undefined).length;
  // "Kaydet ve yeni"den kalan emir, operasyon, üreten ve makine yazılan bilgi sayılmaz.
  const dolu = x.ekDolu || (['giden', 'saglam', 'hurda', 'neden', 'baslangic', 'bitis'] as const).some((a) => x.d[a] !== '');
  useAyrilmaUyarisi('Üretim ekle', dolu);
  const gonder = (yeni: boolean) => {
    if (x.kaydediliyor || kapali) return;
    if (eksik === 0) { setDenendi(false); x.kaydet(yeni); return; }
    setDenendi(true);
    // Hatalar çizildikten sonra ilk hatalı alana gidilir.
    setTimeout(() => { kok.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-hatali] :is(button, input)')?.focus(); }, 0);
  };
  const kapatmayiIste = () => { if (x.kaydediliyor) return; if (dolu) setSoruyor(true); else x.kapat(); };
  const adet = (a: 'giden' | 'saglam' | 'hurda', etiket: string, kapali = false) => (
    <FormHucre genislik="orta"><Girdi etiket={etiket} inputMode="numeric" autoComplete="off" value={x.d[a]} hata={h[a]} disabled={kapali} onChange={(o) => { x.yaz(a, o.target.value); }} /></FormHucre>
  );
  return (
    <>
      <Pencere acik kapat={kapatmayiIste} baslik={fason ? 'Fason hareketi ekle' : 'Üretim ekle'} tur="orta" yaziSorusu={false} alt={(
        <>
          {denendi && eksik > 0 && <small role="status" className="tc-ue-eksik">{eksik} alan eksik ya da hatalı</small>}
          <Dugme onClick={kapatmayiIste} disabled={x.kaydediliyor}>Vazgeç</Dugme>
          <Dugme disabled={x.kaydediliyor || kapali} onClick={() => { gonder(true); }}>Kaydet ve yeni</Dugme>
          <Dugme tur="birincil" simge="check" type="submit" form={kimlik} yukleniyor={x.kaydediliyor} disabled={kapali}>Kaydet</Dugme>
        </>
      )}>
        <form ref={kok} id={kimlik} className="tc-ue-form" aria-label="Üretim ekle" noValidate onSubmit={(o: FormEvent) => { o.preventDefault(); gonder(false); }}>
          {cevapVar && (
            <div ref={cevap} tabIndex={-1} className="tc-ue-cevap">
              {x.ret !== null && <Bant ton="hata">{x.ret}</Bant>}
              {x.engel}
            </div>
          )}
          {/* Kayıt sürerken yazılan basamak cevapla birlikte silinir, kalanı eksik adet olarak giderdi; alanlar cevap gelene kadar kapalıdır. */}
          <fieldset className="tc-ue-alanlar" disabled={x.kaydediliyor}>
            <FormBolumu baslik="İş">
              <FormIzgara>
                <FormHucre genislik="yarim">
                  <div className="tc-alan" data-hatali={h.emir === undefined ? undefined : ''}>
                    <span className="tc-alan-etiket">Emir</span>
                    <AramaliSecim etiket="Emir" secenekler={x.emirler} deger={x.d.emir} sec={(v) => { x.yaz('emir', v); }} araDegisti={x.emirAra} yerTutucu="Emir seçin" araYerTutucu="Emir no ya da parça yazın" />
                    {h.emir !== undefined && <small className="tc-ue-eksik">{h.emir}</small>}
                  </div>
                </FormHucre>
                <FormHucre genislik="yarim"><Secim etiket="Operasyon" value={x.d.adim} bosSecenek="Seçin" secenekler={x.adimlar} hata={h.adim} disabled={x.d.emir === ''} onChange={(o) => { x.yaz('adim', o.target.value); }} /></FormHucre>
              </FormIzgara>
              {x.bilgi}
            </FormBolumu>
            {x.tur !== 'sayilmaz' && (
              <FormBolumu baslik="Adet" aciklama={fason ? undefined : 'Giriş operasyonu başlatır; giren adede ulaşınca operasyon biter.'}>
                <FormIzgara>
                  {fason && adet('giden', 'Fasona giden', !x.fasonGidis)}
                  {adet('saglam', fason ? 'Dönen sağlam' : 'Sağlam', fason && !x.fasonDonus)}
                  {adet('hurda', fason ? 'Dönen hasarlı' : 'Hurda', fason && !x.fasonDonus)}
                  {!fason && Number(x.d.hurda) > 0 && <FormHucre genislik="orta"><Secim etiket="Hurda nedeni" value={x.d.neden} bosSecenek="Seçin" secenekler={x.nedenler} hata={h.neden} onChange={(o) => { x.yaz('neden', o.target.value); }} /></FormHucre>}
                </FormIzgara>
                {x.ekSorular.map((s) => <div key={s.anahtar} data-hatali={denendi && s.hata !== undefined ? '' : undefined}>{s.ciz(denendi ? s.hata : undefined)}</div>)}
              </FormBolumu>
            )}
            {x.tur === 'uretim' && (
              <FormBolumu baslik="Kim, nerede, ne zaman" aciklama="Zaman boşsa kayıt şimdiye, yalnız tarih yazılırsa o güne yazılır.">
                <FormIzgara>
                  <FormHucre genislik="yarim"><Secim etiket="Üreten" value={x.d.ureten} bosSecenek="Seçin" secenekler={x.uretenler} hata={h.ureten} onChange={(o) => { x.yaz('ureten', o.target.value); }} /></FormHucre>
                  <FormHucre genislik="yarim"><Secim etiket="Makine" value={x.d.makine === '' ? x.atananMakine : x.d.makine} bosSecenek="Operasyonun makinesi" secenekler={x.makineler} hata={h.makine} onChange={(o) => { x.yaz('makine', o.target.value); }} /></FormHucre>
                  <ZamanAlani ad="Başlangıç" deger={x.d.baslangic} yaz={(v) => { x.yaz('baslangic', v); }} hata={h.baslangic} />
                  <ZamanAlani ad="Bitiş" deger={x.d.bitis} yaz={(v) => { x.yaz('bitis', v); }} hata={h.bitis} />
                </FormIzgara>
              </FormBolumu>
            )}
          </fieldset>
        </form>
      </Pencere>
      <OnayPenceresi acik={soruyor} baslik="Kaydedilmemiş değişiklikler" onayMetni="Kaydetmeden çık" tehlikeli onayla={() => { setSoruyor(false); x.kapat(); }} vazgec={() => { setSoruyor(false); }}>
        <p>Yaptığınız değişiklikler kaydedilmedi. Çıkarsanız silinir.</p>
      </OnayPenceresi>
    </>
  );
}
