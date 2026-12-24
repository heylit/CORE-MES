import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { eskiSurumMu } from '#paylasilan/hata.ts';
import type { DuzeltmeListesi, DuzeltmeOzeti, TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { CokSatir, Dugme, DurumKutusu, Pencere, Rozet, SabitEylem, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { SatirListesi, anYaz, useGunTaslagi, type Icerik, type TaslakDegistir } from './DuzenTaslagi.tsx';
import { tarihMetni } from './gosterim.ts';
import { aralikHatasi, aralikMetni, ayMetni, bekleyenleriBul, gunleriYaz, satirMetni } from './taslak.ts';
import type { DuzenTaslagi } from './taslak-deposu.ts';
import { useIleriListesi } from './veri.ts';
import { TarihGirdisi } from './ZamanAlani.tsx';

const YOL = '/vardiya-duzeltmeleri';

function Uyarilar({ ozet, bundanSonra, bekleyen }: { ozet: DuzeltmeOzeti; bundanSonra: boolean; bekleyen: readonly string[] }) {
  const sayi = (n: number) => n.toLocaleString('tr-TR');
  return (
    <ul className="tc-vr-degisenler">
      {ozet.kesinlesmisAylar.length > 0 && <li>Bordrosu kesinleşmiş ay: {ozet.kesinlesmisAylar.map(ayMetni).join(', ')}. Bordro değişmez.</li>}
      {ozet.fazlaMesaiSayisi > 0 && <li>{sayi(ozet.fazlaMesaiSayisi)} fazla mesai kaydı yeni saatle örtüşecek; kayıtları ayrıca düzelt.</li>}
      {ozet.oncekiDuzeltmeSayisi > 0 && <li>Bu günlerde aynı kaydı değiştiren {sayi(ozet.oncekiDuzeltmeSayisi)} düzeltme var; bu düzeltme onların üstüne geçer.</li>}
      {bundanSonra && <li>Bugünkü düzen de değişir. Sonradan geri alırsan yalnız geçmiş günler döner.</li>}
      {bundanSonra && bekleyen.length > 0 && <li>Aynı kaydın bekleyen değişikliği var ({gunleriYaz(bekleyen)}); o günden itibaren onun değeri geçerli olur.</li>}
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

export function GecmisDuzeltme({ bugunku, acik, degistir, icerik }: { bugunku: TakvimCevabi; acik: DuzenTaslagi; degistir: TaslakDegistir; icerik: Icerik }) {
  const { bugun } = bugunku;
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const { komutlar, ilkGun, sonGun, bundanSonra } = acik;
  const [gerekce, gerekceYaz] = useState('');
  const hata = aralikHatasi(ilkGun, bundanSonra ? null : sonGun, bugun);
  const { gunu, taslak, satirlar, y, metinler } = useGunTaslagi({ acik, degistir, gecerliGun: ilkGun < bugun, mesgul: false });
  const bekleyen = bekleyenleriBul(useIleriListesi().data, satirlar, bugun).sonraki;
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
      <YapilanDuzeltmeler vardiyalar={bugunku.vardiyalar} />
      <Pencere acik={ozet.data !== undefined} kapat={() => { if (!kaydet.isPending) ozet.reset(); }} baslik="Geçmiş günler değişecek" alt={(
        <>
          <Dugme onClick={() => ozet.reset()} disabled={kaydet.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" yukleniyor={kaydet.isPending} disabled={gerekce.trim() === ''} onClick={() => kaydet.mutate()}>Kaydet</Dugme>
        </>
      )}>
        {ozet.data && (
          <div className="tc-vr-form">
            <p><strong>{aralikMetni(ilkGun, ozet.data.sonGun)}</strong>, {ozet.data.gunSayisi.toLocaleString('tr-TR')} gün{bundanSonra ? ' ve bundan sonrası' : ''}. {sayi} kayıt değişecek:</p>
            <SatirListesi metinler={metinler} />
            <strong>Bilmen gerekenler</strong>
            <Uyarilar ozet={ozet.data} bundanSonra={bundanSonra} bekleyen={bekleyen} />
            <CokSatir etiket="Gerekçe" required maxLength={300} value={gerekce} onChange={(e) => gerekceYaz(e.target.value)} ipucu="Neden düzeltildiği listede görünür." />
          </div>
        )}
      </Pencere>
    </>
  );
}
