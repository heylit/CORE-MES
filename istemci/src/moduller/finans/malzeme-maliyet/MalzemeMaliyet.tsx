import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MalzemeMaliyetSatiri } from '#paylasilan/sozlesme/finans.ts';
import { Dugme, DurumKutusu, Girdi, Kart, OnayPenceresi, Pencere, Rozet, Tablo, useBildirim, type Sutun } from '../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { useAdresAramasi } from '../../../ortak/veri/adres-aramasi.ts';
import { tutarGirdisi } from '../saatlik-maliyet/SaatlikMaliyet.tsx';
import '../finans.css';
import '../saatlik-maliyet/saatlik-maliyet.css';
import './malzeme-maliyet.css';

const ANAHTAR = ['finans', 'malzeme-maliyetleri'] as const;
const TUR_ADLARI: Readonly<Record<string, string>> = {
  hammadde: 'Hammadde', yarimamul: 'Yarı mamul', mamul: 'Mamul', sarf: 'Sarf', demirbas: 'Demirbaş', hizmet: 'Hizmet', ticari_mal: 'Ticari mal',
};
// Karar 2464: para birimi ₺ ile gösterilir; TRY dışındaki eski kayıt kendi koduyla.
const tutar = (m: { birimMaliyet: string; paraBirimi: string }): string =>
  `${Number(m.birimMaliyet).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} ${m.paraBirimi === 'TRY' ? '₺' : m.paraBirimi}`;
const zaman = (z: string): string => new Date(z).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' });
// 4675, 4897: Finans'ta girilmemiş maliyetin yerine hesaplarda kullanılan fiyat, kaynağı ve son alışta teslim günüyle.
function KullanilanFiyat({ f }: { f: NonNullable<MalzemeMaliyetSatiri['kullanilanFiyat']> }) {
  const gun = f.alisGunu === null ? '' : `, ${f.alisGunu.split('-').reverse().join('.')}`;
  return <span className="tc-mm-kullanilan">{tutar({ birimMaliyet: f.birimFiyat, paraBirimi: 'TRY' })} <small>{f.kaynak === 'son-alis' ? `Son alış${gun}` : 'Satın Alma kg fiyatı'}</small></span>;
}
const adi = (s: MalzemeMaliyetSatiri): string => s.kod ?? s.ad ?? String(s.anahtar);
const sade = (m: string): string => m.toLocaleLowerCase('tr').trim();

// Liste 2000 karta kadar uzar (Arayüz 2): kod ya da adla arama, türe ve girilmemişe süzme. Saf, test edilir.
export function malzemeSuz(satirlar: readonly MalzemeMaliyetSatiri[], s: { arama: string; tur: string; girilmemis: boolean }): MalzemeMaliyetSatiri[] {
  const a = sade(s.arama);
  return satirlar.filter((x) => (!a || sade(`${x.kod ?? ''} ${x.ad ?? ''}`).includes(a)) && (!s.tur || x.tur === s.tur) && (!s.girilmemis || x.maliyet === null));
}

// 4106 (a): satın alınan malzemenin birim maliyeti yalnız burada yazılır. Okuma
// finans.maliyet-oku; yazma ve kaldırma finans.maliyet-yaz (sunucu denetler). Rotası olan kart listede yoktur: maliyeti rotadan
// hesaplanır. Girilmemiş maliyet "Girilmedi" yazar; sıfır gösterilmez.
export function MalzemeMaliyet() {
  const islemler = useOturum().data?.islemler ?? [];
  const okuyabilir = islemler.includes('finans.maliyet-oku');
  const yazabilir = islemler.includes('finans.maliyet-yaz');
  const liste = useQuery({
    queryKey: ANAHTAR,
    queryFn: () => api.get<{ satirlar: MalzemeMaliyetSatiri[]; kesildi: boolean }>('/finans/malzeme-maliyetleri'),
    enabled: okuyabilir,
  });
  const [duzenlenen, setDuzenlenen] = useState<MalzemeMaliyetSatiri | null>(null);
  const [kaldirilan, setKaldirilan] = useState<MalzemeMaliyetSatiri | null>(null);
  const [arama, aramaYaz] = useAdresAramasi();
  const [tur, turYaz] = useState('');
  const [girilmemis, girilmemisYaz] = useState(false);

  if (!okuyabilir) return <div className="tc-finans-durum"><DurumKutusu durum="hata" mesaj="Malzeme maliyetlerini görme yetkiniz yok." /></div>;
  const sutunlar: Sutun<MalzemeMaliyetSatiri>[] = [
    { anahtar: 'kod', baslik: 'Kod', hucre: (s) => s.kod ?? '—', kirilmaz: true, mono: true },
    { anahtar: 'ad', baslik: 'Malzeme', hucre: (s) => <span className="tc-sm-ad">{s.ad ?? '—'}{!s.aktif && <Rozet ton="pasif">Pasif</Rozet>}</span> },
    { anahtar: 'tur', baslik: 'Tür', hucre: (s) => (s.tur ? (TUR_ADLARI[s.tur] ?? s.tur) : '—') },
    { anahtar: 'birim', baslik: 'Birim', hucre: (s) => s.birim ?? '—' },
    { anahtar: 'tutar', baslik: '₺ / birim', hizala: 'sag', mono: true, hucre: (s) => (s.maliyet ? tutar(s.maliyet) : <Rozet ton="uyari">Girilmedi</Rozet>) },
    { anahtar: 'kullanilan', baslik: 'Kullanılan fiyat', hizala: 'sag', hucre: (s) => (s.maliyet ? 'Girilen maliyet' : s.kullanilanFiyat ? <KullanilanFiyat f={s.kullanilanFiyat} /> : 'Bilinmiyor') },
    { anahtar: 'guncelleme', baslik: 'Son değişiklik', hucre: (s) => (s.maliyet ? zaman(s.maliyet.guncelleme) : '—') },
    ...(yazabilir ? [{
      anahtar: 'eylem', baslik: 'İşlem', hizala: 'sag' as const,
      hucre: (s: MalzemeMaliyetSatiri) => (
        <span className="tc-sm-eylem tc-mm-eylem">
          <Dugme simge="edit" onClick={() => setDuzenlenen(s)} aria-label={`${adi(s)} maliyetini ${s.maliyet ? 'düzenle' : 'gir'}`}>{s.maliyet ? 'Düzenle' : 'Gir'}</Dugme>
          {s.maliyet && <Dugme simge="trash" tur="tehlike" onClick={() => setKaldirilan(s)} aria-label={`${adi(s)} maliyetini kaldır`}>Kaldır</Dugme>}
        </span>
      ),
    }] : []),
  ];
  const tumu = liste.data?.satirlar ?? [];
  const turler = Object.keys(TUR_ADLARI).filter((t) => tumu.some((x) => x.tur === t));
  const gorunen = malzemeSuz(tumu, { arama, tur, girilmemis });
  return (
    <div className="tc-gg">
      <Kart baslik="Malzeme maliyetleri">
        <div className="tc-gg-ic">
          <p className="tc-kf-not">
            Satın alınan malzemenin birim maliyeti. Rotası olan mamul ve yarı mamul burada yok; maliyeti rotaya giren malzemelerden hesaplanır.
            Buraya girilen maliyet her hesapta Satın Alma fiyatının yerine geçer; girilmemişse Satın Alma kg fiyatı, o da yoksa son alış
            kullanılır; hiçbiri yoksa maliyet bilinmiyor görünür. Sıfır "bedava" demektir.
          </p>
          {liste.isPending && <DurumKutusu durum="yukleniyor" />}
          {liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Malzeme maliyetleri alınamadı')} yenile={() => { void liste.refetch(); }} />}
          {liste.data?.kesildi && <p className="tc-kf-not">Liste ilk 2000 aktif kartı gösteriyor.</p>}
          {liste.data && (
            <>
              <div className="tc-mm-arac">
                <input
                  className="tc-alan-kutu tc-mm-arama" type="search" value={arama} placeholder="Kod ya da ad ara…" aria-label="Malzeme ara"
                  onChange={(o) => { aramaYaz(o.target.value); }}
                />
                <div className="tc-mm-cipler" role="group" aria-label="Tür">
                  <Dugme aria-pressed={!tur} onClick={() => { turYaz(''); }}>Tümü {tumu.length}</Dugme>
                  {turler.map((t) => (
                    <Dugme key={t} aria-pressed={tur === t} onClick={() => { turYaz(t); }}>{TUR_ADLARI[t]} {tumu.filter((x) => x.tur === t).length}</Dugme>
                  ))}
                  <Dugme aria-pressed={girilmemis} onClick={() => { girilmemisYaz((g) => !g); }}>
                    Girilmedi {tumu.filter((x) => x.maliyet === null).length}
                  </Dugme>
                </div>
              </div>
              <Tablo etiket="Malzeme maliyetleri" sutunlar={sutunlar} satirlar={gorunen} satirAnahtari={(s) => s.anahtar}
                bosMesaj={tumu.length === 0 ? 'Maliyeti girilecek malzeme yok.' : 'Aramaya uyan malzeme yok.'} />
            </>
          )}
        </div>
      </Kart>
      {duzenlenen && <TutarPenceresi key={duzenlenen.anahtar} satir={duzenlenen} kapat={() => setDuzenlenen(null)} />}
      <KaldirOnayi satir={kaldirilan} kapat={() => setKaldirilan(null)} />
    </div>
  );
}

// Uzun listede form satırın yerini kaybettirmesin diye pencerede açılır (Arayüz 2).
function TutarPenceresi({ satir, kapat }: { satir: MalzemeMaliyetSatiri; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [ham, setHam] = useState(satir.maliyet ? String(Number(satir.maliyet.birimMaliyet)).replace('.', ',') : '');
  const yaz = useMutation({
    mutationFn: (deger: number) => api.post('/finans/maliyetler/malzeme/yaz', {
      anahtar: satir.anahtar, birimMaliyet: deger, paraBirimi: satir.maliyet?.paraBirimi ?? 'TRY', surum: satir.maliyet?.surum ?? null,
    }),
    onSuccess: async () => { bildir('tamam', `${adi(satir)} birim maliyeti kaydedildi.`); kapat(); await istemci.invalidateQueries({ queryKey: ANAHTAR }); },
    onError: async (h) => { bildir('hata', hataIletisi(h, 'Maliyet kaydedilemedi.')); await istemci.invalidateQueries({ queryKey: ANAHTAR }); },
  });
  const [hata, setHata] = useState<string | undefined>(undefined);
  const gonder = (e: FormEvent) => {
    e.preventDefault();
    const g = tutarGirdisi(ham);
    if (!g.tamam) { setHata(g.ileti); bildir('hata', g.ileti); return; }
    setHata(undefined);
    yaz.mutate(g.deger);
  };
  const sifir = tutarGirdisi(ham);
  const sifirIpucu = sifir.tamam && sifir.deger === 0 ? '0 "bedava" demektir. Maliyet bilinmiyorsa boş bırakıp "Kaldır"ı kullanın.' : undefined;
  const formKimligi = useId();
  return (
    <Pencere acik kapat={kapat} baslik={`${adi(satir)}: birim maliyet`}
      alt={(
        <span className="tc-sm-eylem">
          <Dugme onClick={kapat} disabled={yaz.isPending}>Vazgeç</Dugme>
          <Dugme type="submit" form={formKimligi} tur="birincil" simge="check" yukleniyor={yaz.isPending}>Kaydet</Dugme>
        </span>
      )}>
      <form id={formKimligi} className="tc-kf-form" onSubmit={gonder} aria-label={`${adi(satir)} birim maliyeti`}>
        {satir.ad && <p className="tc-kf-not">{satir.ad}</p>}
        <Girdi
          etiket={`Birim maliyet (₺ / ${satir.birim ?? 'birim'})`} inputMode="decimal" required autoFocus value={ham} hata={hata} ipucu={sifirIpucu}
          onChange={(e) => { setHam(e.target.value); setHata(undefined); }}
        />
      </form>
    </Pencere>
  );
}

function KaldirOnayi({ satir, kapat }: { satir: MalzemeMaliyetSatiri | null; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  // Aynı onayın yinelenen gönderimi aynı kimliği taşır; sunucu ikinci kez uygulamaz (tekrar korumalı uç).
  const [kimlik, setKimlik] = useState(yeniIstekKimligi);
  const kaldir = useMutation({
    mutationFn: (s: MalzemeMaliyetSatiri) => api.post(`/finans/maliyetler/malzeme/${String(s.anahtar)}/kaldir`, { surum: s.maliyet?.surum }, { istekKimligi: kimlik }),
    onSuccess: async (_c, s) => { bildir('tamam', `${adi(s)} birim maliyeti kaldırıldı; artık girilmemiş sayılır.`); setKimlik(yeniIstekKimligi()); kapat(); await istemci.invalidateQueries({ queryKey: ANAHTAR }); },
    onError: async (h) => { bildir('hata', hataIletisi(h, 'Maliyet kaldırılamadı.')); setKimlik(yeniIstekKimligi()); kapat(); await istemci.invalidateQueries({ queryKey: ANAHTAR }); },
  });
  return (
    <OnayPenceresi acik={satir !== null} baslik="Maliyeti kaldır" onayMetni="Kaldır" tehlikeli yukleniyor={kaldir.isPending}
      onayla={() => { if (satir) kaldir.mutate(satir); }} vazgec={kapat}>
      {satir?.maliyet && (
        <p>{adi(satir)} için {tutar(satir.maliyet)} / {satir.birim ?? 'birim'} kaldırılacak. Maliyet bilinmiyor sayılır; hesaplarda eksik görünür.</p>
      )}
    </OnayPenceresi>
  );
}
