import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Dugme, Girdi, Pencere, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import type { GirisCevabi, KartAcCevabi, RafGozleriCevabi, TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import { anahtarlar } from './anahtarlar.ts';
import { bilemede, teslimAlinir, teslimEdilir } from './envanter.ts';
import { useGenis } from './genis.ts';
import { adetMetni } from './gosterim.ts';
import { IkiGorunum, KompaktListe } from './KompaktListe.tsx';
import {
  BAGSIZ_RAF, LISTE_SUZGECLERI, SATIR_DURUMU_ADI, ilkSuzgec, SATIR_DURUMU_TONU, satirDurumu, satirEylemi, suz, takimTuruOnerisi, capOnerisi, TAKIM_TURLERI,
  type KutuphaneSatiri, type ListeSuzgeci, type TakimTuru,
} from './kutuphane.ts';
import './takimhane.css';

const SAYFA_BOYU = 50;
const BOS_KUME: ReadonlySet<number> = new Set();
export type PencereTuru = 'giris' | 'bagla' | 'kart-ac' | 'teslim-et' | 'teslim-al' | 'hazirla';

const gozMetni = (t: TakimSatiri | null) => {
  const ilk = t?.gozler[0];
  if (!ilk) return null;
  return t.gozler.length > 1 ? `${ilk.kod} +${String(t.gozler.length - 1)} göz` : ilk.kod;
};
const omurMetni = (t: TakimSatiri | null) => (t?.omurYuzde == null ? '—' : `%${String(t.omurYuzde)}`);

// Hazır katalogdan gelen, kartı açılmamış kalem: gerçek stok kaydı gibi görünmesin.
export function OrnekRozeti() {
  return <span title="Takım referans kütüphanesinden; stok kartı yok"><Rozet ton="pasif">Referans</Rozet></span>;
}

function DurumRozeti({ s }: { s: KutuphaneSatiri }) {
  const d = satirDurumu(s);
  return <Rozet ton={SATIR_DURUMU_TONU[d]}>{SATIR_DURUMU_ADI[d]}</Rozet>;
}

// Satır düğmesi yetkiye göre görünür; asıl denetim sunucudadır.
// Düğme satırın içindedir: tıklama satır seçimine (ayrıntı penceresi) geçmez. Tabloda düğmeler yalnız simgedir (adı ipucu ve
// ekran okuyucu adıdır) ve sütun sağa sabittir: tablo yana kaysa da, yanında ayrıntı açık olsa da satırın eylemi görünür kalır.
function SatirDugmesi({ s, ac, hazirlanacak, simgeli = false }: {
  s: KutuphaneSatiri; ac: (s: KutuphaneSatiri, e: PencereTuru) => void; hazirlanacak: ReadonlySet<number>; simgeli?: boolean;
}) {
  const yetki = useYetki();
  const e = satirEylemi(s);
  const tikla = (tur: PencereTuru) => (olay: MouseEvent) => { olay.stopPropagation(); ac(s, tur); };
  const teslim = yetki.var('takimhane.cikis-iade');
  const dugme = (simge: SimgeAdi, ad: string, tur: PencereTuru) => (simgeli
    ? <Dugme simge={simge} aria-label={ad} title={ad} onClick={tikla(tur)} />
    : <Dugme simge={simge} onClick={tikla(tur)}>{ad}</Dugme>);
  const giris = girisDugmesi(e, yetki, dugme);
  // 4090: teslim düğmeleri yalnız yapılabilen işte görünür (rafta adet / dışarıda adet).
  const et = teslim && teslimEdilir(s.takim);
  const al = teslim && teslimAlinir(s.takim);
  // 4090-5: takım, tezgâha gönderilmemiş açık bir emrin listesindeyse emrin toplama listesine gider.
  const hz = teslim && s.takim !== null && hazirlanacak.has(s.takim.kartKimlik);
  if (!et && !al && !hz && giris === null) return null;
  return (
    <span className="tc-tkm-satir-eylem">
      {hz && dugme('clipboard-check', 'Hazırla', 'hazirla')}
      {et && dugme('upload', 'Teslim et', 'teslim-et')}
      {al && dugme('download', 'Teslim al', 'teslim-al')}
      {giris}
    </span>
  );
}

function girisDugmesi(e: ReturnType<typeof satirEylemi>, yetki: ReturnType<typeof useYetki>, dugme: (simge: SimgeAdi, ad: string, tur: PencereTuru) => ReactNode) {
  if (e === 'kart-ac') return yetki.var('malzemeler.yaz') ? dugme('plus', 'Kart aç', 'kart-ac') : null;
  if (e === 'bagla') return yetki.var('malzemeler.yaz') ? dugme('tag', 'Kaleme bağla', 'bagla') : null;
  if (e === 'acilis') return yetki.var('stok.giris') ? dugme('plus', 'Açılış gir', 'giris') : null;
  if (e === 'sayim') return yetki.herhangi('stok.sayim', 'stok.giris') ? dugme('box', 'Sayım', 'giris') : null;
  return null;
}

const DAR_GIZLI = new Set(['goz', 'tezgah', 'kisi', 'bileme', 'omur', 'durum']);
const disarida = (t: TakimSatiri | null) => (t ? adetMetni(t.konumlar.tezgah === null && t.konumlar.kisi === null ? null : (t.konumlar.tezgah ?? 0) + (t.konumlar.kisi ?? 0)) : null);

// Takımhane listesi: CNC kütüphanesinin rafları; her adet bir Stok raf gözündedir. Raf başlıkları katlanır.
export function KutuphaneListesi({ satirlar, satirSec, ac, hazirlanacak = BOS_KUME }: {
  satirlar: readonly KutuphaneSatiri[];
  satirSec: (s: KutuphaneSatiri) => void;
  ac: (s: KutuphaneSatiri, e: PencereTuru) => void;
  hazirlanacak?: ReadonlySet<number>;
}) {
  const [suzgec, suzgecYaz] = useState<ListeSuzgeci>(() => ilkSuzgec(satirlar));
  const [raf, rafYaz] = useState('');
  const [ara, araYaz] = useAdresAramasi();
  const [sayfa, sayfaYaz] = useState(1);
  const raflar = useMemo(() => [...new Set(satirlar.map((s) => s.raf))], [satirlar]);
  const liste = useMemo(() => suz(satirlar, { suzgec, raf, ara }), [satirlar, suzgec, raf, ara]);
  const gorunen = liste.slice((sayfa - 1) * SAYFA_BOYU, sayfa * SAYFA_BOYU);
  const degisti = <T,>(yaz: (v: T) => void) => (v: T) => { yaz(v); sayfaYaz(1); };
  // 1024 altında (tablet) ortak Tablo sütun sabitlemez: ikincil sütunlar gizlenir ki satır eylemi kaydırmadan görünsün.
  // Gizlenenler (raf gözü, bileme, ömür) ayrıntıda durur; tezgâh ve kişi tek "Dışarıda" sütununda, durum kalemin altında.
  const genis = useGenis();
  const tumSutunlar: readonly Sutun<KutuphaneSatiri>[] = [
    {
      anahtar: 'kalem', baslik: 'Kalem', sabit: 'sol',
      hucre: (s) => (
        <span className="tc-tkm-ad">
          <span>{s.ad}{s.ornek && <> <OrnekRozeti /></>}</span>
          <span className="tc-tkm-soluk mono">{[s.kod, s.takim && s.takim.kod !== s.kod ? s.takim.kod : null].filter(Boolean).join(' · ')}</span>
        </span>
      ),
    },
    { anahtar: 'goz', baslik: 'Raf gözü', mono: true, kirilmaz: true, hucre: (s) => gozMetni(s.takim) },
    { anahtar: 'raf', baslik: 'Rafta', hizala: 'sag', mono: true, hucre: (s) => (s.takim ? adetMetni(s.takim.konumlar.raf) : null) },
    { anahtar: 'tezgah', baslik: 'Tezgâhta', hizala: 'sag', mono: true, hucre: (s) => (s.takim ? adetMetni(s.takim.konumlar.tezgah) : null) },
    { anahtar: 'kisi', baslik: 'Kişide', hizala: 'sag', mono: true, hucre: (s) => (s.takim ? adetMetni(s.takim.konumlar.kisi) : null) },
    { anahtar: 'bileme', baslik: 'Bileme', hizala: 'sag', mono: true, hucre: (s) => (s.takim ? adetMetni(bilemede(s.takim)) : null) },
    { anahtar: 'omur', baslik: 'Ömür', hizala: 'sag', mono: true, hucre: (s) => omurMetni(s.takim) },
    { anahtar: 'durum', baslik: 'Durum', kartTamSatir: true, hucre: (s) => <DurumRozeti s={s} /> },
    { anahtar: 'eylem', baslik: '', sabit: 'sag', csv: false, kartTamSatir: true, hucre: (s) => <SatirDugmesi s={s} ac={ac} hazirlanacak={hazirlanacak} simgeli /> },
  ];
  const sutunlar = genis ? tumSutunlar : tumSutunlar.flatMap((c): Sutun<KutuphaneSatiri>[] => {
    if (c.anahtar === 'kisi') return [{ anahtar: 'disarida', baslik: 'Dışarıda', hizala: 'sag', mono: true, hucre: (s) => disarida(s.takim) }];
    if (c.anahtar === 'kalem') return [{ ...c, hucre: (s) => <span className="tc-tkm-ad">{c.hucre(s)}<DurumRozeti s={s} /></span> }];
    return DAR_GIZLI.has(c.anahtar) ? [] : [c];
  });
  const rafSecimi = (
    <Secim
      etiket="Kütüphane rafı" value={raf} onChange={(e) => { degisti(rafYaz)(e.target.value); }} bosSecenek="Bütün raflar"
      secenekler={raflar.map((r) => ({ deger: r, baslik: r }))}
    />
  );
  const sayfalama = { sayfa, sayfaBoyu: SAYFA_BOYU, toplam: liste.length, degistir: sayfaYaz };
  return (
    <div className="tc-tkm-yigin">
      {rafSecimi}
      <IkiGorunum
        masa={(
          <Tablo
            etiket="Envanter" kip="kaydir" sutunlar={sutunlar} satirlar={gorunen} butunSatirlar={liste} satirAnahtari={(s) => s.anahtar}
            satirSec={satirSec} sayfalama={sayfalama}
            grup={{ yol: (s) => [s.raf], baslik: (y) => y[0] ?? '' }}
            bosMesaj={suzgec === 'kartli' ? 'Kartı olan takım yok. "Tümü" ile kütüphanenin bütün kalemleri görünür.' : 'Bu süzgeçte kalem yok.'}
            arac={{
              arama: { deger: ara, degistir: degisti(araYaz), etiket: 'Kalem ara', yerTutucu: 'Kod ya da ad' },
              suzgec: { etiket: 'Görünüm', secili: suzgec, sec: (v) => { degisti(suzgecYaz)(v as ListeSuzgeci); }, secenekler: LISTE_SUZGECLERI },
            }}
          />
        )}
        kompakt={(
          <>
            <div className="tc-tkm-dar-arac">
              <Girdi etiket="Kalem ara" placeholder="Kod ya da ad" value={ara} onChange={(e) => { degisti(araYaz)(e.target.value); }} />
              <div className="tc-tkm-cipler" role="group" aria-label="Görünüm">
                {LISTE_SUZGECLERI.map((o) => (
                  <button key={o.deger} type="button" aria-pressed={suzgec === o.deger} onClick={() => { degisti(suzgecYaz)(o.deger); }}>{o.baslik}</button>
                ))}
              </div>
            </div>
            {gorunen.length === 0 ? <p className="tc-tkm-bos">Bu süzgeçte kalem yok.</p> : (
              <KompaktListe
                etiket="Envanter" satirlar={gorunen} satirAnahtari={(s) => s.anahtar}
                baslik={(s) => (
                  <>
                    <button type="button" className="tc-tkm-kompakt-dugme" onClick={() => { satirSec(s); }}>{s.ad}</button>
                    {s.ornek && <> <OrnekRozeti /></>}
                  </>
                )}
                sag={(s) => (s.takim ? `${adetMetni(s.takim.konumlar.raf)} rafta` : '—')}
                alt={(s) => [s.kod ?? s.takim?.kod, gozMetni(s.takim) ?? 'göz yok', s.raf === BAGSIZ_RAF ? null : s.raf].filter(Boolean).join(' · ')}
                ek={(s) => <><DurumRozeti s={s} /><SatirDugmesi s={s} ac={ac} hazirlanacak={hazirlanacak} /></>}
              />
            )}
            {liste.length > SAYFA_BOYU && (
              <div className="tc-tkm-eylemler">
                <Dugme simge="chev-left" disabled={sayfa === 1} onClick={() => { sayfaYaz(sayfa - 1); }}>Önceki</Dugme>
                <Dugme simge="chev-right" disabled={sayfa * SAYFA_BOYU >= liste.length} onClick={() => { sayfaYaz(sayfa + 1); }}>Sonraki</Dugme>
              </div>
            )}
          </>
        )}
      />
    </div>
  );
}

// Göz seçici: Stok'ta tanımlı aktif raf gözleri; bu takımın dolu olduğu gözler önce. Göz Stok > Raflar'da açılır.
export function GozSecici({ kartKimlik, secili, sec }: { kartKimlik: number; secili: number | null; sec: (konum: number, dolu: boolean, kod: string) => void }) {
  const [ara, araYaz] = useState('');
  const gozler = useQuery({
    queryKey: anahtarlar.rafGozleri(kartKimlik, ara.trim()),
    queryFn: () => api.get<RafGozleriCevabi>(`/takimhane/raf-gozleri?kart=${String(kartKimlik)}${ara.trim() === '' ? '' : `&q=${encodeURIComponent(ara.trim())}`}`),
  });
  const liste = [...(gozler.data?.gozler ?? [])].sort((a, b) => Number(b.dolu) - Number(a.dolu) || a.kod.localeCompare(b.kod, 'tr'));
  return (
    <div className="tc-tkm-secim">
      <Girdi etiket="Raf gözü" type="search" placeholder="Göz kodu ara" value={ara} onChange={(e) => { araYaz(e.target.value); }} />
      {gozler.isError && <p role="alert" className="tc-tkm-soluk">{hataIletisi(gozler.error, 'Raf gözleri alınamadı.')}</p>}
      {gozler.data && liste.length === 0 && <p className="tc-tkm-soluk">Eşleşen raf gözü yok. Gözler Stok &gt; Raflar'da tanımlanır.</p>}
      <ul className="tc-tkm-gozler" aria-label="Raf gözleri">
        {liste.map((g) => (
          <li key={g.konumKimligi}>
            <button type="button" aria-pressed={secili === g.konumKimligi} onClick={() => { sec(g.konumKimligi, g.dolu, g.kod); }}>
              <span className="mono">{g.kod}</span>
              <Rozet ton={g.dolu ? 'bilgi' : 'pasif'}>{g.dolu ? 'dolu' : 'boş'}</Rozet>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Göze göre tek pencere: boş gözde açılış (Stok başlangıç belgesi), dolu gözde kör sayım (fark onaya düşer). Sistemdeki adet gösterilmez.
export function GirisPenceresi({ takim, kapat }: { takim: TakimSatiri | null; kapat: () => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [goz, gozYaz] = useState<{ konum: number; dolu: boolean; kod: string } | null>(null);
  const [adet, adetYaz] = useState('');
  const [istekKimligi] = useState(yeniIstekKimligi);
  const gonder = useMutation({
    mutationFn: () => api.post<GirisCevabi>('/takimhane/giris', {
      kartKimlik: takim?.kartKimlik, konumKimligi: goz?.konum, adet: Number(adet), istekKimligi,
    }, { istekKimligi }),
    onSuccess: (c) => {
      bildirim.bildir('tamam', c.tur === 'acilis'
        ? `Açılış yazıldı${c.belgeNo === null ? '' : ` (${c.belgeNo})`}.`
        : c.onayaGiden > 0 ? 'Sayım alındı; fark onaya düştü.' : 'Sayım kaydedildi.');
      void istemci.invalidateQueries({ queryKey: ['takimhane'] });
      kapat();
    },
    onError: (h) => { bildirim.bildir('hata', hataIletisi(h, 'Kaydedilemedi.')); },
  });
  const sayi = Number(adet);
  const sayim = goz?.dolu === true;
  const sebep = goz === null ? 'Raf gözü seçin.' : adet === '' || !Number.isInteger(sayi) || sayi < 0 ? 'Adet girin.' : !sayim && sayi === 0 ? 'Açılışta adet sıfırdan büyük olur.' : null;
  const baslik = goz === null ? 'Açılış / sayım' : sayim ? 'Sayım' : 'Açılış girişi';
  return (
    <Pencere acik={takim !== null} kapat={kapat} baslik={baslik} tur="orta">
      {takim && (
        <form className="tc-tkm-form" onSubmit={(e) => { e.preventDefault(); if (sebep === null) gonder.mutate(); }}>
          <p>{takim.ad} · <span className="mono tc-tkm-kod">{takim.kod}</span></p>
          <GozSecici kartKimlik={takim.kartKimlik} secili={goz?.konum ?? null} sec={(konum, dolu, kod) => { gozYaz({ konum, dolu, kod }); }} />
          <Girdi etiket={sayim ? 'Sayılan adet' : 'Adet'} type="number" inputMode="numeric" min={0} value={adet} onChange={(e) => { adetYaz(e.target.value); }} />
          {goz !== null && (
            <p className="tc-tkm-soluk">
              {sayim
                ? `${goz.kod} dolu: kör sayım. Sayım farkı onaya düşer; stok, fark onaylanınca değişir.`
                : `${goz.kod} boş: açılış olarak yazılır (Stok başlangıç belgesi, geri alınabilir).`}
            </p>
          )}
          <div className="tc-tkm-eylemler tc-tkm-eylem-sebepli">
            {sebep !== null && <p id="tkm-giris-sebep" className="tc-tkm-soluk">{sebep}</p>}
            <Dugme onClick={kapat}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="upload" type="submit" disabled={sebep !== null || gonder.isPending} aria-describedby={sebep === null ? undefined : 'tkm-giris-sebep'}>
              {sayim ? 'Sayımı gönder' : 'Açılış olarak yaz'}
            </Dugme>
          </div>
        </form>
      )}
    </Pencere>
  );
}

// Eski TKM kartı silinmez; bir kütüphane kalemine bağlanır ve o kalemin satırında görünür.
export function BaglaPenceresi({ takim, kalemler, kapat }: { takim: TakimSatiri | null; kalemler: readonly KutuphaneSatiri[]; kapat: () => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [ara, araYaz] = useState('');
  const [secili, seciliYaz] = useState<KutuphaneSatiri | null>(null);
  const [istekKimligi] = useState(yeniIstekKimligi);
  const bagla = useMutation({
    mutationFn: (kimlik: string) => api.post(`/takimhane/takimlar/${String(takim?.kartKimlik)}/kutuphane`, { kimlik }, { istekKimligi }),
    onSuccess: () => { bildirim.bildir('tamam', 'Kart kütüphane kalemine bağlandı.'); void istemci.invalidateQueries({ queryKey: ['takimhane'] }); kapat(); },
    onError: (h) => { bildirim.bildir('hata', hataIletisi(h, 'Bağlanamadı.')); },
  });
  const aranan = ara.trim().toLocaleLowerCase('tr');
  const sonuc = aranan === '' ? [] : kalemler.filter((k) => k.kimlik !== null && k.takim === null
    && `${k.kod ?? ''} ${k.ad}`.toLocaleLowerCase('tr').includes(aranan)).slice(0, 8);
  return (
    <Pencere acik={takim !== null} kapat={kapat} baslik="Kaleme bağla" tur="orta">
      {takim && (
        <div className="tc-tkm-form">
          <p>{takim.ad} · <span className="mono tc-tkm-kod">{takim.kod}</span>. Kart ve stoğu olduğu gibi kalır; yalnız kütüphane kalemine bağlanır.</p>
          {secili ? (
            <div className="tc-tkm-secili">
              <span className="tc-tkm-ad"><span>{secili.ad}</span><span className="tc-tkm-soluk mono">{secili.kod ?? secili.kimlik}</span></span>
              <Dugme simge="x" onClick={() => { seciliYaz(null); }}>Değiştir</Dugme>
            </div>
          ) : (
            <>
              <Girdi etiket="Kütüphane kalemi" type="search" placeholder="Kod ya da ad yazın" value={ara} onChange={(e) => { araYaz(e.target.value); }} />
              {sonuc.length > 0 && (
                <ul className="tc-tkm-sonuc" aria-label="Kütüphane kalemleri">
                  {sonuc.map((k) => (
                    <li key={k.anahtar}><button type="button" onClick={() => { seciliYaz(k); }}><span>{k.ad}</span><span className="tc-tkm-soluk">{k.raf}</span></button></li>
                  ))}
                </ul>
              )}
              {aranan !== '' && sonuc.length === 0 && <p className="tc-tkm-soluk">Kartı olmayan eşleşen kalem yok.</p>}
            </>
          )}
          <div className="tc-tkm-eylemler">
            <Dugme onClick={kapat}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="tag" disabled={secili?.kimlik == null || bagla.isPending} onClick={() => { if (secili?.kimlik) bagla.mutate(secili.kimlik); }}>Bağla</Dugme>
          </div>
        </div>
      )}
    </Pencere>
  );
}

// 3762 (fark 1 a): kartı olmayan kesici kaleme kart açılır. Kart Malzemeler'de açılmış gibidir (aynı kurallar, SF-TKM- kodu); onay akışı
// açıksa onaya gider ve açılış onaydan sonra girilir. Aynı türde ayırt eden kod yoksa Malzemeler kartı mükerrer sayar.
export function KartAcPenceresi({ satir, kapat }: { satir: KutuphaneSatiri | null; kapat: () => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [ad, adYaz] = useState(satir?.ad ?? '');
  const [tur, turYaz] = useState<TakimTuru | ''>(satir ? takimTuruOnerisi(satir) ?? '' : '');
  const [iso, isoYaz] = useState(satir?.kod ?? '');
  const [cap, capYaz] = useState(() => { const c = satir ? capOnerisi(satir.ad) : null; return c === null ? '' : String(c).replace('.', ','); });
  const capSayi = cap.trim() === '' ? null : Number(cap.replace(',', '.'));
  const [istekKimligi] = useState(yeniIstekKimligi);
  const ac = useMutation({
    mutationFn: () => api.post<KartAcCevabi>('/takimhane/kutuphane/kart-ac', {
      kimlik: satir?.kimlik, ad: ad.trim(), takimTuru: tur, isoKodu: iso.trim() === '' ? null : iso.trim(), capMm: capSayi,
    }, { istekKimligi }),
    onSuccess: (c) => {
      bildirim.bildir('tamam', c.onayDurumu === 'onayda' ? `Kart ${c.stokKodu} açıldı; onaylanınca açılış girilir.` : `Kart ${c.stokKodu} açıldı; açılış girilebilir.`);
      void istemci.invalidateQueries({ queryKey: ['takimhane'] });
      kapat();
    },
    onError: (h) => { bildirim.bildir('hata', hataIletisi(h, 'Kart açılamadı.')); },
  });
  const sebep = ad.trim() === '' ? 'Ad girin.' : tur === '' ? 'Takım türü seçin.'
    : capSayi !== null && !(capSayi > 0 && capSayi <= 2000) ? 'Çap sıfırdan büyük bir sayı olur.' : null;
  return (
    <Pencere acik={satir !== null} kapat={kapat} baslik="Kart aç" tur="orta">
      {satir && (
        <form className="tc-tkm-form" onSubmit={(e) => { e.preventDefault(); if (sebep === null) ac.mutate(); }}>
          <p className="tc-tkm-soluk">{satir.raf}</p>
          <Girdi etiket="Ad" value={ad} maxLength={120} onChange={(e) => { adYaz(e.target.value); }} />
          <Secim
            etiket="Takım türü" value={tur} onChange={(e) => { turYaz(e.target.value as TakimTuru | ''); }} bosSecenek="Seçin"
            secenekler={TAKIM_TURLERI.map((t) => ({ deger: t, baslik: t }))}
          />
          <Girdi etiket="Çap (mm)" inputMode="decimal" value={cap} onChange={(e) => { capYaz(e.target.value); }} />
          <Girdi etiket="ISO / üretici kodu" value={iso} maxLength={60} onChange={(e) => { isoYaz(e.target.value); }} />
          <p className="tc-tkm-soluk">Kart Malzemeler'de kesici takım olarak açılır (SF-TKM-), birimi adet. Aynı tür, çap ve kodda kart varsa Malzemeler aynı kart sayar. Onay akışı açıksa kart onaya gider; açılış onaydan sonra girilir.</p>
          <div className="tc-tkm-eylemler tc-tkm-eylem-sebepli">
            {sebep !== null && <p id="tkm-kart-sebep" className="tc-tkm-soluk">{sebep}</p>}
            <Dugme onClick={kapat}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="plus" type="submit" disabled={sebep !== null || ac.isPending} aria-describedby={sebep === null ? undefined : 'tkm-kart-sebep'}>Kartı aç</Dugme>
          </div>
        </form>
      )}
    </Pencere>
  );
}
