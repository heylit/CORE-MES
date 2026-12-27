import { useEffect, useRef, useState } from 'react';
import type { Istasyon, IstasyonYetkinlikAyrintiGovdesi, Makine, YetkinlikAyrintisi, YetkinlikTopluGovdesi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { Bant, Dugme, DurumKutusu, Girdi, OnayPenceresi, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { ExcelMenusu } from './ExcelGirisi.tsx';
import { SecimHucresi } from './Hucreler.tsx';
import { aramayaUyar } from './ListeAraclari.tsx';
import { kisileriBirlestir, type KisiAtamasi, type KisiOzeti } from './tesis.ts';
import { useTopluYaz, type TesisVerisi } from './tesisVerisi.ts';
import { SecimKutusu } from './TopluCubuk.tsx';
import { DUZEY_SECENEKLERI, duzeyMetni } from './duzey.ts';
import { topluIstasyon, topluMakine, type TopluDegisiklik } from './topluYetkinlik.ts';

type Sutunlar = 'istasyon' | 'makine';
const SUTUN_SECENEKLERI = [{ deger: 'istasyon', baslik: 'İstasyon' }, { deger: 'makine', baslik: 'Makine' }];

// 565 a: kişi ve istasyon yetkinliği tek tabloda; hücre, satır (kişi) ve sütun (istasyon) aç ve kapat. Hepsi tek toplu uçtan geçer: kişi
// kartındaki uçla aynı kural ve defter. Düzey (4967 IS-5) hücrede seçilir, okunan sürümle yazılır. Geçerlilik bitişi ve dayanak kişi kartında kalır; süresi dolan yetkinlik burada işaretlidir.
// 4964: başlık kutusu önce kaç kişiyi değiştireceğini söyler ve onay ister; son toplu değişiklik tek dokunuşla eski haline döner.
// 563 c: makine düzeyinde sütunlar istasyonun aktif makineleridir; makine hücresi yalnız kişi o istasyonda yetkinse açılır.
// 2692: sütun başlığı adı yazar, kod küçük ikinci satırdadır (yalnız kod okunmuyordu). Uzun ad kesilmez, satıra bölünür; tam metin title'da.
function SutunAdi({ kod, ad }: { kod: string; ad: string }) {
  return (
    <span className="tc-ist-sutun-adi">
      <span>{ad}</span>
      <small className="tc-ist-mono">{kod}</small>
    </span>
  );
}

export function YetkinlikMatrisi({ v, yazabilir }: { v: TesisVerisi; yazabilir: boolean }) {
  const [ara, araYaz] = useAdresAramasi();
  const [merkez, merkezYaz] = useState('');
  const [sutunTuru, sutunTuruYaz] = useState<Sutunlar>('istasyon');
  const [sorulan, sorulanYaz] = useState<TopluDegisiklik | null>(null);
  // Son toplu değişiklik; sonraki değişiklikte (Excel girişi de) unutulur ki geri alma arada yapılanı ezmesin.
  const [son, sonYaz] = useState<TopluDegisiklik | null>(null);
  const t = useTopluYaz();
  const { bildir } = useBildirim();
  // Değişiklik uzun tablonun altındaki satırdan yapılmış olabilir: sonuç ve geri alma görünür alana gelir.
  const bant = useRef<HTMLDivElement>(null);
  useEffect(() => { if (son) bant.current?.scrollIntoView?.({ block: 'center' }); }, [son]);
  if (v.yukleniyor || v.yetkinlikler === undefined) return <DurumKutusu durum="yukleniyor" />;
  if (v.hata) return <DurumKutusu durum="hata" yenile={v.yenile} />;
  if (v.yetkinlikler === null) return <DurumKutusu durum="hata" mesaj="Yetkinlikler alınamadı." yenile={v.yenile} />;

  const atamalar: KisiAtamasi[] = [
    ...(v.istasyonKisileri ?? []).map((a) => ({ tur: 'istasyon' as const, hedefId: a.istasyonId, ...a })),
    ...(v.makineKisileri ?? []).map((a) => ({ tur: 'makine' as const, hedefId: a.makineId, ...a })),
    ...(v.ekipUyeleri ?? []).map((a) => ({ tur: 'ekip' as const, hedefId: a.ekipId, ...a })),
  ];
  const kisiler = kisileriBirlestir(v.kisiler, atamalar).filter((k) => k.aktif && aramayaUyar(ara, [k.ad]));
  const merkezSecenekleri = v.merkezler.filter((m) => m.aktif).map((m) => ({ deger: String(m.id), baslik: `${m.kod} ${m.ad}` }));
  const gruplar = v.merkezler.filter((m) => m.aktif && (merkez === '' || String(m.id) === merkez))
    .map((m) => ({ m, istasyonlar: v.istasyonlar.filter((i) => i.aktif && i.isMerkeziId === m.id) }))
    .filter((g) => g.istasyonlar.length > 0);
  const sutunlar = gruplar.flatMap((g) => g.istasyonlar);
  const makineSutunlari = sutunlar.map((i) => ({ i, makineler: v.makineler.filter((m) => m.aktif && m.istasyonId === i.id) })).filter((x) => x.makineler.length > 0);
  const Y = new Map(v.yetkinlikler.map((y) => [y.kisiId, y]));
  const makineYetkin = (kisiId: number, makineId: number) => Y.get(kisiId)?.makineIdleri.includes(makineId) ?? false;
  const yetkin = (kisiId: number, istasyonId: number) => Y.get(kisiId)?.istasyonIdleri.includes(istasyonId) ?? false;
  const ayrinti = (kisiId: number, istasyonId: number) => Y.get(kisiId)?.ayrintilar.find((a) => a.istasyonId === istasyonId);
  const gonder = (govde: YetkinlikTopluGovdesi, tamam?: () => void) => {
    if (!t.mesgul) t.gonder({ yol: '/kisi-yetkinlikleri/toplu', govde, tamam: () => { sonYaz(null); tamam?.(); } });
  };
  const duzeyKaydet = (kisiId: number, a: YetkinlikAyrintisi, duzey: number | null) => {
    if (t.mesgul) return;
    const govde: IstasyonYetkinlikAyrintiGovdesi = { gecerlilikBitis: a.gecerlilikBitis, dayanak: a.dayanak, duzey, surum: a.surum };
    t.gonder({ yol: `/kisi-yetkinlikleri/${String(kisiId)}/istasyonlar/${String(a.istasyonId)}/ayrinti`, govde, tamam: () => { sonYaz(null); } });
  };
  const topluKutu = (etiket: string, hedefler: number, acik: number, kur: (yetkin: boolean) => TopluDegisiklik) => (
    <SecimKutusu etiket={etiket} secili={hedefler > 0 && acik === hedefler} kismen={acik > 0 && acik < hedefler}
      degistir={(d) => { if (hedefler > 0 && !t.mesgul) sorulanYaz(kur(d)); }} />
  );
  const istasyonKutusu = (etiket: string, konu: string, satir: boolean, kisilerde: readonly KisiOzeti[], istasyonlar: readonly Istasyon[]) => topluKutu(
    etiket, kisilerde.length * istasyonlar.length, kisilerde.reduce((n, k) => n + istasyonlar.filter((i) => yetkin(k.id, i.id)).length, 0),
    (d) => topluIstasyon({ konu, satir, kisiler: kisilerde, istasyonlar, makineler: v.makineler, yetkinlikler: Y, yetkin: d }),
  );
  const makineKutusu = (m: Makine, kisilerde: readonly KisiOzeti[]) => topluKutu(
    `${m.kod} sütununun hepsi`, kisilerde.length, kisilerde.filter((k) => makineYetkin(k.id, m.id)).length,
    (d) => topluMakine({ makine: m, kisiler: kisilerde, yetkinlikler: Y, yetkin: d }),
  );

  return (
    <div className="tc-ist-bolum">
      <div className="tc-ist-arac">
        <Girdi etiket="Kişi ara" type="search" placeholder="Kişi adı" value={ara} onChange={(o) => araYaz(o.target.value)} />
        <label className="tc-alan"><span className="tc-alan-etiket">İş merkezi</span>
          <SecimHucresi etiket="İş merkezi süzgeci" deger={merkez} bos="Hepsi" secenekler={merkezSecenekleri} kaydet={merkezYaz} />
        </label>
        <label className="tc-alan"><span className="tc-alan-etiket">Sütunlar</span>
          <SecimHucresi etiket="Yetkinlik sütunları" deger={sutunTuru} secenekler={SUTUN_SECENEKLERI} kaydet={(d) => sutunTuruYaz(d === 'makine' ? 'makine' : 'istasyon')} />
        </label>
        {yazabilir && <div className="tc-ist-arac-sag"><ExcelMenusu tur="yetkinlik" v={v} bolum="Yetkinlik" yazilirken={() => { sonYaz(null); }} /></div>}
      </div>
      <p className="tc-ist-ipucu">
        Yetkinlik kişinin çalışabildiği istasyonlardır; plan yetkin olmadığı istasyondaki işi uyarır. Satır ve sütun başındaki kutu o kişiyi ya da istasyonu
        topluca açar ve kapatır; önce kaç kişinin değişeceği sorulur. Düzey 1 (hiç bilmez) ile 5 (çok iyi bilir) arasıdır; 3 ve altı gözetimle çalışır, işi engellenmez; "–" düzeyi girilmemiş demektir. Makine sütunlarında kişinin baktığı makineler seçilir; makinesi seçilmeyen istasyonda plan istasyon yetkinliğine bakar.
        Geçerlilik bitişi, dayanak ve aynı anda en çok tezgâh Personel'deki kişi kartında girilir.
      </p>
      {t.ret && <p role="alert" className="tc-ist-hata">{t.ret.ileti}</p>}
      {son && (
        <div ref={bant}>
          <Bant ton="tamam" eylem={<Dugme simge="back" yukleniyor={t.mesgul} onClick={() => { gonder(son.geri, () => { bildir('tamam', 'Geri alındı.'); }); }}>Geri al</Dugme>}>{son.sonuc}</Bant>
        </div>
      )}
      <OnayPenceresi
        acik={sorulan !== null} baslik={sorulan?.soru ?? ''} onayMetni={sorulan?.onay ?? ''} yukleniyor={t.mesgul}
        vazgec={() => { sorulanYaz(null); }}
        onayla={() => { const s = sorulan; if (s) { gonder(s.govde, () => { sonYaz(s); }); sorulanYaz(null); } }}
      >
        <div className="tc-ist-bolum">
          <p>{sorulan?.kimler}</p>
          {sorulan?.etkisi.map((e) => <p key={e}>{e}</p>)}
        </div>
      </OnayPenceresi>
      {kisiler.length === 0 || sutunlar.length === 0 ? (
        <DurumKutusu durum="bos" mesaj={kisiler.length === 0 ? (ara.trim() === '' ? 'Kişi yok.' : 'Aramaya uyan kişi yok.') : 'Aktif istasyon yok.'} />
      ) : sutunTuru === 'makine' ? (
        makineSutunlari.length === 0 ? <DurumKutusu durum="bos" mesaj="Bu istasyonlarda aktif makine yok." /> : (
          <div className="tc-ist-matris-kap">
            <table className="tc-ist-matris tc-ist-yetkinlik" aria-label="Makine yetkinliği matrisi" aria-busy={t.mesgul}>
              <thead>
                <tr>
                  <th scope="col" rowSpan={2}>Kişi</th>
                  {makineSutunlari.map(({ i, makineler }) => <th key={i.id} scope="colgroup" colSpan={makineler.length} title={`${i.kod} ${i.ad}`}><SutunAdi kod={i.kod} ad={i.ad} /></th>)}
                  <th scope="col" rowSpan={2}>En çok</th>
                </tr>
                <tr>
                  {makineSutunlari.flatMap(({ i, makineler }) => makineler.map((m) => (
                    <th key={m.id} scope="col" title={`${m.kod} ${m.ad}`}>
                      <SutunAdi kod={m.kod} ad={m.ad} />
                      {yazabilir && <>{' '}{makineKutusu(m, kisiler.filter((k) => yetkin(k.id, i.id)))}</>}
                    </th>
                  )))}
                </tr>
              </thead>
              <tbody>
                {kisiler.map((k) => (
                  <tr key={k.id}>
                    <th scope="row">{k.ad}</th>
                    {makineSutunlari.flatMap(({ i, makineler }) => makineler.map((m) => {
                      const acik = makineYetkin(k.id, m.id);
                      const istasyonda = yetkin(k.id, i.id);
                      return (
                        <td key={m.id} title={istasyonda ? undefined : `Önce ${i.kod} istasyonunda yetkinlik verilmeli`}>
                          {yazabilir && (istasyonda || acik)
                            ? <SecimKutusu etiket={`${k.ad} ${m.kod} makine yetkinliği`} secili={acik} degistir={(d) => gonder({ makineler: [{ kisiId: k.id, makineId: m.id, yetkin: d }] })} />
                            : acik ? <span aria-label={`${k.ad} ${m.kod} bakar`}><Simge ad="check" boyut="k" /></span> : null}
                        </td>
                      );
                    }))}
                    <td>{Y.get(k.id)?.enCok ?? <small className="tc-ist-ipucu">sınırsız</small>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="tc-ist-matris-kap">
          <table className="tc-ist-matris tc-ist-yetkinlik tc-ist-duzeyli" aria-label="Yetkinlik matrisi" aria-busy={t.mesgul}>
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>Kişi</th>
                {gruplar.map((g) => <th key={g.m.id} scope="colgroup" colSpan={g.istasyonlar.length} title={`${g.m.kod} ${g.m.ad}`}><SutunAdi kod={g.m.kod} ad={g.m.ad} /></th>)}
              </tr>
              <tr>
                {sutunlar.map((i) => (
                  <th key={i.id} scope="col" title={`${i.kod} ${i.ad}`}>
                    <SutunAdi kod={i.kod} ad={i.ad} />
                    {yazabilir && <>{' '}{istasyonKutusu(`${i.kod} sütununun hepsi`, `${i.kod} ${i.ad}`, false, kisiler, [i])}</>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {kisiler.map((k) => (
                <tr key={k.id}>
                  <th scope="row">
                    {yazabilir && <>{istasyonKutusu(`${k.ad} satırının hepsi`, k.ad, true, [k], sutunlar)}{' '}</>}
                    {k.ad}
                  </th>
                  {sutunlar.map((i) => {
                    const acik = yetkin(k.id, i.id);
                    const a = acik ? ayrinti(k.id, i.id) : undefined;
                    const eski = a?.gecerli === false;
                    return (
                      <td key={i.id} className={eski ? 'tc-ist-yetkinlik-dolmus' : undefined} title={eski ? 'Süresi dolmuş: iş başlatmaz' : undefined}>
                        {yazabilir
                          ? <SecimKutusu etiket={`${k.ad} ${i.kod} yetkinliği`} secili={acik} degistir={(d) => gonder({ degisiklikler: [{ kisiId: k.id, istasyonId: i.id, yetkin: d }] })} />
                          : acik ? <span role="img" aria-label={`${k.ad} ${i.kod} yetkin${eski ? ', süresi dolmuş' : ''}`}><Simge ad={eski ? 'alert' : 'check'} boyut="k" /></span> : null}
                        {a && (yazabilir
                          ? <SecimHucresi etiket={`${k.ad} ${i.kod} düzeyi`} deger={a.duzey === null ? '' : String(a.duzey)} bos="–" secenekler={DUZEY_SECENEKLERI} disabled={t.mesgul}
                              kaydet={(d) => duzeyKaydet(k.id, a, d === '' ? null : Number(d))} />
                          : <span className="tc-ist-duzey" title={duzeyMetni(a)}>{a.duzey ?? '–'}</span>)}
                        {a?.gozetimle && <small className="tc-ist-gozetim">gözetimle</small>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
