import { Fragment, useState } from 'react';
import { AramaliSecim, Dugme, Girdi, Rozet, Simge, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { IkiGorunum, KompaktListe } from './KompaktListe.tsx';
import type { EmirTakimListesi, EmirTakimSatiri, TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import { LISTE_DURUMU_ADI, LISTE_DURUMU_TONU } from './gosterim.ts';
import './takimhane.css';

const SUTUNLAR: readonly Sutun<EmirTakimSatiri>[] = [
  { anahtar: 'cep', baslik: 'Cep', mono: true, kirilmaz: true, hucre: (s) => s.cep },
  { anahtar: 'kod', baslik: 'Kod', mono: true, kirilmaz: true, hucre: (s) => s.kod },
  { anahtar: 'ad', baslik: 'Takım', hucre: (s) => s.ad },
  { anahtar: 'adet', baslik: 'Adet', mono: true, hizala: 'sag', hucre: (s) => s.adet },
  { anahtar: 'goz', baslik: 'Raftan al', mono: true, hucre: (s) => <GozParcalari s={s} /> },
  {
    anahtar: 'durum', baslik: 'Durum', kartTamSatir: true,
    hucre: (s) => <DurumHucresi s={s} />,
  },
];

// Eksik satır, takımın başka nerede olduğunu da yazar (4958): o adet emre sayılmaz ama nereden isteneceği bilinir.
function DurumHucresi({ s }: { s: EmirTakimSatiri }) {
  return (
    <>
      <Rozet ton={LISTE_DURUMU_TONU[s.durum]}>{s.durum === 'eksik' ? `${LISTE_DURUMU_ADI.eksik}: ${String(s.eksik)} adet` : LISTE_DURUMU_ADI[s.durum]}</Rozet>
      {s.baskaYerde.length > 0 && <span className="tc-tkm-baska-yer">{`Başka yerde: ${s.baskaYerde.map((b) => `${b.yer}: ${String(b.adet)}`).join(', ')}`}</span>}
    </>
  );
}

// 4090-5: toplama yeri, en dolu gözden; tezgâhta duran satır toplanmaz.
// Göz kodu bölünmez: her göz kırılmaz bir parça, parçalar arası satır kırılabilir.
function GozParcalari({ s }: { s: EmirTakimSatiri }) {
  if (s.gozler.length === 0) return <>—</>;
  return (
    <span className="tc-tkm-gozler">
      {s.gozler.map((g, i) => (
        <Fragment key={g.kod}>{i > 0 && ' '}<span className="tc-tkm-goz-parca">{`${g.kod} × ${String(g.adet)}${i < s.gozler.length - 1 ? ',' : ''}`}</span></Fragment>
      ))}
    </span>
  );
}

// Emrin takım listesi; eksik takım emir başlamadan görünür. Yalnız uyarır, başlatmayı engellemez.
// 4090-5 Hazırla: set tamamsa "Hazırlandı" işaretlenir, sonra "Tezgâha gönder" emrin tezgâhına tek tuşla çıkış açar.
export function EmirTakimlari({ liste, hazirla, gonder, mesgul = false }: {
  liste: EmirTakimListesi;
  hazirla?: () => void;
  gonder?: (surum: number) => void;
  mesgul?: boolean;
}) {
  const h = liste.hazirlik;
  // Eksik takımlar üstte; başlıktaki çip hangi cepte olduğunu da söyler.
  const eksikler = liste.satirlar.filter((s) => s.durum === 'eksik');
  const eksik = eksikler.length;
  const toplanacak = liste.satirlar.some((s) => s.gozler.length > 0), yolda = liste.satirlar.some((s) => s.durum === 'yolda');
  // Gönderilen set sonradan eksildiyse (çıkış iptal, takım değişimi) kalanı yeniden hazırlanır.
  const gonderildi = h !== null && h.teslimEdildi !== null;
  const sirali = [...eksikler, ...liste.satirlar.filter((s) => s.durum !== 'eksik')];
  return (
    <section className="tc-tkm-emir" aria-label={`${liste.emirNo} takım listesi`}>
      <header className="tc-tkm-emir-ust">
        <div className="tc-tkm-emir-ad">
          <span className="mono">{liste.emirNo}</span>
          <span className="tc-tkm-soluk">{liste.parca} · {liste.istasyon}</span>
        </div>
        {gonderildi && liste.hazir ? (toplanacak ? <Rozet ton="uyari">Yeniden gönderilecek takım var</Rozet> : <Rozet ton="tamam">Tezgâha gönderildi</Rozet>)
          : h && !gonderildi ? <Rozet ton="bilgi">Hazırlandı</Rozet>
          : liste.hazir
            ? <Rozet ton={yolda ? 'bilgi' : 'tamam'}>{toplanacak ? 'Takım hazır' : yolda ? 'Takımlar yolda' : 'Takımlar tezgâhta'}</Rozet>
            : <Rozet ton={eksik > 0 ? 'hata' : 'uyari'}>{eksik > 0 ? `${eksikler.map((e) => e.cep).join(', ')} eksik` : 'Takım hazırlanıyor'}</Rozet>}
      </header>
      {h && (
        <ul className="tc-tkm-hazirlik" aria-label="Hazırlık">
          <li><Simge ad="check" boyut="k" /><span className="tc-tkm-hazirlik-metin">Hazırlayan {h.hazirlayan ?? '—'} · <span className="mono">{tarihSaatMetni(h.hazirlandi)}</span></span></li>
          {h.teslimEdildi && <li><Simge ad="truck" boyut="k" /><span className="tc-tkm-hazirlik-metin">Gönderen {h.teslimEden ?? '—'} · <span className="mono">{tarihSaatMetni(h.teslimEdildi)}</span></span></li>}
          {gonderildi && yolda && <li className="tc-tkm-hazirlik-not">Tezgâh alınca stoğa geçer.</li>}
        </ul>
      )}
      <IkiGorunum
        masa={<Tablo etiket="Emrin takımları" sutunlar={SUTUNLAR} satirlar={sirali} satirAnahtari={(s) => `${s.cep}-${s.kod}`} />}
        kompakt={(
          <KompaktListe
            etiket="Emrin takımları" satirlar={sirali} satirAnahtari={(s) => `${s.cep}-${s.kod}`}
            baslik={(s) => s.ad} sag={(s) => `${String(s.adet)} adet`}
            alt={(s) => (s.gozler.length === 0 ? `${s.cep} · ${s.kod}` : <>{`${s.cep} · ${s.kod} · raftan `}<GozParcalari s={s} /></>)}
            ek={(s) => <DurumHucresi s={s} />}
          />
        )}
      />
      {!liste.hazir && eksik > 0 && <p className="tc-tkm-uyari"><Simge ad="alert" boyut="k" />Eksik takım, emir başlamadan önce takımhaneden istenmeli.</p>}
      {(h === null || gonderildi) && liste.hazir && toplanacak && hazirla && (
        <div className="tc-tkm-eylemler tc-tkm-hazirlik-eylem">
          <Dugme tur="birincil" simge="check" disabled={mesgul} onClick={hazirla}>Hazırlandı</Dugme>
        </div>
      )}
      {h !== null && h.teslimEdildi === null && toplanacak && gonder && (
        <div className="tc-tkm-eylemler tc-tkm-hazirlik-eylem">
          <Dugme tur="birincil" simge="truck" disabled={mesgul} onClick={() => { gonder(h.surum); }}>{`${liste.istasyon} tezgâhına gönder`}</Dugme>
        </div>
      )}
    </section>
  );
}

interface DuzenSatiri { anahtar: number; cep: string; kartKimlik: string; adet: string }
let sayac = 0;
const yeniSatir = (s?: Partial<DuzenSatiri>): DuzenSatiri => { sayac += 1; return { anahtar: sayac, cep: '', kartKimlik: '', adet: '1', ...s }; };

// Emrin takım listesi düzenleme (3677, 3762 içinde): cep, kalem, adet. Kalem seçici yalnız aktif kartlı kütüphane kalemlerini gösterir;
// kartı olmayan kalem önce açılışla stoğa girer.
export function EmirTakimDuzenleyici({ liste, takimlar, kaydet, vazgec, mesgul }: {
  liste: EmirTakimListesi;
  takimlar: readonly TakimSatiri[];
  kaydet: (satirlar: { cep: string; kartKimlik: number; adet: number }[]) => void;
  vazgec: () => void;
  mesgul: boolean;
}) {
  const kodla = new Map(takimlar.map((t) => [t.kod, t.kartKimlik]));
  const [satirlar, satirlarYaz] = useState<DuzenSatiri[]>(() => (liste.satirlar.length === 0 ? [yeniSatir({ cep: 'T1' })]
    : liste.satirlar.map((s) => yeniSatir({ cep: s.cep, kartKimlik: String(kodla.get(s.kod) ?? ''), adet: String(s.adet) }))));
  const secenekler = takimlar.filter((t) => t.kartDurumu === 'aktif').map((t) => ({ deger: String(t.kartKimlik), baslik: t.ad, alt: t.kod }));
  const degistir = (anahtar: number, d: Partial<DuzenSatiri>) => { satirlarYaz((l) => l.map((s) => (s.anahtar === anahtar ? { ...s, ...d } : s))); };
  const gecerli = satirlar.every((s) => s.cep.trim() !== '' && s.kartKimlik !== '' && Number.isInteger(Number(s.adet)) && Number(s.adet) >= 1);
  return (
    <div className="tc-tkm-duzen">
      {satirlar.map((s) => (
        <div key={s.anahtar} className="tc-tkm-duzen-satir">
          <Girdi etiket="Cep" value={s.cep} maxLength={12} onChange={(e) => { degistir(s.anahtar, { cep: e.target.value }); }} />
          <AramaliSecim etiket="Kütüphane kalemi" secenekler={secenekler} deger={s.kartKimlik} sec={(v) => { degistir(s.anahtar, { kartKimlik: v }); }} yerTutucu="Kalem seçin" />
          <Girdi etiket="Adet" type="number" inputMode="numeric" min={1} value={s.adet} onChange={(e) => { degistir(s.anahtar, { adet: e.target.value }); }} />
          <Dugme simge="x" aria-label={`${s.cep || 'Satırı'} sil`} onClick={() => { satirlarYaz((l) => l.filter((x) => x.anahtar !== s.anahtar)); }}>Sil</Dugme>
        </div>
      ))}
      <div className="tc-tkm-eylemler tc-tkm-sola">
        <Dugme simge="plus" onClick={() => { satirlarYaz((l) => [...l, yeniSatir({ cep: `T${String(l.length + 1)}` })]); }}>Satır ekle</Dugme>
      </div>
      <p className="tc-tkm-soluk">Kartı olmayan kalem burada görünmez; önce Takımhane listesinden açılış girilir.</p>
      <div className="tc-tkm-eylemler tc-tkm-eylem-sebepli">
        {!gecerli && <p id="tkm-duzen-sebep" className="tc-tkm-soluk">Her satırda cep, kalem ve en az 1 adet olmalı.</p>}
        <Dugme onClick={vazgec}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={!gecerli || mesgul} aria-describedby={gecerli ? undefined : 'tkm-duzen-sebep'}
          onClick={() => { kaydet(satirlar.map((s) => ({ cep: s.cep.trim(), kartKimlik: Number(s.kartKimlik), adet: Number(s.adet) }))); }}>Kaydet</Dugme>
      </div>
    </div>
  );
}
