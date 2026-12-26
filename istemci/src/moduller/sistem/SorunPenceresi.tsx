import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { SorunEylemi } from '#paylasilan/sorun-degerleri.ts';
import type { SorunAyrintisi, SorunOrnegi } from '#paylasilan/sozlesme/sorun.ts';
import { AcilirBolum, Bant, BilgiListesi, CokSatir, Dugme, DurumKutusu, Girdi, GitBaglantisi, Pencere, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { gunlukDosyasiVarMi, yerelGun, type IzlemeAdresi } from './kapanma-yorumu.ts';
import { gunluSaat } from './izleme-yorumu.ts';
import { PaketPenceresi } from './PaketPenceresi.tsx';
import { useSorun, useSorunEylemi, useSorunNotu, type SorunKomutu } from './sorun-sorgusu.ts';
import {
  DURUM_BILGISI, SURUM_BILINMIYOR, TUR_BILGISI, adimSonucu, adimZamani, durumAciklamasi, duzeltmeKodu, kezMetni, kisiMetni, nedenTaninmadiMi, sorunMetni, yerMetni,
} from './sorun-yorumu.ts';
import { SorunCubuklari } from './SorunCubuklari.tsx';
import { useStokDenetimi } from './testler-sorgusu.ts';
import './sorun.css';

const NOT_EN_COK = 1000;

// Kutu pencerenin üstünde açılır; pencere aşağı kaydırılmışsa görünmezdi. Açılınca görünür yere gelir, alan odak alır.
function FormKutusu({ dugmeler, children }: { dugmeler: ReactNode; children: ReactNode }) {
  const kutu = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    kutu.current?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true });
    kutu.current?.scrollIntoView?.({ block: 'center' });
  }, []);
  return <div ref={kutu} className="tc-sorun-kutu">{children}<div className="tc-sorun-dugmeler">{dugmeler}</div></div>;
}

// Yazılmış metin, başka kutu açılınca uyarısız silinmez.
const YARIM_KALDI = 'Önce bunu kaydedin ya da “Vazgeç” deyin.';

type AcikKutu = { tur: 'duzeltildi' | 'yok-say' | 'not'; metin: string; hata?: string };

function Ornekler({ s, simdi, git }: { s: SorunAyrintisi; simdi: number; git: (a: IzlemeAdresi) => void }) {
  const gunluk = (o: SorunOrnegi) => o.hataKodu === null || !gunlukDosyasiVarMi(o.an, simdi) ? null : (
    <Dugme tur="ikincil" simge="search" onClick={() => { git({ sekme: 'gunluk', kayit: null, suzgec: { gun: yerelGun(o.an), hata: o.hataKodu ?? '' } }); }}>Günlükte aç</Dugme>
  );
  if (s.ornekler.length === 0) return <p className="tc-sistem-soluk">Saklanan örnek kalmadı.</p>;
  return (
    <ul className="tc-sorun-ornekler">
      {s.ornekler.map((o, i) => (
        <li key={`${o.an}-${String(i)}`}>
          <span className="tc-sistem-soluk">{[gunluSaat(o.an, simdi), o.surum ?? SURUM_BILINMIYOR, o.kisiId === null ? null : `kişi ${String(o.kisiId)}`, o.hataKodu === null ? null : `hata kodu ${o.hataKodu}`].filter((p) => p !== null).join(' · ')}</span>
          {o.ileti !== null && <p>{o.ileti}</p>}
          {o.yigin !== null && <pre className="tc-izleme-kod">{o.yigin}</pre>}
          {gunluk(o)}
        </li>
      ))}
    </ul>
  );
}

// En yeni kaydın adımları: hatanın hangi işin ardından çıktığı buradan okunur.
function OncekiAdimlar({ o }: { o: SorunOrnegi }) {
  return (
    <section>
      <h3 className="tc-sistem-baslik">Hatadan önce ne yapıldı</h3>
      <ol className="tc-sorun-adimlar">
        {(o.adimlar ?? []).map((a, i) => (
          <li key={`${a.an}-${String(i)}`} data-hata={a.durum >= 400 || undefined}>
            <time dateTime={a.an}>{adimZamani(o.an, a.an)}</time>
            <span className="mono">{a.yontem} {a.uc ?? 'bilinmeyen uç'}</span>
            <small>{adimSonucu(a)}</small>
          </li>
        ))}
      </ol>
    </section>
  );
}

// Sorun kişi kapatana dek açık kalır; fark arada kaybolmuş olabilir.
function SonDenetim({ simdi }: { simdi: number }) {
  const { data, isError } = useStokDenetimi();
  const k = data?.karsilastirma ?? null;
  return (
    <Bant ton="bilgi" rol="note" baslik="Son denetim" eylem={<GitBaglantisi to="/sistem/testler">Testler</GitBaglantisi>}>
      {isError ? 'Son denetim okunamadı.' : data === undefined ? 'Okunuyor.' : k === null ? 'Kayıtlı denetim yok.'
        : `${gunluSaat(k.zaman, simdi)}: ${k.farkSayisi === 0 ? 'uyuşmazlık yok, bütün sayılar tutuyor.' : `${String(k.farkSayisi)} satır tutmuyor.`}`}
    </Bant>
  );
}

const Gorulme = ({ an, surum }: { an: string; surum: string | null }) => <span className="tc-sorun-an"><span>{an}</span><span>· {surum ?? SURUM_BILINMIYOR}</span></span>;

const EYLEM_DUGMESI: Partial<Record<SorunEylemi, { ad: string; simge: 'eye' | 'check' | 'x' | 'rotate' }>> = {
  bak: { ad: 'Bakıyorum', simge: 'eye' },
  duzeltildi: { ad: 'Düzeltildi', simge: 'check' },
  'yok-say': { ad: 'Yok say', simge: 'x' },
  'yeniden-ac': { ad: 'Yeniden aç', simge: 'rotate' },
  coz: { ad: 'Çözüldü', simge: 'check' },
};

function Govde({ s, kapat, git, simdi }: { s: SorunAyrintisi; kapat: () => void; git: (a: IzlemeAdresi) => void; simdi: number }) {
  const yonetir = useYetki().var('guvenlik.yonet');
  const [kutu, kutuYaz] = useState<AcikKutu | null>(null);
  const [paketAcik, paketAcikYaz] = useState(false);
  const eylem = useSorunEylemi(s.id);
  const not = useSorunNotu(s.id);
  const mesgul = eylem.isPending || not.isPending;
  const kutuyuKapat = () => { kutuYaz(null); };
  const uygula = (komut: SorunKomutu) => { eylem.mutate({ ...komut, surum: s.surum }, { onSuccess: kutuyuKapat }); };
  const yarimMi = kutu !== null && kutu.metin.trim() !== (kutu.tur === 'not' ? s.not ?? '' : '');
  const yarimdaDur = (devam: () => void) => { if (yarimMi) kutuYaz({ ...kutu, hata: YARIM_KALDI }); else devam(); };
  const bas = (e: SorunEylemi) => {
    if (kutu?.tur === e) return;
    yarimdaDur(() => { if (e === 'duzeltildi' || e === 'yok-say') kutuYaz({ tur: e, metin: '' }); else uygula({ eylem: e }); });
  };
  const metinYaz = (metin: string) => { if (kutu !== null) kutuYaz({ tur: kutu.tur, metin }); };
  const kaydet = () => {
    if (kutu === null) return;
    const metin = kutu.metin.trim();
    if (kutu.tur === 'duzeltildi') {
      const kod = duzeltmeKodu(metin);
      if ('hata' in kod) kutuYaz({ ...kutu, hata: kod.hata });
      else uygula({ eylem: 'duzeltildi', commit: kod.commit });
    } else if (metin === '') kutuYaz({ ...kutu, hata: kutu.tur === 'not' ? 'Not boş olamaz.' : 'Neden yok saydığınızı yazın.' });
    else if (kutu.tur === 'yok-say') uygula({ eylem: 'yok-say', neden: metin });
    else not.mutate({ surum: s.surum, not: metin }, { onSuccess: kutuyuKapat });
  };
  const kutuDugmeleri = (ad: string) => (
    <>
      <Dugme tur="ikincil" onClick={kutuyuKapat} disabled={mesgul}>Vazgeç</Dugme>
      <Dugme tur="birincil" onClick={kaydet} yukleniyor={mesgul} disabled={mesgul}>{ad}</Dugme>
    </>
  );
  const metin = sorunMetni(s);
  const yer = yerMetni(s);
  const aciklama = durumAciklamasi(s);
  const ilkIleti = s.ornekler.find((o) => o.ileti !== null)?.ileti ?? null;
  const adimliOrnek = s.ornekler.find((o) => o.adimlar !== null);
  const dugmeler = yonetir ? s.eylemler.filter((e) => EYLEM_DUGMESI[e] !== undefined) : [];
  if (paketAcik) return <PaketPenceresi id={s.id} geri={() => { paketAcikYaz(false); }} />;
  return (
    <Pencere acik kapat={kapat} baslik={s.baslik} tur="yan" genis alt={!yonetir ? undefined : (
      <div className="tc-sorun-dugmeler">
        {dugmeler.map((e) => <Dugme key={e} tur="ikincil" simge={EYLEM_DUGMESI[e]?.simge} disabled={mesgul} onClick={() => { bas(e); }}>{EYLEM_DUGMESI[e]?.ad}</Dugme>)}
        <Dugme tur="birincil" simge="download" onClick={() => { paketAcikYaz(true); }}>Geliştirme paketi</Dugme>
      </div>
    )}>
      <div className="tc-sorun-ayrinti">
        <p className="tc-sorun-durum">
          <Rozet ton={DURUM_BILGISI[s.durum].ton}>{DURUM_BILGISI[s.durum].ad}</Rozet>
          <span className="tc-sorun-ikon"><Simge ad={TUR_BILGISI[s.tur].simge} boyut="k" />{TUR_BILGISI[s.tur].ad}{yer !== null && <span className="mono">{yer}</span>}</span>
        </p>
        {aciklama !== null && <p>{aciklama}</p>}
        {s.surumSorusu && (
          <Bant ton="uyari" baslik="Yeni sürümde de görüldü. Düzeltme bu sürümde mi?" eylem={yonetir ? (
            <div className="tc-sorun-dugmeler">
              <Dugme tur="ikincil" disabled={mesgul} onClick={() => { uygula({ eylem: 'surum-hayir' }); }}>Hayır</Dugme>
              <Dugme tur="birincil" disabled={mesgul} onClick={() => { uygula({ eylem: 'surum-evet' }); }}>Evet</Dugme>
            </div>
          ) : undefined}>Evet derseniz “Geri geldi” olur. Hayır derseniz sonraki kurulum beklenir.</Bant>
        )}
        {kutu?.tur === 'duzeltildi' && (
          <FormKutusu key="duzeltildi" dugmeler={kutuDugmeleri('Kaydet')}>
            <Girdi etiket="Düzeltme numarası (varsa)" value={kutu.metin} hata={kutu.hata} onChange={(o) => { metinYaz(o.target.value); }}
              ipucu="Düzeltmeyi yapan verir. Boş bırakırsanız, hata yeni sürümde de görülünce düzeltmenin o sürümde olup olmadığı size sorulur." />
          </FormKutusu>
        )}
        {kutu?.tur === 'yok-say' && (
          <FormKutusu key="yok-say" dugmeler={kutuDugmeleri('Yok say')}>
            <CokSatir etiket="Neden yok sayılıyor?" required rows={2} maxLength={NOT_EN_COK} value={kutu.metin} hata={kutu.hata} onChange={(o) => { metinYaz(o.target.value); }}
              ipucu="Sayılmaya devam eder, açık listede ve sayaçta görünmez." />
          </FormKutusu>
        )}
        <dl className="tc-sorun-uc">
          <div><dt>Ne oldu</dt><dd>{metin.ne}{nedenTaninmadiMi(s) && ilkIleti !== null && <span className="tc-izleme-satir mono">{ilkIleti}</span>}</dd></div>
          <div><dt>Kimi etkiledi</dt><dd>{metin.etki}</dd></div>
          <div><dt>Ne yapmalı</dt><dd>{metin.yap}</dd></div>
        </dl>
        {kutu?.tur === 'not' ? (
          <FormKutusu key="not" dugmeler={kutuDugmeleri('Kaydet')}>
            <CokSatir etiket="Not" rows={3} maxLength={NOT_EN_COK} value={kutu.metin} hata={kutu.hata} onChange={(o) => { metinYaz(o.target.value); }} ipucu="Bulunan nedeni ya da yapılanı yazın." />
          </FormKutusu>
        ) : (
          <>
            {s.not !== null && <Bant ton="bilgi" rol="note" baslik={s.durum === 'yok' ? 'Neden yok sayıldı' : 'Not'}><span className="tc-sorun-not">{s.not}</span></Bant>}
            {yonetir && <Dugme tur="ikincil" simge="edit" disabled={mesgul} onClick={() => { yarimdaDur(() => { kutuYaz({ tur: 'not', metin: s.not ?? '' }); }); }}>{s.not === null ? 'Not ekle' : 'Notu düzenle'}</Dugme>}
          </>
        )}
        {s.neden === 'stok-defter' && <SonDenetim simdi={simdi} />}
        <BilgiListesi satirlar={[
          ['Kaç kez', [kezMetni(s.kez), kisiMetni(s)].filter((p) => p !== null).join(', ')],
          ['İlk görülme', <Gorulme key="ilk" an={gunluSaat(s.ilkAn, simdi)} surum={s.ilkSurum} />],
          ['Son görülme', <Gorulme key="son" an={gunluSaat(s.sonAn, simdi)} surum={s.sonSurum} />],
          [`Son ${String(s.gunler.length)} gün`, <SorunCubuklari key="gidisat" gunler={s.gunler} />],
        ]} />
        {adimliOrnek !== undefined && <OncekiAdimlar o={adimliOrnek} />}
        <AcilirBolum baslik="Teknik ayrıntı" sayi={s.ornekler.length}><Ornekler s={s} simdi={simdi} git={git} /></AcilirBolum>
      </div>
    </Pencere>
  );
}

export function SorunPenceresi({ id, kapat, git, simdi = Date.now() }: { id: number; kapat: () => void; git: (a: IzlemeAdresi) => void; simdi?: number }) {
  const q = useSorun(id);
  if (q.data !== undefined) return <Govde key={id} s={q.data} kapat={kapat} git={git} simdi={simdi} />;
  return (
    <Pencere acik kapat={kapat} baslik="Sorun" tur="yan" genis>
      {q.isError ? <DurumKutusu durum="hata" hata={q.error} yenile={() => { void q.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />}
    </Pencere>
  );
}
