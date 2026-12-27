import { useContext, useEffect, useRef, useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { LISTE_GORUNUMU_AD_SINIRI } from '#paylasilan/liste-gorunumu.ts';
import { anahtarlar } from '../veri/anahtarlar.ts';
import { duzensiz, useKayitliGorunumler, type KayitliGorunum } from '../veri/gorunum-hesabi.ts';
import { Dugme } from './Dugme.tsx';
import { Simge } from './Simge.tsx';
import { useTelefon } from './telefon.ts';
import './gorunum-sekmeleri.css';

// Hazır ve kayıtlı görünüm aynı adı taşıyabilir (5240); seçim bu yüzden adla değil kimlikle tutulur.
const kimlik = (g: Pick<KayitliGorunum, 'ad' | 'yalnizBurada'>): string => `${g.yalnizBurada ? 'burada' : 'hesap'}:${g.ad}`;
const KAYITLI_KIMLIGI = /^(?:burada|hesap):/;
const HESABA_GECMEDI = 'Hesaba geçmedi, yalnız bu tarayıcıda duruyor. Görünümü seçip yeniden kaydedin; kaydedilemezse nedeni yazar.';
const BU_CIHAZDA = 'Bu cihazda kaydedildi. Cihaz hesaba yazmaz; görünüm yalnız bu tarayıcıda durur.';
const hazirKimligi = (ad: string): string => `hazir:${ad}`;

interface SeritOzellikleri {
  etiket: string;
  tablo: string;
  kullaniciNo: number | null;
  hazirAdlar: readonly string[];
  // Seçili kayıtlı görünümün kimliği; hazır görünüm seçiliyse çağıranın kendi değeri ya da null.
  secili: string | null;
  seciliYaz: Dispatch<SetStateAction<string | null>>;
  simdiki: () => unknown;
  uygula: (deger: unknown) => void;
  // Hazır görünümlerin düğmeleri.
  children: ReactNode;
}

// Kayıtlı görünümler şeridi: sekmeler, silme ve adıyla kaydetme. Kayıt kişinin hesabına yazılır (5240); yazılmadan sekme eklenmez,
// silinmeden sekme kalkmaz. Oturum bilinmiyorsa yalnız hazır görünümler çıkar, kaydetme yoktur.
export function GorunumSeridi({ etiket, tablo, kullaniciNo, hazirAdlar, secili, seciliYaz, simdiki, uygula, children }: SeritOzellikleri) {
  const [kayitli, { hesabaYazmaz, kaydet, sil, kutuAc }] = useKayitliGorunumler(tablo, kullaniciNo);
  const telefon = useTelefon();
  const [form, formYaz] = useState<{ ad: string; suruyor: boolean; hata: string | null } | null>(null);
  const [uyari, uyariYaz] = useState<string | null>(null);
  const [silinen, silinenYaz] = useState<ReadonlySet<string>>(new Set());
  // Süren kaydın formu: kapatılıp yeniden açılan form eski kaydın sonucunu almaz.
  const suren = useRef<object | null>(null);
  const formAcik = form !== null;
  useEffect(() => (formAcik ? kutuAc() : undefined), [formAcik, kutuAc]);
  // Seçili görünüm başka cihazda silinmişse seçim düşer; ekranın süzgeci yerinde kalır.
  useEffect(() => {
    seciliYaz((s) => (s !== null && KAYITLI_KIMLIGI.test(s) && !kayitli.some((g) => kimlik(g) === s) ? null : s));
  }, [kayitli, seciliYaz]);
  const ad = form?.ad.trim() ?? '';
  const adHatali = hazirAdlar.includes(ad);

  const formKapat = () => { suren.current = null; formYaz(null); };
  const kaydetBas = async (o: FormEvent) => {
    o.preventDefault();
    if (!ad || adHatali || suren.current !== null) return;
    const bu = {};
    suren.current = bu;
    formYaz({ ad, suruyor: true, hata: null });
    uyariYaz(null);
    const hata = await kaydet(ad, simdiki(), telefon);
    if (suren.current !== bu) {
      if (hata !== null) uyariYaz(`${ad}: ${hata}`);
      return;
    }
    suren.current = null;
    if (hata === null) { seciliYaz(kimlik(hesabaYazmaz ? { ad, yalnizBurada: true } : { ad })); formYaz(null); }
    else formYaz({ ad, suruyor: false, hata });
  };
  const silBas = async (g: KayitliGorunum) => {
    const bu = kimlik(g);
    silinenYaz((o) => new Set(o).add(bu));
    uyariYaz(null);
    const hata = await sil(g);
    silinenYaz((o) => { const y = new Set(o); y.delete(bu); return y; });
    if (hata === null) seciliYaz((s) => (s === bu ? null : s));
    else uyariYaz(`${g.ad}: ${hata}`);
  };

  return (
    <div className="tc-gorunumler" role="group" aria-label={etiket}>
      <div className="tc-gorunumler-liste">
        {children}
        {kayitli.map((g) => (
          <span key={kimlik(g)} className="tc-gorunum-kayitli">
            <button
              type="button" className="tc-gorunum" aria-pressed={secili === kimlik(g)}
              onClick={() => { seciliYaz(kimlik(g)); uygula(telefon ? duzensiz(g.deger) : g.deger); }}
              {...(g.yalnizBurada ? { title: hesabaYazmaz ? BU_CIHAZDA : HESABA_GECMEDI } : {})}
            >
              {hazirAdlar.includes(g.ad) ? `${g.ad} (kayıtlı)` : g.ad}
              {g.yalnizBurada && <span className={`tc-gorunum-burada${hesabaYazmaz ? '' : ' tc-gorunum-gecmedi'}`}>yalnız bu tarayıcıda</span>}
            </button>
            {(g.yalnizBurada || !hesabaYazmaz) && (
              <button
                type="button" className="tc-gorunum-sil" aria-label={`Görünümü sil: ${g.ad}`} title="Görünümü sil"
                disabled={silinen.has(kimlik(g))} onClick={() => { void silBas(g); }}
              >
                <Simge ad="x" boyut="k" />
              </button>
            )}
          </span>
        ))}
        {form === null && kullaniciNo !== null && (
          <button type="button" className="tc-gorunum tc-gorunum-ekle" onClick={() => { formYaz({ ad: '', suruyor: false, hata: null }); }}>
            <Simge ad="plus" boyut="k" /> Görünümü kaydet
          </button>
        )}
      </div>
      {uyari !== null && <p className="tc-gorunum-uyari" role="alert">{uyari}</p>}
      {form !== null && (
        <form className="tc-gorunum-form" onSubmit={(o) => { void kaydetBas(o); }}>
          <input
            className="tc-alan-kutu" aria-label="Görünüm adı" placeholder="Görünüm adı" maxLength={LISTE_GORUNUMU_AD_SINIRI} autoFocus value={form.ad}
            readOnly={form.suruyor} aria-invalid={adHatali || undefined} onChange={(o) => { formYaz({ ...form, ad: o.target.value, hata: null }); }}
            onKeyDown={(o) => { if (o.key === 'Escape') { o.stopPropagation(); formKapat(); } }}
          />
          <Dugme type="submit" tur="birincil" yukleniyor={form.suruyor} disabled={!ad || adHatali}>Kaydet</Dugme>
          <Dugme type="button" onClick={formKapat}>Vazgeç</Dugme>
          {adHatali && <span className="tc-gorunum-uyari" role="status">Bu ad hazır görünümde var.</span>}
          {form.hata !== null && <span className="tc-gorunum-uyari" role="alert">{form.hata}</span>}
        </form>
      )}
    </div>
  );
}

interface Ozellikler {
  etiket: string;
  tablo: string;
  hazir: readonly KayitliGorunum[];
  simdiki: () => unknown;
  uygula: (deger: unknown) => void;
}

// 3881: listenin üstünde kayıtlı görünümler. Hazır görünümleri ekran verir; kullanıcı o anki görünümü (süzgeç, sıralama,
// sütun düzeni; ne saklanacağını ekran `simdiki` ile söyler) adıyla saklar, seçince ekran `uygula` ile geri kurar.
export function GorunumSekmeleri({ hazir, uygula, ...serit }: Ozellikler) {
  const oturum = useContext(QueryClientContext)?.getQueryData<Kullanici | null>(anahtarlar.oturum);
  // İlk hazır görünüm (Tümü) açılışta seçilidir: ekran süzgeçsiz açılır.
  const [secili, seciliYaz] = useState<string | null>(hazir[0] ? hazirKimligi(hazir[0].ad) : null);
  return (
    <GorunumSeridi {...serit} kullaniciNo={oturum?.id ?? null} hazirAdlar={hazir.map((g) => g.ad)} secili={secili} seciliYaz={seciliYaz} uygula={uygula}>
      {hazir.map((g) => (
        <button
          key={g.ad} type="button" className="tc-gorunum" aria-pressed={secili === hazirKimligi(g.ad)}
          onClick={() => { seciliYaz(hazirKimligi(g.ad)); uygula(g.deger); }}
        >
          {g.ad}
        </button>
      ))}
    </GorunumSeridi>
  );
}
