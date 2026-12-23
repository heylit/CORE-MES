import { useDeferredValue, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { EMIR_DURUMU } from '#paylasilan/sozlesme/emir-durumu.ts';
import { EMIR_TURU_ADLARI } from '#paylasilan/sozlesme/emir-turleri.ts';
import type {
  BitisBaglaGovdesi, Proje, ProjeSiparisCikarGovdesi, ProjeSiparisEkleGovdesi, ProjeSiparisi, ProjeSiparisKalemi, ProjeSiparisKalemleriCevabi, SiparisSecenekleriCevabi,
} from '#paylasilan/sozlesme/projeler.ts';
import type { AdimliEmirOzeti, AdimliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, DurumKutusu, Girdi, Kart, OnayPenceresi, Rozet, Secim, Simge, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { ustKayitAdetMetni, ustKayitAgaci } from '#paylasilan/sozlesme/ust-kayit-listesi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { tarihMetni } from './gosterim.ts';

// Ondalık metin sondaki sıfırlar atılarak yazılır (10.000 -> 10, 2.500 -> 2,5).
const miktarMetni = (m: string): string => m.replace(/\.?0+$/, '').replace('.', ',');

// 3244 b: bitişin sipariş terminine bağı. Bağlıysa termin kayınca bitiş de kayar; elle değişen bitiş bağı koparır, "Siparişe bağla" geri bağlar.
export function BitisBagi({ proje, yazabilir }: { proje: Proje; yazabilir: boolean }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const bagla = useMutation({
    mutationFn: () => api.post<Proje>(`/projeler/${proje.id}/bitis-bagla`, { surum: proje.surum } satisfies BitisBaglaGovdesi),
    onSuccess: async (kayit) => {
      istemci.setQueryData(anahtarlar.ayrinti(proje.id), kayit);
      await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Bitiş bağlanamadı')); },
  });
  if (proje.siparisId === null) return null;
  if (proje.bitisBagli) return <Rozet ton="pasif" gorunum="cizgi">Sipariş terminine bağlı</Rozet>;
  return (
    <span className="tc-prj-bag">
      <Rozet ton="uyari" gorunum="cizgi">Elle</Rozet>
      {yazabilir && proje.durum === 'aktif' && (
        <Dugme simge="route" yukleniyor={bagla.isPending} onClick={() => { bagla.mutate(); }}>Siparişe bağla</Dugme>
      )}
    </span>
  );
}

// 4323 D4b: teslim takvimi satırına bağlı parti satırın termininden, öteki emir kalemin termininden ölçülür.
const takvimSatiri = (kalem: ProjeSiparisKalemi, e: AdimliEmirOzeti) =>
  (e.siparisTakvimId === null || e.siparisTakvimId === undefined ? null : kalem.takvim?.find((t) => t.id === e.siparisTakvimId) ?? null);
const takvimli = (k: ProjeSiparisKalemi) => (k.takvim !== undefined && k.takvim.length >= 2 ? k.takvim : null);

function KalemEmirleri({ kalem, emirler }: { kalem: ProjeSiparisKalemi; emirler: AdimliEmirOzeti[] }) {
  if (emirler.length === 0) return <span className="tc-prj-soluk">Emir yok</span>;
  return (
    <ul className="tc-prj-kalem-emirleri">
      {ustKayitAgaci(emirler).map(({ emir: e, derinlik }) => {
        const satir = takvimSatiri(kalem, e);
        return (
          <li key={e.id} className="tc-prj-emir-no" data-derinlik={derinlik > 0 ? String(Math.min(derinlik, 2)) : undefined}>
            {derinlik > 0 && <Simge ad="layers" boyut="k" />}
            <Link to={`/uretim-emirleri?ara=${encodeURIComponent(e.emirNo)}`}>{e.emirNo}</Link>
            {e.emirTuru !== undefined && <span className="tc-prj-soluk">{EMIR_TURU_ADLARI[e.emirTuru]}</span>}
            <span className="tc-prj-soluk">{`${ustKayitAdetMetni(e, 'ad') ?? `${String(e.adet)} ad`} · teslim ${tarihMetni(e.teslim)}${satir === null ? '' : ` · teslim satırı ${String(satir.sira)}`}`}</span>
            <Rozet ton={EMIR_DURUMU[e.durum].ton}>{EMIR_DURUMU[e.durum].etiket}</Rozet>
            {e.teslim !== null && e.teslim !== (satir?.termin ?? kalem.termin) && <Rozet ton="uyari" gorunum="cizgi">Teslim termin dışı</Rozet>}
          </li>
        );
      })}
    </ul>
  );
}

function SiparisEkle({ proje, bagli, kapat }: { proje: Proje; bagli: readonly number[]; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [ara, araYaz] = useState('');
  const [secili, seciliYaz] = useState('');
  const gecikmeli = useDeferredValue(ara.trim());
  const firma = `${proje.firmaId === null ? '' : `&firmaId=${String(proje.firmaId)}`}&bagsiz=1`;
  const siparisler = useQuery({
    queryKey: [...anahtarlar.siparisler(gecikmeli), proje.firmaId],
    queryFn: () => api.get<SiparisSecenekleriCevabi>(`/projeler/siparis-secenekleri?ara=${encodeURIComponent(gecikmeli)}${firma}`),
  });
  const secenekler = (siparisler.data?.siparisler ?? []).filter((s) => !bagli.includes(s.id)).map((s) => ({
    deger: String(s.id), baslik: `${s.no} · ${s.termin === null ? 'termin yok' : `termin ${tarihMetni(s.termin)}`}`,
  }));
  const ekle = useMutation({
    mutationFn: () => api.post<Proje>(`/projeler/${proje.id}/siparisler/ekle`, { siparisId: Number(secili), surum: proje.surum } satisfies ProjeSiparisEkleGovdesi),
    onSuccess: async (kayit) => {
      istemci.setQueryData(anahtarlar.ayrinti(proje.id), kayit);
      await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
      bildir('tamam', 'Sipariş projeye eklendi.');
      kapat();
    },
  });
  return (
    <div className="tc-prj-sip-ekle">
      <Girdi etiket="Sipariş ara" type="search" placeholder="Sipariş no" value={ara} onChange={(e) => { araYaz(e.target.value); }} />
      <Secim
        etiket="Sipariş" required value={secili} bosSecenek="Onaylı sipariş seçin" secenekler={secenekler}
        ipucu={`Yalnız ${proje.firmaAd ?? 'projenin firmasının'} onaylı siparişleri.`}
        hata={ekle.isError ? hataIletisi(ekle.error, 'Sipariş eklenemedi') : siparisler.isError ? hataIletisi(siparisler.error, 'Siparişler alınamadı') : undefined}
        onChange={(e) => { seciliYaz(e.target.value); }}
      />
      <span className="tc-prj-bag">
        <Dugme tur="birincil" simge="plus" disabled={secili === ''} yukleniyor={ekle.isPending} onClick={() => { ekle.mutate(); }}>Ekle</Dugme>
        <Dugme onClick={kapat} disabled={ekle.isPending}>Vazgeç</Dugme>
      </span>
    </div>
  );
}

function SiparisCikar({ proje, siparis }: { proje: Proje; siparis: ProjeSiparisi }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [acik, acikYaz] = useState(false);
  const cikar = useMutation({
    mutationFn: () => api.post<Proje>(`/projeler/${proje.id}/siparisler/${siparis.id}/cikar`, { surum: proje.surum } satisfies ProjeSiparisCikarGovdesi),
    onSuccess: async (kayit) => {
      istemci.setQueryData(anahtarlar.ayrinti(proje.id), kayit);
      await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
      bildir('tamam', `${siparis.no} projeden çıkarıldı.`);
      acikYaz(false);
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Sipariş çıkarılamadı')); acikYaz(false); },
  });
  // Emri olan sipariş çıkmaz; neden dokunmatikte de okunsun diye düğme yerine yazı.
  if (siparis.emirli) return <span className="tc-prj-soluk">Emri var, çıkarılamaz</span>;
  return (
    <>
      <Dugme simge="x" onClick={() => { acikYaz(true); }}>Çıkar</Dugme>
      <OnayPenceresi
        acik={acik} baslik="Sipariş projeden çıkarılsın mı?" onayMetni="Çıkar" tehlikeli yukleniyor={cikar.isPending}
        onayla={() => { cikar.mutate(); }} vazgec={() => { acikYaz(false); }}
      >
        <p>{`${siparis.no} bu projeden çıkar; sipariş silinmez, başka projeye eklenebilir.`}</p>
      </OnayPenceresi>
    </>
  );
}

// 3244 (madde 12), 4020 c: projenin siparişleri (ana önde) ve her siparişin kalemleri terminleri, üretim çeşidi partileri ve açılan
// emirleriyle. Emirler yalnız emir okuyabilene. Yazan aktif projeye sipariş ekler; ana ve emirli sipariş çıkmaz.
export function ProjeKalemleri({ proje, emirleriGorur, yazabilir }: { proje: Proje; emirleriGorur: boolean; yazabilir: boolean }) {
  const [ekleAcik, ekleAcikYaz] = useState(false);
  const sorgu = useQuery({
    queryKey: anahtarlar.kalemler(proje.id),
    queryFn: () => api.get<ProjeSiparisKalemleriCevabi>(`/projeler/${proje.id}/siparis-kalemleri`),
  });
  const emirSorgusu = useQuery({
    queryKey: anahtarlar.emirler(proje.id),
    queryFn: () => api.get<AdimliListeCevabi>(`/adimli-emirler?projeId=${proje.id}`),
    enabled: emirleriGorur,
  });
  const emirler = (emirSorgusu.data?.emirler ?? []).filter((e) => e.projeId === proje.id);
  const sutunlar: Sutun<ProjeSiparisKalemi>[] = [
    { anahtar: 'sira', baslik: 'Kalem', hizala: 'sag', mono: true, hucre: (k) => k.sira },
    {
      anahtar: 'malzeme', baslik: 'Malzeme',
      hucre: (k) => (k.malzemeKodu === null ? `#${k.malzemeNo}` : `${k.malzemeKodu} · ${k.malzemeAdi ?? ''}`),
    },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', mono: true, hucre: (k) => `${miktarMetni(k.miktar)} ${k.birim ?? ''}`.trim() },
    {
      anahtar: 'termin', baslik: 'Termin',
      hucre: (k) => (
        <span className="tc-prj-termin">
          <span className="tc-prj-bag">
            <span className="tc-prj-tarih">{k.termin === null ? 'Termin yok' : tarihMetni(k.termin)}</span>
            {takvimli(k) !== null ? <Rozet ton="bilgi" gorunum="cizgi">{`${String(takvimli(k)!.length)} teslim`}</Rozet>
              : k.termin === null ? null : k.terminElle ? <Rozet ton="uyari" gorunum="cizgi">Elle</Rozet> : <Rozet ton="pasif" gorunum="cizgi">Sipariş termini</Rozet>}
          </span>
          {takvimli(k) !== null && (
            <ul className="tc-prj-takvim" aria-label={`Kalem ${String(k.sira)} teslim takvimi`}>
              {takvimli(k)!.map((t) => <li key={t.id}>{`${String(t.sira)}. ${[miktarMetni(t.adet), k.birim].filter(Boolean).join(' ')} · ${tarihMetni(t.termin)}`}</li>)}
            </ul>
          )}
        </span>
      ),
    },
    {
      anahtar: 'partiler', baslik: 'Üretim çeşidi',
      hucre: (k) => (k.partiler.length === 0
        ? EMIR_TURU_ADLARI.seri
        : (
          <span className="tc-prj-parti-cipleri">
            {k.partiler.map((p) => <Rozet key={p.id} ton="bilgi" gorunum="cizgi">{`${miktarMetni(p.adet)} ${EMIR_TURU_ADLARI[p.emirTuru]}`}</Rozet>)}
          </span>
        )),
    },
    ...(emirleriGorur
      ? [{
        anahtar: 'emirler', baslik: 'Üretim emirleri', kartTamSatir: true,
        hucre: (k: ProjeSiparisKalemi) => <KalemEmirleri kalem={k} emirler={emirler.filter((e) => e.siparisSatiriId === k.id)} />,
      }]
      : []),
  ];
  const veri = sorgu.data;
  const siparisler = veri?.siparisler ?? [];
  const ekleyebilir = yazabilir && proje.durum === 'aktif';
  return (
    <Kart
      baslik="Siparişler"
      sag={ekleyebilir && !ekleAcik ? <Dugme simge="plus" onClick={() => { ekleAcikYaz(true); }}>Sipariş ekle</Dugme> : undefined}
    >
      {sorgu.isError
        ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Sipariş kalemleri alınamadı')} yenile={() => { void sorgu.refetch(); }} />
        : (
          <div className="tc-prj-sip">
            {ekleAcik && <SiparisEkle proje={proje} bagli={siparisler.map((s) => s.id)} kapat={() => { ekleAcikYaz(false); }} />}
            {veri && veri.enGecTermin !== null && (
              <p className="tc-prj-bag">
                <span>
                  {siparisler.length > 1 ? `En geç termin ${tarihMetni(veri.enGecTermin)}` : `Sipariş termini ${tarihMetni(veri.enGecTermin)}`}
                  {` · Proje bitişi ${tarihMetni(proje.bitis)}`}
                </span>
                <BitisBagi proje={proje} yazabilir={yazabilir} />
              </p>
            )}
            {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
            {veri && siparisler.length === 0 && <p className="tc-prj-soluk">Bu projeye bağlı sipariş yok.</p>}
            {siparisler.map((s) => (
              <section key={s.id} className="tc-prj-sip-grup" aria-label={`Sipariş ${s.no}`}>
                <header className="tc-prj-sip-bas">
                  <span className="tc-prj-bag">
                    <Link to={`/siparisler/${String(s.id)}`} className="tc-prj-sip-no">{s.no}</Link>
                    {s.ana && <Rozet ton="bilgi" gorunum="cizgi">Ana sipariş</Rozet>}
                    <span className="tc-prj-soluk">{s.termin === null ? 'termin yok' : <>termin <span className="tc-prj-tarih">{tarihMetni(s.termin)}</span></>}</span>
                  </span>
                  {ekleyebilir && !s.ana && <SiparisCikar proje={proje} siparis={s} />}
                </header>
                <Tablo
                  etiket={`${s.no} kalemleri`}
                  sutunlar={sutunlar}
                  satirlar={s.kalemler}
                  satirAnahtari={(k) => k.id}
                  bosMesaj="Siparişte kalem yok"
                />
              </section>
            ))}
            {emirSorgusu.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(emirSorgusu.error, 'Üretim emirleri alınamadı')} />}
          </div>
        )}
    </Kart>
  );
}
