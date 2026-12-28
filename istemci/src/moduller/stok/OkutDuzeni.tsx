import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { KonumlarCevabi, SonIslem, SonIslemlerimCevabi, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { AcilirBolum, AramaKutusu, DurumKutusu, Dugme, Girdi, Rozet, Simge, useOkutmaGecmisi, type RozetTonu } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { okutmaSesiAcik } from '../../ortak/arayuz/okutma-geribildirimi.ts';
import { api } from '../../ortak/veri/api.ts';
import { TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { hataMetni, useStokKomutu } from './ortak.tsx';
import type { OkutHedefi } from './okut-akisi.ts';
import { OkutSecici } from './OkutSecici.tsx';

// 3085: okutmadan sonrası her an üç soruya cevap verir: ne okuttum, şimdi ne yapabilirim, az önce ne yaptım ve sonucu ne.

export type AkisAdimi = 'ne' | 'nereye' | 'onay' | 'sonuc';
const ADIMLAR: readonly { adim: AkisAdimi; ad: string }[] = [
  { adim: 'ne', ad: 'Ne' }, { adim: 'nereye', ad: 'Nereye' }, { adim: 'onay', ad: 'Onay' }, { adim: 'sonuc', ad: 'Sonuç' },
];

export function AdimSeridi({ adim }: { adim: AkisAdimi }) {
  const sira = ADIMLAR.findIndex((a) => a.adim === adim);
  return (
    <ol className="tc-stok-akis-adimlar" aria-label="Adımlar">
      {ADIMLAR.map((a, i) => (
        <li key={a.adim} aria-current={i === sira ? 'step' : undefined} data-bitti={i < sira ? '' : undefined}>
          {i < sira ? <Simge ad="check" /> : <span className="tc-stok-akis-no" aria-hidden="true">{i + 1}</span>}
          {a.ad}
        </li>
      ))}
    </ol>
  );
}

// Sonuç kartı: Yapıldı (stok yerinde), Yolda (karşı taraf teslim alınca kapanır), Yapılmadı (neden ve ne yapılacağı).
export interface IslemSonucu {
  ton: 'yapildi' | 'yolda' | 'yapilmadi';
  baslik: string;
  satirlar: string[];
  // Yoldaki teslimler: Geri çek ve "Alındı"ya dönüş Son yaptıklarım kaydından okunur.
  teslimNolari: string[];
}
const SONUC_GORUNUMU: Record<IslemSonucu['ton'], { etiket: string; simge: 'check' | 'clock' | 'alert' }> = {
  yapildi: { etiket: 'Yapıldı', simge: 'check' }, yolda: { etiket: 'Yolda', simge: 'clock' }, yapilmadi: { etiket: 'Yapılmadı', simge: 'alert' },
};

export function titret(ton: IslemSonucu['ton'] | 'okundu' | 'hata'): void {
  if (!okutmaSesiAcik()) return;
  try { navigator.vibrate?.(ton === 'yapilmadi' || ton === 'hata' ? [80, 60, 80] : 40); } catch { /* titreşim yok */ }
}

// kartaDon (5417): okutulan kartın kalanıyla sürdürmek için; bekliyor: kart yeniden okunuyor.
export function SonucKarti({ sonuc, yeniOkut, kayitlar, kartaDon, bekliyor = false }: { sonuc: IslemSonucu; yeniOkut: () => void; kayitlar?: readonly SonIslem[]; kartaDon?: () => void; bekliyor?: boolean }) {
  const g = SONUC_GORUNUMU[sonuc.ton];
  const ilgili = (kayitlar ?? []).filter((k) => k.no !== null && sonuc.teslimNolari.includes(k.no));
  const alindi = ilgili.length > 0 && ilgili.every((k) => k.durum === 'alindi');
  const ton = alindi ? 'yapildi' : sonuc.ton;
  // Bırakma formu aşağıda kapanır; sonuç telefonda ekranın dışında kalıp "bir şey olmadı" sanılmasın.
  const kok = useRef<HTMLElement>(null);
  useEffect(() => { kok.current?.scrollIntoView?.({ block: 'nearest' }); }, []);
  return (
    <section ref={kok} className="tc-stok-sonuc-karti" {...(kartaDon ? { 'data-kartli': '' } : {})} data-ton={ton} role="status" aria-live="polite" aria-label="İşlem sonucu">
      <div className="tc-stok-sonuc-bas">
        <Simge ad={alindi ? 'check' : g.simge} boyut="b" />
        <div>
          <span className="tc-stok-sonuc-etiket">{alindi ? 'Alındı' : g.etiket}</span>
          <strong>{sonuc.baslik}</strong>
        </div>
      </div>
      {sonuc.satirlar.length > 0 && <ul className="tc-stok-sonuc-satirlar">{sonuc.satirlar.map((s) => <li key={s}>{s}</li>)}</ul>}
      {ton === 'yolda' && <p className="tc-stok-not">Karşı taraf teslim alınca burada ve Son yaptıklarım'da "Alındı" olur.</p>}
      <div className="tc-stok-eylem">
        {ilgili.filter((k) => k.durum === 'yolda').map((k) => <GeriCek key={k.id} k={k} />)}
        <Dugme tur="birincil" simge="scan" onClick={yeniOkut}>Yeni okut</Dugme>
        {kartaDon && <Dugme simge="back" yukleniyor={bekliyor} onClick={kartaDon}>Karta dön</Dugme>}
      </div>
    </section>
  );
}

export const sonIslemlerimAnahtari = [...TESLIM_KUTUSU, 'son-islemlerim'] as const;
// V3: yolda olan varken kısa aralıkla, yokken seyrek yenilenir; anlık bildirim değildir.
export function useSonIslemlerim() {
  return useQuery({
    queryKey: sonIslemlerimAnahtari,
    queryFn: () => api.get<SonIslemlerimCevabi>('/stok/teslim-kutusu/son-islemlerim'),
    refetchInterval: (s) => (s.state.data?.islemler.some((k) => k.durum === 'yolda') ? 15_000 : 60_000),
    refetchOnWindowFocus: true,
  });
}

const DURUM: Record<SonIslem['durum'], { etiket: string; ton: RozetTonu }> = {
  yapildi: { etiket: 'Yapıldı', ton: 'tamam' }, yolda: { etiket: 'Yolda', ton: 'uyari' }, alindi: { etiket: 'Alındı', ton: 'tamam' },
  red: { etiket: 'Reddedildi', ton: 'hata' }, iptal: { etiket: 'Geri çekildi', ton: 'pasif' },
};

function GeriCek({ k }: { k: SonIslem }) {
  const istemci = useQueryClient();
  const iptal = useStokKomutu((g: { surum: number }) => api.post(`/stok/teslimler/${k.id}/iptal-et`, g), `${k.no ?? 'Teslim'} geri çekildi.`,
    () => { void istemci.invalidateQueries({ queryKey: sonIslemlerimAnahtari }); });
  if (k.tur !== 'teslim' || k.durum !== 'yolda' || k.surum === null) return null;
  const surum = k.surum;
  return (
    <>
      <Dugme tur="ikincil" simge="back" yukleniyor={iptal.komut.isPending} onClick={() => iptal.komut.mutate({ surum })}>Geri çek</Dugme>
      {iptal.onayPenceresi}
    </>
  );
}

// katli (4562): Okut'un terminal düzeninde liste kapalı başlıktır; sayı başlıkta durur, kayıtlar dokununca açılır.
export function SonYaptiklarim({ sorgu, katli = false }: { sorgu: ReturnType<typeof useSonIslemlerim>; katli?: boolean }) {
  if (katli) {
    return (
      <section className="tc-stok-son-islemler" aria-label="Son yaptıklarım">
        <AcilirBolum baslik="Son yaptıklarım" simge="clock" {...(sorgu.data ? { sayi: sorgu.data.islemler.length } : {})}>
          <SonListe sorgu={sorgu} />
        </AcilirBolum>
      </section>
    );
  }
  return (
    <section className="tc-stok-son-islemler" aria-label="Son yaptıklarım">
      <div className="tc-stok-bolum-bas">
        <h3 className="tc-stok-teslim-baslik"><Simge ad="clock" /> Son yaptıklarım</h3>
        <span className="tc-stok-not">bugün</span>
      </div>
      <SonListe sorgu={sorgu} />
    </section>
  );
}

// Günün bütün kayıtları gelir (4843); gün sonunda uzayan liste süzgeç, arama ve "daha" ile okunur, hiçbir kayıt sessizce kesilmez.
type SonSuzgeci = 'hepsi' | 'yolda' | 'red';
const SON_ILK = 8;
function SonListe({ sorgu }: { sorgu: ReturnType<typeof useSonIslemlerim> }) {
  const [suzgec, setSuzgec] = useState<SonSuzgeci>('hepsi');
  const [ara, setAra] = useState('');
  const [kac, setKac] = useState(SON_ILK);
  const hepsi = sorgu.data?.islemler ?? [];
  const uyar = (k: SonIslem) => [k.malzemeAd, k.partiEtiketi, k.no, k.aliciAd, k.nereye.ad, k.nereye.kod].filter(Boolean).join(' ').toLocaleLowerCase('tr').includes(ara.trim().toLocaleLowerCase('tr'));
  const liste = hepsi.filter((k) => (suzgec === 'hepsi' || k.durum === suzgec) && uyar(k));
  const cip = (anahtar: SonSuzgeci, ad: string) => (
    <button type="button" className="tc-stok-cip" aria-pressed={suzgec === anahtar} onClick={() => { setSuzgec(anahtar); setKac(SON_ILK); }}>
      {ad} <b>{anahtar === 'hepsi' ? hepsi.length : hepsi.filter((k) => k.durum === anahtar).length}</b>
    </button>
  );
  return (
    <>
      {hepsi.length > 1 && (
        <>
          <div className="tc-stok-cipler" role="group" aria-label="Geçmiş süzgeci">{cip('hepsi', 'Bugün')}{cip('yolda', 'Alınmadı')}{cip('red', 'Reddedildi')}</div>
          {hepsi.length > SON_ILK && <AramaKutusu className="tc-mi-ara" etiket="Yaptıklarımda ara" yerTutucu="Malzeme, lot ya da yer" deger={ara} degistir={(a) => { setAra(a); setKac(SON_ILK); }} />}
        </>
      )}
      {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
        : sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(sorgu.error)} yenile={() => { void sorgu.refetch(); }} />
        : sorgu.data.islemler.length === 0 ? <p className="tc-stok-not">Bugün bu panelden yaptığın teslim ya da taşıma yok.</p>
        : liste.length === 0 ? <p className="tc-stok-not">Bu süzgeçte kayıt yok.</p>
        : (
          <ul className="tc-stok-son-liste">
            {liste.slice(0, kac).map((k) => {
              const d = DURUM[k.durum];
              const nereye = k.aliciAd ? `${k.aliciAd} · ${k.nereye.ad ?? k.nereye.kod}` : k.nereye.ad ?? k.nereye.kod;
              return (
                <li key={`${k.tur}-${k.id}`} className="tc-stok-son-satir">
                  <span className="tc-stok-son-saat">{zamanMetni(k.zaman).slice(-5)}</span>
                  <span className="tc-stok-son-ne">
                    <strong>{k.malzemeAd ?? 'Malzeme'}{k.partiEtiketi ? ` · ${k.partiEtiketi}` : ''} · {miktarMetni(k.miktar)}</strong>
                    <span className="tc-stok-not">
                      {k.tur === 'teslim' ? (k.aliciAd ? 'Elden teslim' : 'Teslim') : 'Taşıma'}: {nereye}{k.no ? ` · ${k.no}` : ''}
                      {k.redNedeni ? ` · ${k.redNedeni}` : ''}
                    </span>
                  </span>
                  <span className="tc-stok-son-durum">
                    <Rozet ton={d.ton}>{d.etiket}</Rozet>
                    <GeriCek k={k} />
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      {liste.length > kac && <Dugme tur="ikincil" simge="down" onClick={() => setKac(kac + 20)}>{liste.length - kac} kayıt daha</Dugme>}
    </>
  );
}

// Konum satırı (B7, Kurgu 4): kutucukların hemen üstünde tek satır "Konum: X · Değiştir". Depocuda seçilmemiş konum "Depo"dur
// (Arayüz K3); istasyonda çalışan seçmemişse seçim kutusu açık durur ve kutucuklar önce konumu ister.
export function KonumSatiri({ kutu, istasyonId, sec, depocu }: { kutu: TeslimKutusuCevabi; istasyonId: number | null; sec: (id: number | null) => void; depocu: boolean }) {
  const [acik, setAcik] = useState(false);
  const i = istasyonId === null ? undefined : kutu.istasyonlar.find((x) => x.id === istasyonId);
  if (kutu.istasyonlar.length === 0) return null;
  const ad = i?.ad ?? (depocu || kutu.istasyonlar.length > 1 ? null : kutu.istasyonlar[0]!.ad);
  const metin = ad ?? (depocu ? 'Depo' : null);
  if (kutu.istasyonlar.length === 1 && !depocu) return <p className="tc-stok-konum-satiri"><Simge ad="pin" /> Konum: <strong>{metin}</strong></p>;
  if (metin !== null && !acik) {
    return (
      <p className="tc-stok-konum-satiri">
        <Simge ad="pin" /> <span>Konum: <strong>{metin}</strong></span>
        <Dugme tur="ikincil" simge="edit" aria-label="Değiştir" onClick={() => setAcik(true)} />
      </p>
    );
  }
  // 4653: birden çok istasyona atanmış kişide önce kendi istasyonları, sonra kapsamındaki ötekiler.
  const kendi = new Set(kutu.atananIstasyonIdler ?? []);
  const istasyonlar = [...kutu.istasyonlar.filter((x) => kendi.has(x.id)), ...kutu.istasyonlar.filter((x) => !kendi.has(x.id))];
  const secenekler = [...(depocu ? [{ deger: '0', baslik: 'Depo', grup: 'Depo' }] : []), ...istasyonlar.map((x) => ({
    deger: String(x.id), baslik: x.ad, alt: x.kod, grup: kendi.size === 0 ? 'İstasyon' : kendi.has(x.id) ? 'İstasyonlarım' : 'Öteki istasyonlar',
  }))];
  return (
    <div className="tc-stok-konum-satiri">
      <OkutSecici etiket="Konum" bos="Konumu seçin" secenekler={secenekler} deger={String(istasyonId ?? (depocu && metin !== null ? 0 : ''))}
        sec={(v) => { const n = Number(v); sec(n > 0 ? n : null); setAcik(false); }} />
    </div>
  );
}

// Listeden seç (kullanıcı 06:31Z): okutmadan bırakılacak yer; seçilen yer okutulmuş gibi bırakmayı açar. 4593: raf gözleri de
// aranır (Konumlar'ın okuma ucu); `tur` listeyi tek hedef türüne daraltır (Rafa koy, İstasyona ver).
export type HedefTuru = 'hepsi' | 'raf' | 'istasyon';
export function HedefListesi({ kutu, sec, kapat, tur = 'hepsi' }: { kutu: TeslimKutusuCevabi; sec: (h: OkutHedefi) => void; kapat: () => void; tur?: HedefTuru }) {
  const grup = (baslik: string, ogeler: ReactNode[]) => (ogeler.length === 0 ? null : (
    <div className="tc-stok-hedef-grup"><h4 className="tc-stok-tsec-grup">{baslik}</h4><div className="tc-stok-hedef-dugmeler">{ogeler}</div></div>
  ));
  const satir = (anahtar: string, simge: SimgeAdi, ad: string, alt: string | null, h: OkutHedefi) => (
    <button key={anahtar} type="button" className="tc-stok-tsec-satir" onClick={() => sec(h)}>
      <Simge ad={simge} /><span><strong>{ad}</strong>{alt && <small>{alt}</small>}</span>
    </button>
  );
  return (
    <section className="tc-stok-hedef-listesi" aria-label="Bırakılacak yeri seç">
      <div className="tc-stok-bolum-bas">
        <h3 className="tc-stok-teslim-baslik">{tur === 'raf' ? 'Hangi rafa?' : tur === 'istasyon' ? 'Hangi istasyona?' : 'Nereye bırakılacak?'}</h3>
        <Dugme simge="x" aria-label="Listeyi kapat" onClick={kapat} />
      </div>
      {tur !== 'istasyon' && <RafAra sec={sec} />}
      {tur !== 'istasyon' && grup('Depo', kutu.depoKonumlari.map((k) => satir(`k${k.id}`, 'box', k.ad ?? k.kod, k.ad ? k.kod : null, { konumId: k.id, kod: k.kod, ad: k.ad, tur: 'raf_gozu', istasyonId: null })))}
      {tur === 'hepsi' && grup('Ara alan', kutu.araAlanlar.map((k) => satir(`a${k.id}`, 'pin', k.ad ?? k.kod, k.ad ? k.kod : null, { konumId: k.id, kod: k.kod, ad: k.ad, tur: 'ara_alan', istasyonId: null })))}
      {tur !== 'raf' && grup('İstasyon', kutu.hedefIstasyonlar.map((x) => satir(`i${x.id}`, 'cpu', x.ad, x.kod, { konumId: 0, kod: x.kod, ad: x.ad, tur: 'istasyon', istasyonId: x.id })))}
    </section>
  );
}

// Raf gözü: yazdıkça aranır (kod ya da ad); seçilen göz okutulmuş gibi bırakılır.
function RafAra({ sec }: { sec: (h: OkutHedefi) => void }) {
  const [ara, setAra] = useState('');
  const m = ara.trim();
  const l = useQuery({
    queryKey: ['stok', 'okut-raf-ara', m],
    queryFn: () => api.get<KonumlarCevabi>(`/stok/konumlar?tur=raf_gozu&sayfaBoyu=20&metin=${encodeURIComponent(m)}`),
    enabled: m.length > 0,
  });
  return (
    <div className="tc-stok-hedef-grup">
      <h4 className="tc-stok-tsec-grup">Raf gözü</h4>
      <Girdi etiket="Raf gözü ara" type="search" value={ara} onChange={(o) => setAra(o.target.value)} placeholder="Göz kodu yaz ya da gözün etiketini okut" />
      {m.length > 0 && (l.isPending ? <DurumKutusu durum="yukleniyor" />
        : l.isError ? <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{hataMetni(l.error)}</p>
        : l.data.satirlar.length === 0 ? <p className="tc-stok-not">Eşleşen göz yok.</p>
        : (
          <div className="tc-stok-hedef-dugmeler">
            {l.data.satirlar.map((k) => (
              <button key={k.id} type="button" className="tc-stok-tsec-satir" onClick={() => sec({ konumId: k.id, kod: k.kod, ad: k.ad, tur: 'raf_gozu', istasyonId: null })}>
                <Simge ad="box" /><span><strong>{k.kod}</strong>{k.ad && <small>{k.ad}</small>}</span>
              </button>
            ))}
          </div>
        ))}
    </div>
  );
}

// 4562: okutma sesi terminal üst satırında tek simge; ses ayarı cihazda tutulur (ortak okuyucu şeridiyle aynı ayar).
export function SesDugmesi() {
  const g = useOkutmaGecmisi();
  return <Dugme className="tc-stok-ses" simge="bell" aria-pressed={g.sesAcik} aria-label={g.sesAcik ? 'Ses açık' : 'Ses kapalı'} title={g.sesAcik ? 'Ses açık' : 'Ses kapalı'} onClick={g.sesDegistir} />;
}
