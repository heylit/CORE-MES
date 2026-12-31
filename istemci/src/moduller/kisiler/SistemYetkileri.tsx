import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { islemAdi } from '#paylasilan/islem-adlari.ts';
import type { RolIslemiGovdesi, RolIslemleriCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { Dugme, DurumKutusu, IsaretKutusu, Kart, OnayPenceresi, Secim, Simge, TabloYanCubuk, useBildirim, useTelefon } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { SISTEM_ISLERI, degisimSorulurMu, harfi, matrisRolleri, onaylayaniYok, type IsTuru, type SistemIsi } from './sistem-yetkileri.ts';
import './sistem-yetkileri.css';

// Personel > Sistem yetkileri (RACI, 4100 a "Ayrı sekme"): rol-işlem matrisinin kendisidir; onu yalnız rol yöneten görür (kart #586),
// sayfa maddesi ve /rol-islemleri ucu kisiler.rol-yonet ister. Harfe basmak rolün o yetkisini verir ya da alır (4100 madde 2 b): Yetkiler
// ekranıyla aynı uç ve aynı kural. Değişiklik "Geri al" ile döner; onaylama yetkisinde ve telefonda önce sorulur (4872 madde 26 a); sunucu yalnız bütün yetkileri veren role sahip kişiye değiştirtir (kart #684), ayarlar.yaz onun işaretidir.
const DUZENLEME_ISARETI = 'ayarlar.yaz';
const TUR_ADI: Record<IsTuru, string> = { onay: 'Onaylama', uygulama: 'Uygulama' };
const HARF_ADI = { A: 'Onaylama yetkisi var', R: 'Uygulama yetkisi var' } as const;
const EKSIK_GOSTER = 3;

function Harf({ harf, etiket, tikla, bekliyor }: { harf: 'A' | 'R' | null; etiket: string; tikla?: () => void; bekliyor?: boolean }) {
  const ad = `${etiket}: ${harf ? HARF_ADI[harf] : 'yetkisi yok'}`;
  const sinif = `tc-sy-harf${harf ? ` tc-sy-${harf}` : ' tc-sy-bos'}`;
  if (!tikla) return <span className={sinif} role="img" aria-label={ad} title={ad}>{harf ?? '·'}</span>;
  const eylem = harf ? 'yetkiyi kaldır' : 'yetkiyi ver';
  return <button type="button" className={sinif} aria-label={`${ad}. Basınca ${eylem}`} title={`${ad}. Basınca ${eylem}`} disabled={bekliyor} onClick={tikla}>{harf ?? '·'}</button>;
}

interface Degisim extends RolIslemiGovdesi { rolId: number; geriAlma?: true }

export function SistemYetkileri() {
  const [modul, modulYaz] = useState('');
  const [tur, turYaz] = useState<IsTuru | ''>('');
  const [bosIsler, bosIslerYaz] = useState(false);
  // Uyarıdaki işler: onaylayanı olmayanlar bütün rol sütunlarıyla gelir, rol buradan seçilir.
  const [eksikler, eksiklerYaz] = useState(false);
  // Bu oturumda değişen iş ve rol, son yetki alınsa da görünür kalır; yoksa satır kaybolur ve geri vermek için süzgeç gerekir.
  const [dokunulan, dokunulanYaz] = useState<{ isler: ReadonlySet<string>; roller: ReadonlySet<number> }>({ isler: new Set(), roller: new Set() });
  const veri = useQuery({ queryKey: anahtarlar.rolIslemleri, queryFn: () => api.get<RolIslemleriCevabi>('/rol-islemleri') });
  const istemci = useQueryClient();
  const { bildir, kaldir } = useBildirim();
  const duzenler = useOturum().data?.islemler.includes(DUZENLEME_ISARETI) === true;
  const telefon = useTelefon();
  const [soru, soruYaz] = useState<{ is: SistemIsi; degisim: Degisim } | null>(null);
  // Aynı hücrenin eski "Geri al"ı yeni değişiklikte kalkar; yoksa basınca bir önceki değil daha eski hâl yazılır.
  const geriAller = useRef(new Map<string, number>());
  const rolAdi = (id: number): string => veri.data?.roller.find((r) => r.id === id)?.ad ?? '';
  const degisim = useMutation({
    mutationFn: ({ rolId, islem, verildi }: Degisim) => api.post<RolIslemleriCevabi>(`/roller/${rolId}/islem-degistir`, { islem, verildi } satisfies RolIslemiGovdesi),
    onSuccess: (guncel, d) => {
      dokunulanYaz((o) => ({ isler: new Set([...o.isler, d.islem]), roller: new Set([...o.roller, d.rolId]) }));
      istemci.setQueryData(anahtarlar.rolIslemleri, guncel);
      const hucre = `${String(d.rolId)}|${d.islem}`;
      const eski = geriAller.current.get(hucre);
      if (eski !== undefined) kaldir(eski);
      geriAller.current.delete(hucre);
      const ileti = `${rolAdi(d.rolId)}: ${islemAdi(d.islem)} yetkisi ${d.verildi ? 'verildi' : 'kaldırıldı'}.`;
      if (d.geriAlma) { bildir('tamam', `Geri alındı. ${ileti}`); return; }
      soruYaz(null);
      geriAller.current.set(hucre, bildir('tamam', ileti, { eylem: { etiket: 'Geri al', yap: () => degisim.mutate({ rolId: d.rolId, islem: d.islem, verildi: !d.verildi, geriAlma: true }) } }));
    },
    onError: (hata, d) => { if (!d.geriAlma) soruYaz(null); bildir('hata', hataIletisi(hata, 'Yetki değiştirilemedi.')); },
  });
  const roller = useMemo(() => matrisRolleri(veri.data?.roller ?? []), [veri.data]);
  const yetki = useMemo(() => new Map(roller.map((r) => [r.id, new Set(r.islemler)])), [roller]);

  const govde = () => {
    if (veri.isPending) return <DurumKutusu durum="yukleniyor" />;
    if (veri.isError) return <DurumKutusu durum="hata" yenile={() => void veri.refetch()} />;
    const sahipli = (i: SistemIsi) => roller.some((r) => yetki.get(r.id)?.has(i.islem));
    const isler = SISTEM_ISLERI.filter((i) => (eksikler ? (modul === '' || i.modul === modul) && i.tur === 'onay' && (!sahipli(i) || dokunulan.isler.has(i.islem)) : (modul === '' || i.modul === modul) && (tur === '' || i.tur === tur) && (bosIsler || sahipli(i) || dokunulan.isler.has(i.islem))));
    const sutunlar = roller.filter((r) => eksikler || dokunulan.roller.has(r.id) || isler.some((i) => yetki.get(r.id)?.has(i.islem)));
    const moduller = [...new Map(isler.map((i) => [i.modul, i.modulAdi]))];
    const eksik = onaylayaniYok(SISTEM_ISLERI.filter((i) => modul === '' || i.modul === modul), roller);
    return (
      <>
        {eksik.length > 0 && (
          <p className="tc-sy-uyari" role="status"><Simge ad="alert" boyut="k" />
            <span>
              {eksik.length} onaylama işinde onaylayan rol yok, yalnız yönetici yapabilir
              <span className="tc-sy-uyari-ad">: {eksik.slice(0, EKSIK_GOSTER).map((i) => i.ad).join(', ')}
                {eksik.length > EKSIK_GOSTER ? ` ve ${String(eksik.length - EKSIK_GOSTER)} iş daha` : ''}</span>.
            </span>
            {!eksikler && <Dugme onClick={() => { eksiklerYaz(true); turYaz(''); }}>{duzenler ? 'Bu işlere rol seç' : 'Bu işleri göster'}</Dugme>}
          </p>
        )}
        {eksikler && (
          <p className="tc-sistem-yetkileri-not tc-sy-suzulu" role="note">
            <span>Yalnız onaylayanı olmayan işler görünüyor.{duzenler ? ' İşin satırında rolün altındaki noktaya basınca o rol onaylayabilir.' : ''}</span>
            <Dugme onClick={() => eksiklerYaz(false)}>Bütün işlere dön</Dugme>
          </p>
        )}
        {isler.length === 0 || sutunlar.length === 0 ? <DurumKutusu durum="bos" mesaj="Bu süzgeçte yetkisi verilmiş iş yok." /> : (
          <div className="tc-tablo-kap tc-sy-kap" data-kaydir="">
            <table className="tc-sy-tablo" aria-label="Sistem yetkileri matrisi">
              <thead>
                <tr>
                  <th scope="col" className="tc-sy-ilk">İş (sistem yetkisi)</th>
                  {sutunlar.map((r) => <th key={r.id} scope="col">{r.ad}</th>)}
                </tr>
              </thead>
              <tbody>
                {moduller.map(([kod, ad]) => [
                  <tr key={kod} className="tc-sistem-yetkileri-grup"><th scope="rowgroup" colSpan={sutunlar.length + 1}><span>{ad}</span></th></tr>,
                  ...isler.filter((i) => i.modul === kod).map((i) => (
                    <tr key={i.islem}>
                      <th scope="row" className="tc-sy-ilk">{i.ad}<small>{TUR_ADI[i.tur]}</small></th>
                      {sutunlar.map((r) => {
                        const var_ = yetki.get(r.id)?.has(i.islem) === true;
                        const yeni = { rolId: r.id, islem: i.islem, verildi: !var_ };
                        const tikla = () => { if (degisimSorulurMu(i.tur, telefon)) soruYaz({ is: i, degisim: yeni }); else degisim.mutate(yeni); };
                        return (
                          <td key={r.id}>
                            <Harf harf={var_ ? harfi(i.tur) : null} etiket={`${i.ad}, ${r.ad}`} bekliyor={degisim.isPending} {...(duzenler ? { tikla } : {})} />
                          </td>
                        );
                      })}
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
            <TabloYanCubuk />
          </div>
        )}
      </>
    );
  };

  const modulSecenekleri = [...new Map(SISTEM_ISLERI.map((i) => [i.modul, i.modulAdi]))]
    .sort((a, b) => a[1].localeCompare(b[1], 'tr')).map(([deger, baslik]) => ({ deger, baslik }));
  return (
    <Kart>
      <div className="tc-sistem-yetkileri" role="region" aria-label="Sistem yetkileri">
        <p className="tc-sistem-yetkileri-not"><Simge ad="help" boyut="k" />
          <span>
            Harfler rol yetkilerinden okunur.{duzenler
              ? ' Harfe basmak o rolün yetkisini verir ya da alır, açık oturumlarda da geçerli olur; Geri al ile döner.'
              : ' Yetkiyi yalnız bütün yetkileri veren role sahip kişi değiştirir.'} Elle yazılan C ve I Sorumluluk sekmesindedir.{' '}
            <Link to="/ayarlar?bolum=yetki&konu=roller">Aynı yetkileri rolden başlayarak: Sistem Ayarları › Rol yetkileri</Link>
          </span>
        </p>
        <div className="tc-sy-arac">
          <Secim etiket="Modül" value={modul} bosSecenek="Hepsi" secenekler={modulSecenekleri} onChange={(o) => modulYaz(o.target.value)} />
          <Secim etiket="Tür" value={tur} disabled={eksikler} bosSecenek="Hepsi" secenekler={[{ deger: 'onay', baslik: 'Onaylama' }, { deger: 'uygulama', baslik: 'Uygulama' }]}
            onChange={(o) => turYaz(o.target.value as IsTuru | '')} />
          <IsaretKutusu etiket="Kimsede olmayan işler" checked={bosIsler} disabled={eksikler} onChange={(o) => bosIslerYaz(o.target.checked)} />
          <span className="tc-sy-duzenle">
            <GecmisDugmesi kayitlar={roller.map((r) => ({ tablo: 'rol_islemi', anahtar: { rol_id: r.id } }))} />
            <Link to="/ayarlar?bolum=yetki&konu=roller"><Dugme simge="lock">Tüm yetkiler</Dugme></Link>
          </span>
        </div>
        <p className="tc-sy-lejant">
          <span><Harf harf="A" etiket="A" /> Onaylama yetkisi</span>
          <span><Harf harf="R" etiket="R" /> Uygulama yetkisi</span>
        </p>
        {govde()}
      </div>
      <OnayPenceresi acik={soru !== null} baslik={soru?.degisim.verildi ? 'Yetki verilsin mi?' : 'Yetki kaldırılsın mı?'}
        onayMetni={soru?.degisim.verildi ? 'Yetkiyi ver' : 'Yetkiyi kaldır'} yukleniyor={degisim.isPending}
        onayla={() => { if (soru) degisim.mutate(soru.degisim); }} vazgec={() => soruYaz(null)}>
        {soru && (
          <p>
            <b>{rolAdi(soru.degisim.rolId)}</b> rolündeki herkes <b>{soru.is.ad}</b> yetkisini {soru.degisim.verildi ? 'kazanır' : 'kaybeder'}.
            {soru.is.tur === 'onay' ? ' Bu bir onaylama yetkisidir.' : ''}
          </p>
        )}
      </OnayPenceresi>
    </Kart>
  );
}
