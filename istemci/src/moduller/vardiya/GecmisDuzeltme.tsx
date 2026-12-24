import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { eskiSurumMu } from '#paylasilan/hata.ts';
import type { DuzeltmeListesi, DuzeltmeOzeti, DuzeltmeSatiri, OfisMesaisiCevabi, TakvimCevabi, VardiyaPersoneliCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { CokSatir, Dugme, DurumKutusu, OnayPenceresi, Pencere, Rozet, SabitEylem, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { tarihEkle, tarihMetni } from './gosterim.ts';
import type { Komut, Yazici } from './komut.ts';
import { aralikHatasi, aralikMetni, ayMetni, duzeltmeSatirlari, satirMetni, taslagaUygula } from './taslak.ts';
import { taslakOku, taslakYaz, useGecmisTaslagi, type GecmisTaslagi } from './taslak-deposu.ts';
import { TarihGirdisi } from './ZamanAlani.tsx';

const YOL = '/vardiya-duzeltmeleri';
// Pencerede ve listede satırların başı yazılır; gerisi sayıyla söylenir.
const GORUNEN_SATIR = 8;
const anYaz = (an: string): string => { const z = tesisSaati(Date.parse(an)); return `${tarihMetni(z.slice(0, 10))} ${z.slice(11)}`; };

function SatirListesi({ metinler }: { metinler: readonly string[] }) {
  return (
    <ul className="tc-vr-degisenler">
      {metinler.slice(0, GORUNEN_SATIR).map((m) => <li key={m}>{m}</li>)}
      {metinler.length > GORUNEN_SATIR && <li className="tc-vr-ipucu">ve {(metinler.length - GORUNEN_SATIR).toLocaleString('tr-TR')} kayıt daha</li>}
    </ul>
  );
}

function Uyarilar({ ozet, bundanSonra }: { ozet: DuzeltmeOzeti; bundanSonra: boolean }) {
  const sayi = (n: number) => n.toLocaleString('tr-TR');
  return (
    <ul className="tc-vr-degisenler">
      {ozet.kesinlesmisAylar.length > 0 && <li>Bordrosu kesinleşmiş ay: {ozet.kesinlesmisAylar.map(ayMetni).join(', ')}. Bordro değişmez.</li>}
      {ozet.fazlaMesaiSayisi > 0 && <li>{sayi(ozet.fazlaMesaiSayisi)} fazla mesai kaydı yeni saatle örtüşecek; kayıtları ayrıca düzelt.</li>}
      {ozet.oncekiDuzeltmeSayisi > 0 && <li>Bu günlerde aynı kaydı değiştiren {sayi(ozet.oncekiDuzeltmeSayisi)} düzeltme var; bu düzeltme onların üstüne geçer.</li>}
      {bundanSonra && <li>Bugünkü düzen de değişir. Sonradan geri alırsan yalnız geçmiş günler döner.</li>}
      <li>OEE ve raporlar bu günler için yeniden hesaplanır; kaydedilmiş günlük hedefler değişmez.</li>
    </ul>
  );
}

function YapilanDuzeltmeler({ vardiyalar }: { vardiyalar: TakvimCevabi['vardiyalar'] }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const liste = useQuery({ queryKey: anahtarlar.duzeltmeler, queryFn: () => api.get<DuzeltmeListesi>(YOL) });
  const [secili, seciliYaz] = useState<DuzeltmeListesi['duzeltmeler'][number] | null>(null);
  const [gerekce, gerekceYaz] = useState('');
  const kapat = () => { seciliYaz(null); gerekceYaz(''); };
  const geriAl = useMutation({
    mutationFn: (id: number) => api.post<DuzeltmeListesi>(`${YOL}/${String(id)}/geri-al`, { gerekce: gerekce.trim() }),
    onSuccess: async () => { kapat(); bildir('tamam', 'Düzeltme geri alındı.'); await istemci.invalidateQueries({ queryKey: ['vardiya'] }); },
    onError: (e) => bildir('hata', hataIletisi(e, 'Geri alınamadı.')),
  });
  return (
    <section className="tc-vr-panel" aria-label="Yapılan düzeltmeler">
      <h3>Yapılan düzeltmeler</h3>
      {liste.isPending ? <DurumKutusu durum="yukleniyor" /> : liste.isError ? <DurumKutusu durum="hata" yenile={() => { void liste.refetch(); }} />
        : liste.data.duzeltmeler.length === 0 ? <p className="tc-vr-ipucu">Geçmişe dönük düzeltme yapılmadı.</p> : (
          <ul className="tc-vr-duzeltmeler">
            {liste.data.duzeltmeler.map((d) => (
              <li key={d.id} className="tc-vr-kart" data-iptal={d.iptal ? '' : undefined} aria-label={`${aralikMetni(d.ilkGun, d.sonGun)} düzeltmesi`}>
                <div className="tc-vr-baslik-satiri">
                  <strong>{aralikMetni(d.ilkGun, d.sonGun)}{d.bundanSonra ? ' ve sonrası' : ''}</strong>
                  {d.iptal && <Rozet>Geri alındı</Rozet>}
                  {d.geriAlinabilir && <Dugme simge="rotate" onClick={() => seciliYaz(d)}>Geri al</Dugme>}
                </div>
                <SatirListesi metinler={d.satirlar.map((s) => satirMetni(s.satir, s.hedefAd, vardiyalar))} />
                <p className="tc-vr-ipucu">{d.gerekce} · {d.yazan ?? 'Silinmiş kişi'}, {anYaz(d.yazildi)}</p>
                {d.iptal && <p className="tc-vr-ipucu">Geri alma: {d.iptal.gerekce} · {d.iptal.yazan ?? 'Silinmiş kişi'}, {anYaz(d.iptal.yazildi)}</p>}
              </li>
            ))}
          </ul>
        )}
      <Pencere acik={secili !== null} kapat={kapat} baslik="Düzeltmeyi geri al" alt={(
        <>
          <Dugme onClick={kapat} disabled={geriAl.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" yukleniyor={geriAl.isPending} disabled={gerekce.trim() === ''} onClick={() => { if (secili) geriAl.mutate(secili.id); }}>Geri al</Dugme>
        </>
      )}>
        {secili && (
          <div className="tc-vr-form">
            <p>{aralikMetni(secili.ilkGun, secili.sonGun)} günleri bu düzeltmeden önceki düzene döner.{secili.bundanSonra ? ' Bugünkü düzen değişmez.' : ''}</p>
            <CokSatir etiket="Gerekçe" required maxLength={300} value={gerekce} onChange={(e) => gerekceYaz(e.target.value)} />
          </div>
        )}
      </Pencere>
    </section>
  );
}

type Icerik = (t: TakvimCevabi, y: Yazici) => ReactNode;

function GecmisDuzeltme({ bugun, acik, degistir, icerik }: {
  bugun: string; acik: GecmisTaslagi; degistir: (yeni: (t: GecmisTaslagi) => Partial<GecmisTaslagi>) => void; icerik: Icerik;
}) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const { komutlar, ilkGun, sonGun, bundanSonra } = acik;
  const [gerekce, gerekceYaz] = useState('');
  const hata = aralikHatasi(ilkGun, bundanSonra ? null : sonGun, bugun);
  const gunu = useQuery({ queryKey: anahtarlar.gununTakvimi(ilkGun), queryFn: () => api.get<TakvimCevabi>(`/vardiya-takvimi?tarih=${ilkGun}`), enabled: ilkGun < bugun });
  const taslak = gunu.data && komutlar.reduce(taslagaUygula, gunu.data);
  const satirlar = gunu.data && taslak ? duzeltmeSatirlari(gunu.data, taslak) : [];
  const vardiyaSurumleri = Object.fromEntries((taslak?.vardiyalar ?? []).filter((v) => satirlar.some((s) => s.tur === 'vardiya' && s.hedefId === v.id)).map((v) => [String(v.id), v.surum]));
  const govde = { ilkGun, sonGun: bundanSonra ? null : sonGun, satirlar, ...(bundanSonra ? { vardiyaSurumleri } : {}) };
  const ozet = useMutation({
    mutationFn: () => api.post<DuzeltmeOzeti>(`${YOL}/ozet`, govde),
    onError: (e) => bildir('hata', hataIletisi(e, 'Özet alınamadı.')),
  });
  const kaydet = useMutation({
    mutationFn: () => tekrarKorumaliGonder((d) => api.post<DuzeltmeListesi>(YOL, { ...govde, gerekce: gerekce.trim() }, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) })),
    onSuccess: async () => {
      ozet.reset(); gerekceYaz(''); degistir(() => ({ komutlar: [] }));
      bildir('tamam', 'Düzeltme kaydedildi.');
      await istemci.invalidateQueries({ queryKey: ['vardiya'] });
    },
    onError: async (e) => {
      if (e instanceof ApiHatasi && eskiSurumMu(e.govde)) {
        ozet.reset();
        await istemci.invalidateQueries({ queryKey: ['vardiya'] });
        bildir('bilgi', 'Vardiya saatini başka biri değiştirdi; güncel hali yüklendi, yeniden kaydet.');
        return;
      }
      bildir('hata', hataIletisi(e, 'Kaydedilemedi.'));
    },
  });
  const ekle = (k: Komut) => degistir((t) => ({ komutlar: [...t.komutlar, k] }));
  const y: Yazici = { taslak: true, isPending: kaydet.isPending, mutate: (k, sonuc) => { ekle(k); sonuc?.onSuccess?.(); }, mutateAsync: (k) => { ekle(k); return Promise.resolve(); } };
  // Kişi ve departman adı ekranda açık olan listeden gelir; ayrı istek atılmaz.
  const hedefAdi = (s: DuzeltmeSatiri): string | null => {
    const personel = istemci.getQueryData<VardiyaPersoneliCevabi>(anahtarlar.personel)?.personel;
    const ofis = istemci.getQueryData<OfisMesaisiCevabi>(anahtarlar.ofisMesaisi);
    switch (s.tur) {
      case 'varsayilan': return null;
      case 'matris': return taslak?.isMerkezleri.find((m) => m.id === s.hedefId)?.ad ?? null;
      case 'kisi': return [...(personel ?? []), ...(ofis?.personel ?? [])].find((p) => p.kisiId === s.hedefId)?.ad ?? null;
      case 'departman': return ofis?.departmanlar.find((d) => d.no === s.hedefId)?.ad ?? null;
      case 'vardiya': case 'vardiya-gunu': return taslak?.vardiyalar.find((v) => v.id === s.hedefId)?.ad ?? null;
    }
  };
  const sayi = satirlar.length.toLocaleString('tr-TR');
  const kaydedilir = satirlar.length > 0 && hata === null;
  return (
    <>
      <section className="tc-vr-panel tc-vr-gecmis-kipi" aria-label="Düzeltilecek günler">
        <h3>Hangi günler düzeltilecek?</h3>
        <div className="tc-vr-satir">
          <label className="tc-vr-etiket">İlk gün
            <TarihGirdisi deger={ilkGun} degistir={(g) => degistir(() => ({ ilkGun: g }))} />
          </label>
          {!bundanSonra && (
            <label className="tc-vr-etiket">Son gün
              <TarihGirdisi deger={sonGun} degistir={(g) => degistir(() => ({ sonGun: g }))} />
            </label>
          )}
          <label className="tc-vr-sec">
            <input type="checkbox" className="tc-vr-kutu" checked={bundanSonra} onChange={(e) => { const { checked } = e.target; degistir(() => ({ bundanSonra: checked })); }} />
            Bundan sonra da geçerli
          </label>
        </div>
        {hata && <p className="tc-vr-alan-hata" role="alert"><Simge ad="alert" boyut="k" />{hata}</p>}
        <p className="tc-vr-ipucu">
          Aşağıda {tarihMetni(ilkGun)} gününün düzeni görünür. Yanlış olanı değiştir, sonra kaydet; dokunmadığın kayıtlar ve seçtiğin günlerin dışı aynı kalır.
          {bundanSonra ? ' Aynı değişiklik bugünkü düzene de yazılır.' : ''}
        </p>
        {komutlar.length > 0 && <div><Dugme simge="x" onClick={() => degistir(() => ({ komutlar: [] }))}>Değişiklikleri sil</Dugme></div>}
      </section>
      {ilkGun >= bugun ? null : gunu.isPending ? <DurumKutusu durum="yukleniyor" /> : gunu.isError ? <DurumKutusu durum="hata" yenile={() => { void gunu.refetch(); }} />
        : taslak && icerik(taslak, y)}
      <div className="tc-vr-kaydet" data-degisti={kaydedilir ? '' : undefined}><SabitEylem etkin={kaydedilir}>
        <Dugme tur="birincil" boyut="ana" disabled={!kaydedilir} yukleniyor={ozet.isPending} onClick={() => ozet.mutate()}>
          {satirlar.length === 0 ? 'Değişiklik yok' : `Düzeltmeyi kaydet (${sayi})`}
        </Dugme>
      </SabitEylem></div>
      <YapilanDuzeltmeler vardiyalar={gunu.data?.vardiyalar ?? []} />
      <Pencere acik={ozet.data !== undefined} kapat={() => { if (!kaydet.isPending) ozet.reset(); }} baslik="Geçmiş günler değişecek" alt={(
        <>
          <Dugme onClick={() => ozet.reset()} disabled={kaydet.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" yukleniyor={kaydet.isPending} disabled={gerekce.trim() === ''} onClick={() => kaydet.mutate()}>Kaydet</Dugme>
        </>
      )}>
        {ozet.data && (
          <div className="tc-vr-form">
            <p><strong>{aralikMetni(ilkGun, ozet.data.sonGun)}</strong>, {ozet.data.gunSayisi.toLocaleString('tr-TR')} gün{bundanSonra ? ' ve bundan sonrası' : ''}. {sayi} kayıt değişecek:</p>
            <SatirListesi metinler={satirlar.map((s) => satirMetni(s, hedefAdi(s), taslak?.vardiyalar ?? []))} />
            <strong>Bilmen gerekenler</strong>
            <Uyarilar ozet={ozet.data} bundanSonra={bundanSonra} />
            <CokSatir etiket="Gerekçe" required maxLength={300} value={gerekce} onChange={(e) => gerekceYaz(e.target.value)} ipucu="Neden düzeltildiği listede görünür." />
          </div>
        )}
      </Pencere>
    </>
  );
}

// 4931: düzenin yazıldığı ekranın üstündeki seçim. "Bugünden" ekranın bugünkü hâlidir; "Geçmişi düzelt" yalnız `vardiya.gecmis-yaz` yetkisi
// olana görünür ve aynı ekranı seçilen günün düzeniyle açar.
export function DuzenKipi({ t, y, yazabilir, children }: { t: TakvimCevabi; y: Yazici; yazabilir: boolean; children: Icerik }) {
  const oturum = useOturum().data;
  const { pathname } = useLocation();
  const anahtar = `${String(oturum?.id)} ${pathname}`;
  const acik = useGecmisTaslagi(anahtar);
  const [soruyor, soruyorYaz] = useState(false);
  // Değişiklik yapılmadan bırakılan kip kalıcı değildir: ekran sonraki açılışta bugünden başlar.
  useEffect(() => () => { if (taslakOku(anahtar)?.komutlar.length === 0) taslakYaz(anahtar, null); }, [anahtar]);
  if (!yazabilir || !oturum?.islemler.includes('vardiya.gecmis-yaz')) return <>{children(t, y)}</>;
  const dun = tarihEkle(t.bugun, -1);
  const degistir = (yeni: (t: GecmisTaslagi) => Partial<GecmisTaslagi>) => {
    const simdiki = taslakOku(anahtar);
    if (simdiki) taslakYaz(anahtar, { ...simdiki, ...yeni(simdiki) });
  };
  const bugune = () => { taslakYaz(anahtar, null); soruyorYaz(false); };
  return (
    <div className="tc-vr-sayfa">
      <div className="tc-gorunumler" role="group" aria-label="Değişiklik zamanı">
        <div className="tc-gorunumler-liste">
          <button type="button" className="tc-gorunum" aria-pressed={!acik} onClick={() => { if (acik && acik.komutlar.length > 0) soruyorYaz(true); else bugune(); }}>Bugünden</button>
          <button type="button" className="tc-gorunum" aria-pressed={acik !== null} onClick={() => { if (!acik) taslakYaz(anahtar, { komutlar: [], ilkGun: dun, sonGun: dun, bundanSonra: false }); }}><Simge ad="clock" boyut="k" /> Geçmişi düzelt</button>
        </div>
      </div>
      {acik ? <GecmisDuzeltme bugun={t.bugun} acik={acik} degistir={degistir} icerik={children} /> : children(t, y)}
      <OnayPenceresi acik={soruyor} baslik="Kaydedilmemiş düzeltme" onayMetni="Kaydetmeden çık" tehlikeli onayla={bugune} vazgec={() => soruyorYaz(false)}>
        <p>Geçmişte yaptığın değişiklikler kaydedilmedi. Çıkarsan silinir.</p>
      </OnayPenceresi>
    </div>
  );
}
